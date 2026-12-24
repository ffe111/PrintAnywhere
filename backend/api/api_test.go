package api_test

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"io"
	"math"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/acoshift/pgsql/pgctx"
	"github.com/moonrhythm/httpmux"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/ffe111/PrintAnywhere/backend/api"
	apiauth "github.com/ffe111/PrintAnywhere/backend/api/auth"
	apiorder "github.com/ffe111/PrintAnywhere/backend/api/order"
	"github.com/ffe111/PrintAnywhere/backend/pkg/pricing"
	"github.com/ffe111/PrintAnywhere/backend/pkg/storage"
	"github.com/ffe111/PrintAnywhere/backend/pkg/tu"
	"github.com/ffe111/PrintAnywhere/backend/schema"
)

func TestMain(m *testing.M) {
	os.Exit(tu.Run(m))
}

var (
	sampleJPEG = []byte{0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 'J', 'F', 'I', 'F', 0x00, 0x01}
	samplePNG  = []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00}
	samplePDF  = []byte("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n")
)

type apiEnv struct {
	server *httptest.Server
	client *http.Client
	db     *sql.DB
	token  string
}

type rpcResp struct {
	OK     bool            `json:"ok"`
	Result json.RawMessage `json:"result"`
	Error  *struct {
		Code    string   `json:"code"`
		Message string   `json:"message"`
		Items   []string `json:"items"`
	} `json:"error"`
}

func newTestEnv(t *testing.T) *apiEnv {
	t.Helper()
	ctx, db := tu.NewDB(t, schema.Migrate)
	require.NoError(t, apiauth.EnsureAdmin(ctx, "admin", "secret-pass"))

	files, err := storage.New(t.TempDir())
	require.NoError(t, err)

	mux := httpmux.New()
	am := api.NewRPCManager()
	api.Mount(mux, am, api.Dependencies{
		Files:      files,
		SessionTTL: time.Hour,
	})
	handler := api.CORSMiddleware("http://localhost:3000")(pgctx.Middleware(db)(mux))
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)

	env := &apiEnv{server: srv, client: srv.Client(), db: db}
	status, res := env.postJSON(t, "/auth.login", map[string]any{
		"username": "admin",
		"password": "secret-pass",
	}, "")
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)

	var login struct {
		AccessToken string `json:"accessToken"`
	}
	require.NoError(t, json.Unmarshal(res.Result, &login))
	require.NotEmpty(t, login.AccessToken)
	env.token = login.AccessToken
	return env
}

func (e *apiEnv) postJSON(t *testing.T, path string, body any, token string) (int, rpcResp) {
	t.Helper()
	raw, err := json.Marshal(body)
	require.NoError(t, err)
	req, err := http.NewRequest(http.MethodPost, e.server.URL+path, bytes.NewReader(raw))
	require.NoError(t, err)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := e.client.Do(req)
	require.NoError(t, err)
	defer resp.Body.Close()
	var out rpcResp
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&out))
	return resp.StatusCode, out
}

func (e *apiEnv) postMultipart(t *testing.T, path string, fields map[string]string, files []struct {
	field, name string
	data        []byte
}) (int, rpcResp) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	for k, v := range fields {
		require.NoError(t, mw.WriteField(k, v))
	}
	for _, f := range files {
		pw, err := mw.CreateFormFile(f.field, f.name)
		require.NoError(t, err)
		_, err = pw.Write(f.data)
		require.NoError(t, err)
	}
	require.NoError(t, mw.Close())

	req, err := http.NewRequest(http.MethodPost, e.server.URL+path, &buf)
	require.NoError(t, err)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	resp, err := e.client.Do(req)
	require.NoError(t, err)
	defer resp.Body.Close()
	var out rpcResp
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&out))
	return resp.StatusCode, out
}

func (e *apiEnv) createOrder(t *testing.T, name, phone string, settings [][]pricing.PageSettings, content []byte, filename string) string {
	t.Helper()
	settingsJSON, err := json.Marshal(settings)
	require.NoError(t, err)
	status, res := e.postMultipart(t, "/order.create", map[string]string{
		"name":     name,
		"phone":    phone,
		"settings": string(settingsJSON),
	}, []struct {
		field, name string
		data        []byte
	}{{"files", filename, content}})
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK, "err=%v", res.Error)
	var out apiorder.CreateResult
	require.NoError(t, json.Unmarshal(res.Result, &out))
	return out.Token
}

func (e *apiEnv) submitSlip(t *testing.T, token string, data []byte) (int, rpcResp) {
	t.Helper()
	return e.postMultipart(t, "/order.submitSlip", map[string]string{"token": token}, []struct {
		field, name string
		data        []byte
	}{{"slip", "slip.png", data}})
}

func TestHealthAndCORS(t *testing.T) {
	env := newTestEnv(t)

	resp, err := env.client.Get(env.server.URL + "/healthz")
	require.NoError(t, err)
	defer resp.Body.Close()
	assert.Equal(t, http.StatusOK, resp.StatusCode)
	var out rpcResp
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&out))
	assert.True(t, out.OK)

	req, err := http.NewRequest(http.MethodOptions, env.server.URL+"/order.list", nil)
	require.NoError(t, err)
	optResp, err := env.client.Do(req)
	require.NoError(t, err)
	defer optResp.Body.Close()
	assert.Equal(t, http.StatusNoContent, optResp.StatusCode)
	assert.Equal(t, "http://localhost:3000", optResp.Header.Get("Access-Control-Allow-Origin"))
}

func TestAuthProtectionAndLogout(t *testing.T) {
	env := newTestEnv(t)

	status, res := env.postJSON(t, "/order.list", map[string]any{}, "")
	assert.Equal(t, http.StatusOK, status)
	assert.False(t, res.OK)
	require.NotNil(t, res.Error)
	assert.Equal(t, "UNAUTHORIZED", res.Error.Code)

	status, res = env.postJSON(t, "/auth.login", map[string]any{"username": "admin", "password": "wrong"}, "")
	assert.Equal(t, http.StatusOK, status)
	assert.False(t, res.OK)
	assert.Equal(t, "INVALID_CREDENTIALS", res.Error.Code)

	status, res = env.postJSON(t, "/auth.login", map[string]any{}, "")
	assert.Equal(t, http.StatusBadRequest, status)
	assert.False(t, res.OK)
	assert.Equal(t, "VALIDATION", res.Error.Code)
	assert.NotEmpty(t, res.Error.Items)

	status, res = env.postJSON(t, "/auth.me", map[string]any{}, env.token)
	assert.Equal(t, http.StatusOK, status)
	assert.True(t, res.OK)

	status, res = env.postJSON(t, "/auth.logout", map[string]any{}, env.token)
	assert.Equal(t, http.StatusOK, status)
	assert.True(t, res.OK)

	status, res = env.postJSON(t, "/auth.me", map[string]any{}, env.token)
	assert.Equal(t, http.StatusOK, status)
	assert.False(t, res.OK)
	assert.Equal(t, "UNAUTHORIZED", res.Error.Code)
}

func TestOrderLifecycleFilesAndConcurrency(t *testing.T) {
	env := newTestEnv(t)
	page := pricing.PageSettings{Paper: pricing.PaperA4, Color: pricing.ColorColor, Sides: 1, Copies: 5}

	status, res := env.postMultipart(t, "/order.create", map[string]string{
		"name":     "ทดสอบ",
		"phone":    "0800000009",
		"settings": `[[` + `{"paper":"a4","color":"color","sides":1,"copies":5}` + `]]`,
	}, []struct {
		field, name string
		data        []byte
	}{{"files", "evil.jpg", []byte("<script>")}})
	assert.Equal(t, http.StatusOK, status)
	assert.False(t, res.OK)
	assert.Equal(t, "INVALID_REQUEST", res.Error.Code)

	token := env.createOrder(t, "สมชาย ใจดี", "0800000009", [][]pricing.PageSettings{{page}}, samplePDF, "รายงาน.pdf")

	status, res = env.postJSON(t, "/order.getByToken", map[string]any{"token": token}, "")
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)
	var order apiorder.Order
	require.NoError(t, json.Unmarshal(res.Result, &order))
	assert.Equal(t, "awaiting_payment", order.Status)
	assert.Equal(t, "สมชาย ใจดี", order.Customer.Name)
	assert.Equal(t, "080-000-0009", order.Customer.Phone)
	assert.True(t, order.Quote.Total >= 50)

	status, res = env.postJSON(t, "/order.list", map[string]any{}, env.token)
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)
	var list apiorder.ListResult
	require.NoError(t, json.Unmarshal(res.Result, &list))
	assert.Empty(t, list.Items)
	assert.False(t, list.Next)

	status, res = env.postJSON(t, "/order.chooseReceive", map[string]any{
		"token":   token,
		"receive": map[string]any{"method": "pickup"},
	}, "")
	assert.Equal(t, http.StatusOK, status)
	assert.Equal(t, "CONFLICT", res.Error.Code)

	status, res = env.submitSlip(t, token, samplePDF)
	assert.Equal(t, http.StatusOK, status)
	assert.Equal(t, "INVALID_REQUEST", res.Error.Code)

	status, res = env.submitSlip(t, token, samplePNG)
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)

	status, res = env.submitSlip(t, token, sampleJPEG)
	assert.Equal(t, http.StatusOK, status)
	assert.Equal(t, "CONFLICT", res.Error.Code)

	req, _ := http.NewRequest(http.MethodGet, env.server.URL+"/order.file?orderId="+order.ID+"&fileId=f1&download=1", nil)
	req.Header.Set("Authorization", "Bearer "+env.token)
	fResp, err := env.client.Do(req)
	require.NoError(t, err)
	bodyBytes, err := io.ReadAll(fResp.Body)
	_ = fResp.Body.Close()
	require.NoError(t, err)
	assert.Equal(t, http.StatusOK, fResp.StatusCode)
	assert.Equal(t, "nosniff", fResp.Header.Get("X-Content-Type-Options"))
	assert.Equal(t, "no-store", fResp.Header.Get("Cache-Control"))
	assert.True(t, strings.HasPrefix(fResp.Header.Get("Content-Disposition"), "attachment;"))
	assert.Equal(t, samplePDF, bodyBytes)

	req, _ = http.NewRequest(http.MethodGet, env.server.URL+"/order.slip?orderId="+order.ID, nil)
	req.Header.Set("Authorization", "Bearer "+env.token)
	sResp, err := env.client.Do(req)
	require.NoError(t, err)
	slipBytes, err := io.ReadAll(sResp.Body)
	_ = sResp.Body.Close()
	require.NoError(t, err)
	assert.Equal(t, http.StatusOK, sResp.StatusCode)
	assert.Equal(t, "image/png", sResp.Header.Get("Content-Type"))
	assert.Equal(t, samplePNG, slipBytes)

	status, res = env.postJSON(t, "/order.reviewSlip", map[string]any{"id": order.ID, "approved": false}, env.token)
	assert.Equal(t, http.StatusBadRequest, status)
	assert.Equal(t, "VALIDATION", res.Error.Code)

	status, res = env.postJSON(t, "/order.reviewSlip", map[string]any{"id": order.ID, "approved": false, "reason": "ภาพไม่ชัด"}, env.token)
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)

	status, res = env.submitSlip(t, token, sampleJPEG)
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)

	var wg sync.WaitGroup
	codes := make([]string, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			_, r := env.postJSON(t, "/order.reviewSlip", map[string]any{"id": order.ID, "approved": true}, env.token)
			if r.OK {
				codes[idx] = "OK"
			} else if r.Error != nil {
				codes[idx] = r.Error.Code
			}
		}(i)
	}
	wg.Wait()
	assert.ElementsMatch(t, []string{"OK", "CONFLICT"}, codes)

	status, res = env.postJSON(t, "/order.advance", map[string]any{"id": order.ID, "from": "printing"}, env.token)
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)

	status, res = env.postJSON(t, "/order.advance", map[string]any{"id": order.ID, "from": "ready"}, env.token)
	assert.Equal(t, http.StatusOK, status)
	assert.Equal(t, "CONFLICT", res.Error.Code)

	status, res = env.postJSON(t, "/order.chooseReceive", map[string]any{
		"token": token,
		"receive": map[string]any{
			"method":    "grab",
			"booking":   "shop",
			"name":      "ผู้รับ",
			"phone":     "0812345678",
			"address":   "บ้านตัวอย่าง",
			"riderNote": "ฝากป้อมยาม",
		},
	}, "")
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)

	status, res = env.postJSON(t, "/order.advance", map[string]any{"id": order.ID, "from": "ready"}, env.token)
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)
	require.NoError(t, json.Unmarshal(res.Result, &order))
	assert.Equal(t, "delivering", order.Status)
	assert.Equal(t, "081-234-5678", order.Receive.Phone)

	status, res = env.postJSON(t, "/order.advance", map[string]any{"id": order.ID, "from": "delivering"}, env.token)
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)
	require.NoError(t, json.Unmarshal(res.Result, &order))
	assert.Equal(t, "done", order.Status)

	status, res = env.postJSON(t, "/order.chooseReceive", map[string]any{
		"token":   token,
		"receive": map[string]any{"method": "pickup"},
	}, "")
	assert.Equal(t, http.StatusOK, status)
	assert.Equal(t, "CONFLICT", res.Error.Code)
}

func TestListPaginationSortAndPriceSnapshot(t *testing.T) {
	env := newTestEnv(t)
	page := pricing.PageSettings{Paper: pricing.PaperA4, Color: pricing.ColorBW, Sides: 1, Copies: 1}

	tok1 := env.createOrder(t, "Alice", "0800000001", [][]pricing.PageSettings{{page}}, samplePDF, "a.pdf")
	tok2 := env.createOrder(t, "Bob", "0800000002", [][]pricing.PageSettings{{page}}, samplePDF, "b.pdf")
	_, r1 := env.submitSlip(t, tok1, samplePNG)
	require.True(t, r1.OK)
	_, r2 := env.submitSlip(t, tok2, samplePNG)
	require.True(t, r2.OK)

	status, res := env.postJSON(t, "/order.list", map[string]any{
		"paginate": map[string]any{"page": 1, "perPage": 1},
		"sort":     map[string]any{"field": "id", "direction": "asc"},
	}, env.token)
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)
	var list apiorder.ListResult
	require.NoError(t, json.Unmarshal(res.Result, &list))
	require.Len(t, list.Items, 1)
	assert.True(t, list.Next)
	assert.Equal(t, "Alice", list.Items[0].Customer.Name)

	_ = env.createOrder(t, "Bob Unpaid", "0800000003", [][]pricing.PageSettings{{page}}, samplePDF, "u.pdf")

	status, res = env.postJSON(t, "/order.list", map[string]any{"search": "Bob"}, env.token)
	require.Equal(t, http.StatusOK, status)
	require.NoError(t, json.Unmarshal(res.Result, &list))
	require.Len(t, list.Items, 1)
	assert.Equal(t, "Bob", list.Items[0].Customer.Name)
	beforeTotal := list.Items[0].Quote.Total

	status, res = env.postJSON(t, "/order.list", map[string]any{
		"paginate": map[string]any{"page": math.MaxInt, "perPage": 10},
	}, env.token)
	assert.Equal(t, http.StatusBadRequest, status)
	assert.Equal(t, "VALIDATION", res.Error.Code)

	status, res = env.postJSON(t, "/order.list", map[string]any{"search": "%"}, env.token)
	require.Equal(t, http.StatusOK, status)
	require.NoError(t, json.Unmarshal(res.Result, &list))
	assert.Empty(t, list.Items)

	_, err := env.db.Exec(`update orders set receive = 'null'::jsonb where token = $1`, tok1)
	require.NoError(t, err)
	var tok1ID string
	require.NoError(t, env.db.QueryRow(`select id from orders where token = $1`, tok1).Scan(&tok1ID))
	status, res = env.postJSON(t, "/order.reviewSlip", map[string]any{"id": tok1ID, "approved": true}, env.token)
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)
	status, res = env.postJSON(t, "/order.advance", map[string]any{"id": tok1ID, "from": "printing"}, env.token)
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)
	status, res = env.postJSON(t, "/order.advance", map[string]any{"id": tok1ID, "from": "ready"}, env.token)
	assert.Equal(t, http.StatusOK, status)
	assert.Equal(t, "CONFLICT", res.Error.Code)

	status, res = env.postJSON(t, "/order.list", map[string]any{
		"sort": map[string]any{"field": "password; drop table orders", "direction": "asc"},
	}, env.token)
	assert.Equal(t, http.StatusBadRequest, status)
	assert.Equal(t, "VALIDATION", res.Error.Code)

	bad := pricing.DefaultPrices()
	bad.A4Bulk.BW = []pricing.BulkTier{{From: 50, Price: 4}, {From: 40, Price: 3}}
	status, res = env.postJSON(t, "/price.save", bad, env.token)
	assert.Equal(t, http.StatusBadRequest, status)
	assert.Equal(t, "VALIDATION", res.Error.Code)

	updated := pricing.DefaultPrices()
	updated.Rates["a4-bw-single"] = 12
	status, res = env.postJSON(t, "/price.save", updated, env.token)
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK)

	_, rGet := env.postJSON(t, "/order.getByToken", map[string]any{"token": tok2}, "")
	var afterOrder apiorder.Order
	require.NoError(t, json.Unmarshal(rGet.Result, &afterOrder))
	assert.Equal(t, beforeTotal, afterOrder.Quote.Total)
}
