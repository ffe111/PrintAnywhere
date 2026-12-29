package api_test

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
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
	files  *storage.Store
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
	return newTestEnvWithDeps(t, nil)
}

func newTestEnvWithDeps(t *testing.T, configure func(*api.Dependencies)) *apiEnv {
	t.Helper()
	ctx, db := tu.NewDB(t, schema.Migrate)
	require.NoError(t, apiauth.EnsureAdmin(ctx, "admin", "secret-pass"))

	files, err := storage.New(t.TempDir())
	require.NoError(t, err)

	deps := api.Dependencies{
		Files:      files,
		SessionTTL: time.Hour,
	}
	if configure != nil {
		configure(&deps)
	}

	mux := httpmux.New()
	am := api.NewRPCManager()
	api.Mount(mux, am, deps)
	handler := api.CORSMiddleware("http://localhost:3000")(pgctx.Middleware(db)(mux))
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)

	env := &apiEnv{server: srv, client: srv.Client(), db: db, files: files}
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
	return e.postJSONHeaders(t, path, body, token, nil)
}

func (e *apiEnv) postJSONHeaders(t *testing.T, path string, body any, token string, headers map[string]string) (int, rpcResp) {
	t.Helper()
	h := make(http.Header)
	for k, v := range headers {
		h.Set(k, v)
	}
	return e.postJSONMultiHeaders(t, path, body, token, h)
}

func (e *apiEnv) postJSONMultiHeaders(t *testing.T, path string, body any, token string, headers http.Header) (int, rpcResp) {
	t.Helper()
	raw, err := json.Marshal(body)
	require.NoError(t, err)
	req, err := http.NewRequest(http.MethodPost, e.server.URL+path, bytes.NewReader(raw))
	require.NoError(t, err)
	for k, vals := range headers {
		for _, v := range vals {
			req.Header.Add(k, v)
		}
	}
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

// submitSlip picks up at the shop unless the test already chose how to receive the order.
func (e *apiEnv) submitSlip(t *testing.T, token string, data []byte) (int, rpcResp) {
	t.Helper()
	_, err := e.db.Exec(`update orders set receive = '{"method":"pickup"}' where token = $1 and receive is null`, token)
	require.NoError(t, err)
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

	// ต้องเลือกวิธีรับก่อนจ่าย และร้านเห็นออเดอร์ทันทีที่เลือก
	slip := []struct {
		field, name string
		data        []byte
	}{{"slip", "slip.png", samplePNG}}
	_, res = env.postMultipart(t, "/order.submitSlip", map[string]string{"token": token}, slip)
	require.False(t, res.OK)
	assert.Equal(t, "CONFLICT", res.Error.Code)
	status, res = env.postJSON(t, "/order.chooseReceive", map[string]any{
		"token":   token,
		"receive": map[string]any{"method": "pickup"},
	}, "")
	require.Equal(t, http.StatusOK, status)
	require.True(t, res.OK, "err=%v", res.Error)
	_, res = env.postJSON(t, "/order.list", map[string]any{}, env.token)
	require.NoError(t, json.Unmarshal(res.Result, &list))
	require.Len(t, list.Items, 1)
	assert.Equal(t, "awaiting_payment", list.Items[0].Status)
	_, code := env.adminOrder(t, "/order.advance", map[string]any{"id": order.ID, "from": "awaiting_payment"})
	assert.Equal(t, "CONFLICT", code, "the shop cannot start an unpaid order")
	_, code = env.adminOrder(t, "/order.setPrinted", map[string]any{"id": order.ID, "job": "f1:0", "printed": true})
	assert.Equal(t, "CONFLICT", code)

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

	// ออเดอร์ที่จ่ายก่อนมีกติกานี้ อาจยังไม่ได้เลือกวิธีรับ
	_, err = env.db.Exec(`update orders set receive = null where token = $1`, token)
	require.NoError(t, err)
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

func TestPhotocopySteps(t *testing.T) {
	env := newTestEnv(t)
	page := pricing.PageSettings{Paper: pricing.PaperA4, Color: pricing.ColorBW, Sides: 1, Copies: 1, Photocopies: 4}
	plain := page
	plain.Photocopies = 0
	token := env.createOrder(t, "ถ่ายเอกสาร", "0800000009", [][]pricing.PageSettings{{page, plain}}, samplePDF, "a.pdf")
	_, res := env.submitSlip(t, token, samplePNG)
	require.True(t, res.OK)
	var order apiorder.Order
	require.NoError(t, json.Unmarshal(res.Result, &order))
	require.Len(t, order.Files[0].Jobs, 2)
	assert.Equal(t, 4, order.Files[0].Jobs[0].Photocopies)
	rates := map[string]float64{}
	for _, line := range order.Quote.Lines {
		rates[line.Rate] = line.Amount
	}
	assert.Equal(t, map[string]float64{"a4-bw-single": 10, "copy-a4-bw-single": 8}, rates)

	_, code := env.adminOrder(t, "/order.reviewSlip", map[string]any{"id": order.ID, "approved": true})
	require.Empty(t, code)
	tick := func(job string) (apiorder.Order, string) {
		return env.adminOrder(t, "/order.setPrinted", map[string]any{"id": order.ID, "job": job, "printed": true})
	}
	_, code = tick("f1:0")
	require.Empty(t, code)
	order, code = tick("f1:0:copy")
	require.Empty(t, code)
	assert.Equal(t, []string{"f1:0", "f1:0:copy"}, order.Printed)
	_, code = tick("f1:1:copy")
	assert.Equal(t, "INVALID_REQUEST", code, "nothing to photocopy in this job")
}

func TestShopServices(t *testing.T) {
	env := newTestEnv(t)
	create := func(settings string) rpcResp {
		_, res := env.postMultipart(t, "/order.create", map[string]string{
			"name": "ทดสอบ", "phone": "0800000009", "settings": settings,
		}, []struct {
			field, name string
			data        []byte
		}{{"files", "a.png", samplePNG}})
		return res
	}

	res := create(`[[{"paper":"id-1-5","color":"color","sides":1,"copies":24}]]`)
	require.True(t, res.OK, "err=%v", res.Error)
	var created apiorder.CreateResult
	require.NoError(t, json.Unmarshal(res.Result, &created))
	_, res = env.postJSON(t, "/order.getByToken", map[string]any{"token": created.Token}, "")
	var order apiorder.Order
	require.NoError(t, json.Unmarshal(res.Result, &order))
	assert.GreaterOrEqual(t, order.Quote.Total, 190.0)
	res = create(`[[{"paper":"id-1","color":"color","sides":1,"copies":7}]]`)
	require.False(t, res.OK)
	assert.Equal(t, "VALIDATION", res.Error.Code)

	res = create(`[[{"paper":"a5","color":"bw","sides":1,"copies":1,"photocopies":4}]]`)
	require.True(t, res.OK, "err=%v", res.Error)

	// เครื่องเย็บของร้านรับได้ 100 แผ่นต่อชุด หน้า-หลังนับเป็นแผ่น
	staple := func(pages, sides int) rpcResp {
		raw, err := json.Marshal([][]pricing.PageSettings{slices.Repeat([]pricing.PageSettings{{Paper: pricing.PaperA4, Color: pricing.ColorBW, Sides: sides, Copies: 1}}, pages)})
		require.NoError(t, err)
		_, res := env.postMultipart(t, "/order.create", map[string]string{
			"name": "ทดสอบ", "phone": "0800000009", "settings": string(raw), "staple": "[true]",
		}, []struct {
			field, name string
			data        []byte
		}{{"files", "a.pdf", samplePDF}})
		return res
	}
	assert.True(t, staple(100, 1).OK)
	assert.True(t, staple(200, 2).OK)
	res = staple(101, 1)
	require.False(t, res.OK)
	assert.Equal(t, "VALIDATION", res.Error.Code)

	token := env.createOrder(t, "เคลือบ", "0800000009", [][]pricing.PageSettings{{{Paper: pricing.PaperA4, Color: pricing.ColorBW, Sides: 1, Copies: 1, Laminate: true}}}, samplePDF, "a.pdf")
	_, res = env.submitSlip(t, token, samplePNG)
	require.True(t, res.OK)
	require.NoError(t, json.Unmarshal(res.Result, &order))
	_, code := env.adminOrder(t, "/order.reviewSlip", map[string]any{"id": order.ID, "approved": true})
	require.Empty(t, code)
	order, code = env.adminOrder(t, "/order.setPrinted", map[string]any{"id": order.ID, "job": "f1:0:laminate", "printed": true})
	require.Empty(t, code)
	assert.Equal(t, []string{"f1:0:laminate"}, order.Printed)
}

func TestStapleAndBorderless(t *testing.T) {
	env := newTestEnv(t)
	files := []struct {
		field, name string
		data        []byte
	}{{"files", "a.pdf", samplePDF}, {"files", "b.png", samplePNG}}
	create := func(staple string) rpcResp {
		_, res := env.postMultipart(t, "/order.create", map[string]string{
			"name":     "ทดสอบ",
			"phone":    "0800000009",
			"settings": `[[{"paper":"a4","color":"bw","sides":1,"copies":1}],[{"paper":"photo-a4","color":"color","sides":1,"copies":1,"borderless":true}]]`,
			"staple":   staple,
		}, files)
		return res
	}

	res := create("[true,false]")
	require.True(t, res.OK, "err=%v", res.Error)
	var created apiorder.CreateResult
	require.NoError(t, json.Unmarshal(res.Result, &created))
	_, res = env.postJSON(t, "/order.getByToken", map[string]any{"token": created.Token}, "")
	var order apiorder.Order
	require.NoError(t, json.Unmarshal(res.Result, &order))
	require.Len(t, order.Files, 2)
	assert.True(t, order.Files[0].Staple)
	assert.False(t, order.Files[1].Staple)
	assert.Nil(t, order.Files[0].Jobs[0].Borderless)
	assert.True(t, *order.Files[1].Jobs[0].Borderless)

	for _, bad := range []string{"[true]", "null", "nope"} {
		res = create(bad)
		require.False(t, res.OK, bad)
		assert.Equal(t, "VALIDATION", res.Error.Code)
	}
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

func TestDiscount(t *testing.T) {
	env := newTestEnv(t)
	page := pricing.PageSettings{Paper: pricing.PaperA4, Color: pricing.ColorBW, Sides: 1, Copies: 10}

	post := func(path string, body map[string]any, token string) (apiorder.Order, string) {
		t.Helper()
		_, res := env.postJSON(t, path, body, token)
		if !res.OK {
			return apiorder.Order{}, res.Error.Code
		}
		var order apiorder.Order
		require.NoError(t, json.Unmarshal(res.Result, &order))
		return order, ""
	}
	listed := func() []apiorder.Order {
		t.Helper()
		_, res := env.postJSON(t, "/order.list", map[string]any{}, env.token)
		var list apiorder.ListResult
		require.NoError(t, json.Unmarshal(res.Result, &list))
		return list.Items
	}

	tok := env.createOrder(t, "มินตรา", "0800000001", [][]pricing.PageSettings{{page}}, samplePDF, "a.pdf")
	order, code := post("/order.getByToken", map[string]any{"token": tok}, "")
	require.Empty(t, code)
	assert.Nil(t, order.Discount)
	assert.Empty(t, listed())
	id := order.ID

	_, code = post("/order.setDiscount", map[string]any{"id": id, "total": 30}, env.token)
	assert.Equal(t, "CONFLICT", code, "the shop cannot change a price nobody asked about")

	// ขอแล้วร้านเห็น ยกเลิกแล้วหายไป
	order, code = post("/order.requestDiscount", map[string]any{"token": tok, "requested": true}, "")
	require.Empty(t, code)
	assert.Equal(t, "requested", *order.Discount)
	require.Len(t, listed(), 1)
	order, code = post("/order.requestDiscount", map[string]any{"token": tok, "requested": true}, "")
	require.Empty(t, code)
	assert.Len(t, order.Events, 2, "asking twice is one request")
	order, code = post("/order.requestDiscount", map[string]any{"token": tok, "requested": false}, "")
	require.Empty(t, code)
	assert.Nil(t, order.Discount)
	assert.Empty(t, listed())
	_, code = post("/order.requestDiscount", map[string]any{"token": tok, "requested": true}, "")
	require.Empty(t, code)

	_, code = post("/order.setDiscount", map[string]any{"id": id, "total": 40}, "")
	assert.Equal(t, "UNAUTHORIZED", code)
	for _, total := range []float64{0, -5} {
		_, code = post("/order.setDiscount", map[string]any{"id": id, "total": total}, env.token)
		assert.Equal(t, "VALIDATION", code)
	}
	_, code = post("/order.setDiscount", map[string]any{"id": id, "total": 50}, env.token)
	assert.Equal(t, "INVALID_REQUEST", code)

	order, code = post("/order.setDiscount", map[string]any{"id": id, "total": 40.5}, env.token)
	require.Empty(t, code)
	assert.Equal(t, "agreed", *order.Discount)
	assert.Equal(t, 40.5, order.Quote.Total)
	assert.Equal(t, 9.5, order.Quote.Discount)
	assert.Equal(t, "40.5", order.Events[len(order.Events)-1].Note)

	// แก้ราคาซ้ำคิดจากราคาปกติเสมอ และย้อนกลับได้ราคาเดิม
	order, code = post("/order.setDiscount", map[string]any{"id": id, "total": 45}, env.token)
	require.Empty(t, code)
	assert.Equal(t, 5.0, order.Quote.Discount)
	order, code = post("/order.undo", map[string]any{"id": id, "eventAt": order.Events[len(order.Events)-1].At}, env.token)
	require.Empty(t, code)
	assert.Equal(t, "awaiting_payment", order.Status)
	assert.Equal(t, "requested", *order.Discount)
	assert.Equal(t, 50.0, order.Quote.Total)
	assert.Zero(t, order.Quote.Discount)

	order, code = post("/order.setDiscount", map[string]any{"id": id, "total": 45}, env.token)
	require.Empty(t, code)
	_, code = post("/order.requestDiscount", map[string]any{"token": tok, "requested": false}, "")
	assert.Equal(t, "CONFLICT", code)

	_, code = post("/order.chooseReceive", map[string]any{"token": tok, "receive": map[string]any{"method": "pickup"}}, "")
	require.Empty(t, code)
	// ลูกค้าเห็นยอดเก่าอยู่ ต้องดูยอดใหม่ก่อน
	slip := []struct {
		field, name string
		data        []byte
	}{{"slip", "slip.png", samplePNG}}
	_, res := env.postMultipart(t, "/order.submitSlip", map[string]string{"token": tok, "total": "50"}, slip)
	require.False(t, res.OK)
	assert.Equal(t, "CONFLICT", res.Error.Code)
	order, _ = post("/order.getByToken", map[string]any{"token": tok}, "")
	assert.Equal(t, "awaiting_payment", order.Status)
	_, res = env.postMultipart(t, "/order.submitSlip", map[string]string{"token": tok, "total": "45"}, slip)
	require.True(t, res.OK, "err=%v", res.Error)
	_, code = post("/order.setDiscount", map[string]any{"id": id, "total": 10}, env.token)
	assert.Equal(t, "CONFLICT", code, "the price is final once a slip is in")

	// ขอตั้งแต่ตอนสั่ง ร้านไม่ลด
	settings, _ := json.Marshal([][]pricing.PageSettings{{page}})
	_, res = env.postMultipart(t, "/order.create", map[string]string{
		"name": "ธีรภัทร", "phone": "0800000002", "settings": string(settings), "askDiscount": "true",
	}, []struct {
		field, name string
		data        []byte
	}{{"files", "b.pdf", samplePDF}})
	require.True(t, res.OK, "err=%v", res.Error)
	var created apiorder.CreateResult
	require.NoError(t, json.Unmarshal(res.Result, &created))
	order, _ = post("/order.getByToken", map[string]any{"token": created.Token}, "")
	assert.Equal(t, "requested", *order.Discount)
	order, code = post("/order.setDiscount", map[string]any{"id": order.ID, "total": nil}, env.token)
	require.Empty(t, code)
	assert.Equal(t, "declined", *order.Discount)
	assert.Equal(t, 50.0, order.Quote.Total)
	assert.Len(t, listed(), 2)

	// ตอบแล้วแต่ไม่จ่าย ไม่ค้างในคิวตลอดไป
	_, err := env.db.Exec(`update orders set created_at = now() - interval '3 days' where id = $1`, order.ID)
	require.NoError(t, err)
	assert.Len(t, listed(), 1)
}

func TestLoginRateLimitAndProxyTrust(t *testing.T) {
	t.Run("limits per username across IPs and unlocks after lockout", func(t *testing.T) {
		var mu sync.Mutex
		now := time.Date(2026, 12, 25, 10, 0, 0, 0, time.UTC)
		env := newTestEnvWithDeps(t, func(deps *api.Dependencies) {
			deps.TrustProxy = true
			deps.Now = func() time.Time {
				mu.Lock()
				defer mu.Unlock()
				return now
			}
		})

		for i := 1; i <= 5; i++ {
			ip := "203.0.113." + string(rune('0'+i))
			status, res := env.postJSONHeaders(t, "/auth.login", map[string]any{
				"username": "admin",
				"password": "wrong",
			}, "", map[string]string{"X-Forwarded-For": ip})
			assert.Equal(t, http.StatusOK, status)
			assert.False(t, res.OK)
			require.NotNil(t, res.Error)
			assert.Equal(t, "INVALID_CREDENTIALS", res.Error.Code)
		}

		status, res := env.postJSONHeaders(t, "/auth.login", map[string]any{
			"username": "admin",
			"password": "secret-pass",
		}, "", map[string]string{"X-Forwarded-For": "203.0.113.6"})
		assert.Equal(t, http.StatusOK, status)
		assert.False(t, res.OK)
		require.NotNil(t, res.Error)
		assert.Equal(t, "TOO_MANY_REQUESTS", res.Error.Code)

		mu.Lock()
		now = now.Add(61 * time.Second)
		mu.Unlock()

		status, res = env.postJSONHeaders(t, "/auth.login", map[string]any{
			"username": "admin",
			"password": "secret-pass",
		}, "", map[string]string{"X-Forwarded-For": "203.0.113.6"})
		assert.Equal(t, http.StatusOK, status)
		assert.True(t, res.OK)
	})

	t.Run("limits per IP across unknown usernames using dummy hash path", func(t *testing.T) {
		env := newTestEnvWithDeps(t, func(deps *api.Dependencies) {
			deps.TrustProxy = true
		})

		for i := 1; i <= 5; i++ {
			status, res := env.postJSONHeaders(t, "/auth.login", map[string]any{
				"username": "nope" + string(rune('0'+i)),
				"password": "wrong",
			}, "", map[string]string{"X-Forwarded-For": "198.51.100.10"})
			assert.Equal(t, http.StatusOK, status)
			assert.False(t, res.OK)
			require.NotNil(t, res.Error)
			assert.Equal(t, "INVALID_CREDENTIALS", res.Error.Code)
		}

		status, res := env.postJSONHeaders(t, "/auth.login", map[string]any{
			"username": "admin",
			"password": "secret-pass",
		}, "", map[string]string{"X-Forwarded-For": "198.51.100.10"})
		assert.Equal(t, http.StatusOK, status)
		assert.False(t, res.OK)
		require.NotNil(t, res.Error)
		assert.Equal(t, "TOO_MANY_REQUESTS", res.Error.Code)

		status, res = env.postJSONHeaders(t, "/auth.login", map[string]any{
			"username": "admin",
			"password": "secret-pass",
		}, "", map[string]string{"X-Forwarded-For": "198.51.100.11"})
		assert.Equal(t, http.StatusOK, status)
		assert.True(t, res.OK)
	})

	t.Run("ignores spoofed X-Forwarded-For when TrustProxy is false", func(t *testing.T) {
		env := newTestEnvWithDeps(t, func(deps *api.Dependencies) {
			deps.TrustProxy = false
		})

		for i := 1; i <= 5; i++ {
			ip := "198.51.100." + string(rune('0'+i))
			status, res := env.postJSONHeaders(t, "/auth.login", map[string]any{
				"username": "spoof" + string(rune('0'+i)),
				"password": "wrong",
			}, "", map[string]string{"X-Forwarded-For": ip})
			assert.Equal(t, http.StatusOK, status)
			assert.False(t, res.OK)
			require.NotNil(t, res.Error)
			assert.Equal(t, "INVALID_CREDENTIALS", res.Error.Code)
		}

		status, res := env.postJSONHeaders(t, "/auth.login", map[string]any{
			"username": "admin",
			"password": "secret-pass",
		}, "", map[string]string{"X-Forwarded-For": "198.51.100.99"})
		assert.Equal(t, http.StatusOK, status)
		assert.False(t, res.OK)
		require.NotNil(t, res.Error)
		assert.Equal(t, "TOO_MANY_REQUESTS", res.Error.Code)
	})

	t.Run("blocks concurrent burst past 5 attempts without TOCTOU bypass", func(t *testing.T) {
		env := newTestEnvWithDeps(t, func(deps *api.Dependencies) {
			deps.TrustProxy = true
		})

		const total = 12
		results := make([]string, total)
		start := make(chan struct{})
		var wg sync.WaitGroup
		for i := 0; i < total; i++ {
			wg.Add(1)
			go func(idx int) {
				defer wg.Done()
				<-start
				ip := fmt.Sprintf("203.0.113.%d", idx+1)
				_, res := env.postJSONHeaders(t, "/auth.login", map[string]any{
					"username": "admin",
					"password": "wrong",
				}, "", map[string]string{"X-Forwarded-For": ip})
				if res.Error != nil {
					results[idx] = res.Error.Code
				}
			}(i)
		}
		close(start)
		wg.Wait()

		var invalidCount, limitedCount int
		for _, code := range results {
			switch code {
			case "INVALID_CREDENTIALS":
				invalidCount++
			case "TOO_MANY_REQUESTS":
				limitedCount++
			}
		}
		assert.Equal(t, 5, invalidCount)
		assert.Equal(t, 7, limitedCount)
	})

	t.Run("uses rightmost valid X-Forwarded-For, X-Real-Ip fallback, and unmaps IPv4-mapped IPv6", func(t *testing.T) {
		env := newTestEnvWithDeps(t, func(deps *api.Dependencies) {
			deps.TrustProxy = true
		})

		h1 := http.Header{"X-Forwarded-For": {"garbage, 203.0.113.20"}}
		_, r := env.postJSONMultiHeaders(t, "/auth.login", map[string]any{"username": "u1", "password": "x"}, "", h1)
		assert.Equal(t, "INVALID_CREDENTIALS", r.Error.Code)

		h2 := http.Header{"X-Forwarded-For": {"1.2.3.4, 203.0.113.20"}}
		_, r = env.postJSONMultiHeaders(t, "/auth.login", map[string]any{"username": "u2", "password": "x"}, "", h2)
		assert.Equal(t, "INVALID_CREDENTIALS", r.Error.Code)

		h3 := http.Header{"X-Forwarded-For": {"1.2.3.4", "203.0.113.20"}}
		_, r = env.postJSONMultiHeaders(t, "/auth.login", map[string]any{"username": "u3", "password": "x"}, "", h3)
		assert.Equal(t, "INVALID_CREDENTIALS", r.Error.Code)
		_, r = env.postJSONMultiHeaders(t, "/auth.login", map[string]any{"username": "u4", "password": "x"}, "", h3)
		assert.Equal(t, "INVALID_CREDENTIALS", r.Error.Code)
		_, r = env.postJSONMultiHeaders(t, "/auth.login", map[string]any{"username": "u5", "password": "x"}, "", h3)
		assert.Equal(t, "INVALID_CREDENTIALS", r.Error.Code)

		_, r = env.postJSONHeaders(t, "/auth.login", map[string]any{"username": "admin", "password": "secret-pass"}, "", map[string]string{"X-Forwarded-For": "203.0.113.20"})
		assert.Equal(t, "TOO_MANY_REQUESTS", r.Error.Code)

		_, r = env.postJSONHeaders(t, "/auth.login", map[string]any{"username": "admin", "password": "secret-pass"}, "", map[string]string{"X-Forwarded-For": "203.0.113.99"})
		assert.True(t, r.OK)

		for i := 1; i <= 3; i++ {
			_, r = env.postJSONHeaders(t, "/auth.login", map[string]any{"username": "m" + string(rune('0'+i)), "password": "x"}, "", map[string]string{"X-Forwarded-For": "::ffff:203.0.113.22"})
			assert.Equal(t, "INVALID_CREDENTIALS", r.Error.Code)
		}
		for i := 4; i <= 5; i++ {
			_, r = env.postJSONHeaders(t, "/auth.login", map[string]any{"username": "m" + string(rune('0'+i)), "password": "x"}, "", map[string]string{"X-Forwarded-For": "203.0.113.22"})
			assert.Equal(t, "INVALID_CREDENTIALS", r.Error.Code)
		}
		_, r = env.postJSONHeaders(t, "/auth.login", map[string]any{"username": "admin", "password": "secret-pass"}, "", map[string]string{"X-Forwarded-For": "203.0.113.22"})
		assert.Equal(t, "TOO_MANY_REQUESTS", r.Error.Code)

		for i := 1; i <= 5; i++ {
			_, r = env.postJSONHeaders(t, "/auth.login", map[string]any{"username": "x" + string(rune('0'+i)), "password": "x"}, "", map[string]string{"X-Real-Ip": "203.0.113.21"})
			assert.Equal(t, "INVALID_CREDENTIALS", r.Error.Code)
		}
		_, r = env.postJSONHeaders(t, "/auth.login", map[string]any{"username": "admin", "password": "secret-pass"}, "", map[string]string{"X-Real-Ip": "203.0.113.21"})
		assert.Equal(t, "TOO_MANY_REQUESTS", r.Error.Code)
	})
}

func (e *apiEnv) adminOrder(t *testing.T, path string, body map[string]any) (apiorder.Order, string) {
	t.Helper()
	_, res := e.postJSON(t, path, body, e.token)
	if !res.OK {
		require.NotNil(t, res.Error)
		return apiorder.Order{}, res.Error.Code
	}
	var order apiorder.Order
	require.NoError(t, json.Unmarshal(res.Result, &order))
	return order, ""
}

func (e *apiEnv) orderInReview(t *testing.T) (token string, order apiorder.Order) {
	t.Helper()
	page := pricing.PageSettings{Paper: pricing.PaperA4, Color: pricing.ColorBW, Sides: 1, Copies: 1}
	token = e.createOrder(t, "Alice", "0800000001", [][]pricing.PageSettings{{page}}, samplePDF, "a.pdf")
	_, res := e.submitSlip(t, token, samplePNG)
	require.True(t, res.OK)
	require.NoError(t, json.Unmarshal(res.Result, &order))
	return token, order
}

func lastAt(o apiorder.Order) string { return o.Events[len(o.Events)-1].At }

func TestUndo(t *testing.T) {
	env := newTestEnv(t)
	token, order := env.orderInReview(t)
	id := order.ID

	approved, code := env.adminOrder(t, "/order.reviewSlip", map[string]any{"id": id, "approved": true})
	require.Empty(t, code)
	undone, code := env.adminOrder(t, "/order.undo", map[string]any{"id": id, "eventAt": lastAt(approved)})
	require.Empty(t, code)
	assert.Equal(t, "slip_review", undone.Status)
	assert.Equal(t, "undone", undone.Events[len(undone.Events)-1].Type)

	_, code = env.adminOrder(t, "/order.undo", map[string]any{"id": id, "eventAt": lastAt(approved)})
	assert.Equal(t, "CONFLICT", code, "the same action cannot be undone twice")

	rejected, code := env.adminOrder(t, "/order.reviewSlip", map[string]any{"id": id, "approved": false, "reason": "x"})
	require.Empty(t, code)
	_, res := env.submitSlip(t, token, sampleJPEG)
	require.True(t, res.OK)
	_, code = env.adminOrder(t, "/order.undo", map[string]any{"id": id, "eventAt": lastAt(rejected)})
	assert.Equal(t, "CONFLICT", code, "a new slip from the customer blocks the undo")

	_, code = env.adminOrder(t, "/order.undo", map[string]any{"id": id, "eventAt": "nonsense"})
	assert.Equal(t, "VALIDATION", code)
}

func TestSetPrinted(t *testing.T) {
	env := newTestEnv(t)
	_, order := env.orderInReview(t)
	id := order.ID
	assert.NotNil(t, order.Printed)
	assert.Empty(t, order.Printed)

	tick := func(job string, printed bool) (apiorder.Order, string) {
		return env.adminOrder(t, "/order.setPrinted", map[string]any{"id": id, "job": job, "printed": printed})
	}

	_, code := tick("f1:0", true)
	assert.Equal(t, "CONFLICT", code, "only while printing")

	_, code = env.adminOrder(t, "/order.reviewSlip", map[string]any{"id": id, "approved": true})
	require.Empty(t, code)

	_, code = tick("f9:0", true)
	assert.Equal(t, "INVALID_REQUEST", code)

	got, code := tick("f1:0", true)
	require.Empty(t, code)
	got, code = tick("f1:0", true)
	require.Empty(t, code)
	assert.Equal(t, []string{"f1:0"}, got.Printed)
	got, code = tick("f1:0", false)
	require.Empty(t, code)
	assert.Empty(t, got.Printed)
}

func TestOrderCleanup(t *testing.T) {
	env := newTestEnv(t)
	ctx := pgctx.NewContext(t.Context(), env.db)
	settings := [][]pricing.PageSettings{{{Paper: "a4", Color: "bw", Sides: 1, Copies: 1}}}
	now := time.Now().UTC()

	getStatus := func(path string) int {
		t.Helper()
		req, err := http.NewRequest(http.MethodGet, env.server.URL+path, nil)
		require.NoError(t, err)
		req.Header.Set("Authorization", "Bearer "+env.token)
		resp, err := env.client.Do(req)
		require.NoError(t, err)
		_ = resp.Body.Close()
		return resp.StatusCode
	}
	fileKey := func(orderID string) string {
		t.Helper()
		var key string
		require.NoError(t, env.db.QueryRowContext(ctx, `select storage_key from order_files where order_id = $1 and id = 'f1'`, orderID).Scan(&key))
		return key
	}
	slipKey := func(orderID string) string {
		t.Helper()
		var key string
		require.NoError(t, env.db.QueryRowContext(ctx, `select storage_key from order_slips where order_id = $1 order by id desc limit 1`, orderID).Scan(&key))
		return key
	}
	assertExists := func(key string, exists bool) {
		t.Helper()
		f, err := env.files.Open(key)
		if exists {
			require.NoError(t, err, "expected %s to exist", key)
			_ = f.Close()
			return
		}
		assert.ErrorIs(t, err, os.ErrNotExist, "expected %s to be deleted", key)
	}

	// Done order older than retention (file and slip purged)
	oldDoneTok := env.createOrder(t, "เก่า", "0812345601", settings, samplePDF, "old.pdf")
	_, res := env.submitSlip(t, oldDoneTok, samplePNG)
	require.True(t, res.OK)
	var oldDone apiorder.Order
	require.NoError(t, json.Unmarshal(res.Result, &oldDone))
	_, code := env.adminOrder(t, "/order.reviewSlip", map[string]any{"id": oldDone.ID, "approved": true})
	require.Empty(t, code)
	_, res = env.postJSON(t, "/order.chooseReceive", map[string]any{"token": oldDoneTok, "receive": map[string]any{"method": "pickup"}}, "")
	require.True(t, res.OK)
	_, code = env.adminOrder(t, "/order.advance", map[string]any{"id": oldDone.ID, "from": apiorder.StatusPrinting})
	require.Empty(t, code)
	_, code = env.adminOrder(t, "/order.advance", map[string]any{"id": oldDone.ID, "from": apiorder.StatusReady})
	require.Empty(t, code)
	_, err := env.db.ExecContext(ctx, `update order_events set at = $1 where order_id = $2 and type = 'completed'`, now.Add(-8*24*time.Hour), oldDone.ID)
	require.NoError(t, err)
	_, err = env.db.ExecContext(ctx, `update order_slips set uploaded_at = $1 where order_id = $2`, now.Add(-91*24*time.Hour), oldDone.ID)
	require.NoError(t, err)

	// Fresh done order (kept)
	freshDoneTok := env.createOrder(t, "ใหม่", "0812345602", settings, samplePDF, "fresh.pdf")
	_, res = env.submitSlip(t, freshDoneTok, samplePNG)
	require.True(t, res.OK)
	var freshDone apiorder.Order
	require.NoError(t, json.Unmarshal(res.Result, &freshDone))
	_, code = env.adminOrder(t, "/order.reviewSlip", map[string]any{"id": freshDone.ID, "approved": true})
	require.Empty(t, code)
	_, res = env.postJSON(t, "/order.chooseReceive", map[string]any{"token": freshDoneTok, "receive": map[string]any{"method": "pickup"}}, "")
	require.True(t, res.OK)
	_, code = env.adminOrder(t, "/order.advance", map[string]any{"id": freshDone.ID, "from": apiorder.StatusPrinting})
	require.Empty(t, code)
	_, code = env.adminOrder(t, "/order.advance", map[string]any{"id": freshDone.ID, "from": apiorder.StatusReady})
	require.Empty(t, code)

	// Abandoned unpaid order (purged)
	abandonedTok := env.createOrder(t, "ทิ้ง", "0812345603", settings, samplePDF, "drop.pdf")
	var abandonedID string
	require.NoError(t, env.db.QueryRowContext(ctx, `select id from orders where token = $1`, abandonedTok).Scan(&abandonedID))
	_, err = env.db.ExecContext(ctx, `update orders set created_at = $1 where id = $2`, now.Add(-49*time.Hour), abandonedID)
	require.NoError(t, err)

	// Unpaid order with active discount request (kept)
	discTok := env.createOrder(t, "ขอส่วนลด", "0812345604", settings, samplePDF, "disc.pdf")
	_, res = env.postJSON(t, "/order.requestDiscount", map[string]any{"token": discTok, "requested": true}, "")
	require.True(t, res.OK)
	var discID string
	require.NoError(t, env.db.QueryRowContext(ctx, `select id from orders where token = $1`, discTok).Scan(&discID))
	_, err = env.db.ExecContext(ctx, `update orders set created_at = $1 where id = $2`, now.Add(-72*time.Hour), discID)
	require.NoError(t, err)

	oldDoneFileKey := fileKey(oldDone.ID)
	oldDoneSlipKey := slipKey(oldDone.ID)
	freshDoneFileKey := fileKey(freshDone.ID)
	freshDoneSlipKey := slipKey(freshDone.ID)
	abandonedFileKey := fileKey(abandonedID)
	discFileKey := fileKey(discID)

	// Zero durations disable cleanup
	zeroRes, err := apiorder.Cleanup(ctx, env.files, apiorder.CleanupPolicy{}, now)
	require.NoError(t, err)
	assert.Equal(t, apiorder.CleanupResult{}, zeroRes)
	assertExists(oldDoneFileKey, true)
	assertExists(abandonedFileKey, true)
	assertExists(oldDoneSlipKey, true)

	policy := apiorder.CleanupPolicy{
		DoneFiles:      7 * 24 * time.Hour,
		AbandonedFiles: 48 * time.Hour,
		Slips:          90 * 24 * time.Hour,
	}
	got, err := apiorder.Cleanup(ctx, env.files, policy, now)
	require.NoError(t, err)
	assert.Equal(t, apiorder.CleanupResult{DoneFiles: 1, AbandonedFiles: 1, Slips: 1}, got)

	assertExists(oldDoneFileKey, false)
	assertExists(oldDoneSlipKey, false)
	assertExists(abandonedFileKey, false)
	assertExists(freshDoneFileKey, true)
	assertExists(freshDoneSlipKey, true)
	assertExists(discFileKey, true)

	assert.Equal(t, http.StatusNotFound, getStatus("/order.file?orderId="+oldDone.ID+"&fileId=f1"))
	assert.Equal(t, http.StatusNotFound, getStatus("/order.slip?orderId="+oldDone.ID))
	assert.Equal(t, http.StatusNotFound, getStatus("/order.file?orderId="+abandonedID+"&fileId=f1"))
	assert.Equal(t, http.StatusOK, getStatus("/order.file?orderId="+freshDone.ID+"&fileId=f1"))
	assert.Equal(t, http.StatusOK, getStatus("/order.slip?orderId="+freshDone.ID))
	assert.Equal(t, http.StatusOK, getStatus("/order.file?orderId="+discID+"&fileId=f1"))

	// Order metadata stays intact
	status, res := env.postJSON(t, "/order.get", map[string]any{"id": oldDone.ID}, env.token)
	assert.Equal(t, http.StatusOK, status)
	assert.True(t, res.OK)

	// Idempotent second run
	again, err := apiorder.Cleanup(ctx, env.files, policy, now)
	require.NoError(t, err)
	assert.Equal(t, apiorder.CleanupResult{}, again)
}

func TestOrderCleanupGuardsAndEdgeCases(t *testing.T) {
	env := newTestEnv(t)
	ctx := pgctx.NewContext(t.Context(), env.db)
	settings := [][]pricing.PageSettings{{{Paper: "a4", Color: "bw", Sides: 1, Copies: 1}}}
	now := time.Now().UTC()
	policy := apiorder.CleanupPolicy{
		DoneFiles:      7 * 24 * time.Hour,
		AbandonedFiles: 48 * time.Hour,
		Slips:          90 * 24 * time.Hour,
	}

	fileKey := func(orderID string) string {
		t.Helper()
		var key string
		require.NoError(t, env.db.QueryRowContext(ctx, `select storage_key from order_files where order_id = $1 and id = 'f1'`, orderID).Scan(&key))
		return key
	}
	slipKey := func(orderID string) string {
		t.Helper()
		var key string
		require.NoError(t, env.db.QueryRowContext(ctx, `select storage_key from order_slips where order_id = $1 order by id desc limit 1`, orderID).Scan(&key))
		return key
	}
	orderIDByToken := func(token string) string {
		t.Helper()
		var id string
		require.NoError(t, env.db.QueryRowContext(ctx, `select id from orders where token = $1`, token).Scan(&id))
		return id
	}
	assertExists := func(key string, exists bool) {
		t.Helper()
		f, err := env.files.Open(key)
		if exists {
			require.NoError(t, err, "expected %s to exist", key)
			_ = f.Close()
			return
		}
		assert.ErrorIs(t, err, os.ErrNotExist, "expected %s to be deleted", key)
	}
	getStatus := func(path string) int {
		t.Helper()
		req, err := http.NewRequest(http.MethodGet, env.server.URL+path, nil)
		require.NoError(t, err)
		req.Header.Set("Authorization", "Bearer "+env.token)
		resp, err := env.client.Do(req)
		require.NoError(t, err)
		_ = resp.Body.Close()
		return resp.StatusCode
	}

	// Abandoned order purged blocks slip upload and discount request and exposes purgedAt
	abandonedTok := env.createOrder(t, "หมดอายุ", "0812345611", settings, samplePDF, "exp.pdf")
	abandonedID := orderIDByToken(abandonedTok)
	_, err := env.db.ExecContext(ctx, `update orders set created_at = $1 where id = $2`, now.Add(-49*time.Hour), abandonedID)
	require.NoError(t, err)

	// ออเดอร์ที่เลือกวิธีรับแล้วแต่ไม่จ่าย หายจากคิวเมื่อครบ 2 วัน
	_, chosen := env.postJSON(t, "/order.chooseReceive", map[string]any{"token": abandonedTok, "receive": map[string]any{"method": "pickup"}}, "")
	require.True(t, chosen.OK)
	_, listRes := env.postJSON(t, "/order.list", map[string]any{}, env.token)
	var unpaid apiorder.ListResult
	require.NoError(t, json.Unmarshal(listRes.Result, &unpaid))
	assert.Empty(t, unpaid.Items)

	// Answered discount order keeps files until 48h after discount decision
	discTok := env.createOrder(t, "ต่อราคา", "0812345612", settings, samplePDF, "disc-agreed.pdf")
	discID := orderIDByToken(discTok)
	_, res := env.postJSON(t, "/order.requestDiscount", map[string]any{"token": discTok, "requested": true}, "")
	require.True(t, res.OK)
	_, err = env.db.ExecContext(ctx, `update orders set created_at = $1 where id = $2`, now.Add(-49*time.Hour), discID)
	require.NoError(t, err)
	_, code := env.adminOrder(t, "/order.setDiscount", map[string]any{"id": discID, "total": 4})
	require.Empty(t, code)

	// Slip waiting in slip_review must not be purged
	reviewTok := env.createOrder(t, "รอตรวจ", "0812345613", settings, samplePDF, "review.pdf")
	_, res = env.submitSlip(t, reviewTok, samplePNG)
	require.True(t, res.OK)
	reviewID := orderIDByToken(reviewTok)
	_, err = env.db.ExecContext(ctx, `update order_slips set uploaded_at = $1 where order_id = $2`, now.Add(-91*24*time.Hour), reviewID)
	require.NoError(t, err)

	// Done order undone back to ready must not be purged
	undoneTok := env.createOrder(t, "ย้อนกลับ", "0812345614", settings, samplePDF, "undo.pdf")
	_, res = env.submitSlip(t, undoneTok, samplePNG)
	require.True(t, res.OK)
	undoneID := orderIDByToken(undoneTok)
	_, code = env.adminOrder(t, "/order.reviewSlip", map[string]any{"id": undoneID, "approved": true})
	require.Empty(t, code)
	_, res = env.postJSON(t, "/order.chooseReceive", map[string]any{"token": undoneTok, "receive": map[string]any{"method": "pickup"}}, "")
	require.True(t, res.OK)
	_, code = env.adminOrder(t, "/order.advance", map[string]any{"id": undoneID, "from": apiorder.StatusPrinting})
	require.Empty(t, code)
	doneOrder, code := env.adminOrder(t, "/order.advance", map[string]any{"id": undoneID, "from": apiorder.StatusReady})
	require.Empty(t, code)
	completedAt := doneOrder.Events[len(doneOrder.Events)-1].At
	oldDoneAt := now.Add(-8 * 24 * time.Hour).Truncate(time.Microsecond)
	_, err = env.db.ExecContext(ctx, `update order_events set at = $1 where order_id = $2 and type = 'completed'`, oldDoneAt, undoneID)
	require.NoError(t, err)
	require.NotEmpty(t, completedAt)
	_, code = env.adminOrder(t, "/order.undo", map[string]any{"id": undoneID, "eventAt": oldDoneAt.Format(time.RFC3339Nano)})
	require.Empty(t, code)

	got, err := apiorder.Cleanup(ctx, env.files, policy, now)
	require.NoError(t, err)
	assert.Equal(t, apiorder.CleanupResult{DoneFiles: 0, AbandonedFiles: 1, Slips: 0}, got)

	assertExists(fileKey(abandonedID), false)
	assertExists(fileKey(discID), true)
	assertExists(slipKey(reviewID), true)
	assert.Equal(t, http.StatusOK, getStatus("/order.slip?orderId="+reviewID))
	assertExists(fileKey(undoneID), true)

	_, chosen = env.postJSON(t, "/order.chooseReceive", map[string]any{"token": abandonedTok, "receive": map[string]any{"method": "pickup"}}, "")
	require.False(t, chosen.OK)
	assert.Equal(t, "CONFLICT", chosen.Error.Code)
	_, res = env.submitSlip(t, abandonedTok, samplePNG)
	assert.False(t, res.OK)
	if res.Error != nil {
		assert.Equal(t, "CONFLICT", res.Error.Code)
	}
	var stillAbandoned string
	require.NoError(t, env.db.QueryRowContext(ctx, `select status from orders where id = $1`, abandonedID).Scan(&stillAbandoned))
	assert.Equal(t, apiorder.StatusAwaitingPayment, stillAbandoned)
	var slipCount int
	require.NoError(t, env.db.QueryRowContext(ctx, `select count(*) from order_slips where order_id = $1`, abandonedID).Scan(&slipCount))
	assert.Equal(t, 0, slipCount)

	_, res = env.postJSON(t, "/order.requestDiscount", map[string]any{"token": abandonedTok, "requested": true}, "")
	assert.False(t, res.OK)
	if res.Error != nil {
		assert.Equal(t, "CONFLICT", res.Error.Code)
	}

	_, res = env.postJSON(t, "/order.getByToken", map[string]any{"token": abandonedTok}, "")
	require.True(t, res.OK)
	var fetched apiorder.Order
	require.NoError(t, json.Unmarshal(res.Result, &fetched))
	require.Len(t, fetched.Files, 1)
	assert.NotNil(t, fetched.Files[0].PurgedAt)

	// Once discount decision ages past 48h, files purge and setDiscount/list exclude it
	_, err = env.db.ExecContext(ctx, `update order_events set at = $1 where order_id = $2 and type = 'discount_agreed'`, now.Add(-49*time.Hour), discID)
	require.NoError(t, err)
	got, err = apiorder.Cleanup(ctx, env.files, policy, now)
	require.NoError(t, err)
	assert.Equal(t, apiorder.CleanupResult{AbandonedFiles: 1}, got)
	assertExists(fileKey(discID), false)

	_, code = env.adminOrder(t, "/order.setDiscount", map[string]any{"id": discID, "total": 3})
	assert.Equal(t, "CONFLICT", code)

	_, err = env.db.ExecContext(ctx, `update orders set created_at = $1 where id = $2`, now.Add(-1*time.Hour), discID)
	require.NoError(t, err)
	_, res = env.postJSON(t, "/order.list", map[string]any{}, env.token)
	require.True(t, res.OK)
	var list apiorder.ListResult
	require.NoError(t, json.Unmarshal(res.Result, &list))
	for _, o := range list.Items {
		assert.NotEqual(t, discID, o.ID)
	}
}

func TestOrderUndoRejectsPurgedArtifacts(t *testing.T) {
	env := newTestEnv(t)
	ctx := pgctx.NewContext(t.Context(), env.db)
	settings := [][]pricing.PageSettings{{{Paper: "a4", Color: "bw", Sides: 1, Copies: 1}}}
	now := time.Now().UTC()
	policy := apiorder.CleanupPolicy{
		DoneFiles:      7 * 24 * time.Hour,
		AbandonedFiles: 48 * time.Hour,
		Slips:          90 * 24 * time.Hour,
	}

	// 1. Purged discount_agreed order must reject undo and stay out of order.list
	discTok := env.createOrder(t, "ติดล็อก", "0812345691", settings, samplePDF, "lock.pdf")
	var discID string
	require.NoError(t, env.db.QueryRowContext(ctx, `select id from orders where token = $1`, discTok).Scan(&discID))
	_, res := env.postJSON(t, "/order.requestDiscount", map[string]any{"token": discTok, "requested": true}, "")
	require.True(t, res.OK)
	_, code := env.adminOrder(t, "/order.setDiscount", map[string]any{"id": discID, "total": 4})
	require.Empty(t, code)
	oldAgreed := now.Add(-49 * time.Hour).Truncate(time.Microsecond)
	_, err := env.db.ExecContext(ctx, `update orders set created_at = $1 where id = $2`, now.Add(-72*time.Hour), discID)
	require.NoError(t, err)
	_, err = env.db.ExecContext(ctx, `update order_events set at = $1 where order_id = $2 and type = 'discount_agreed'`, oldAgreed, discID)
	require.NoError(t, err)
	got, err := apiorder.Cleanup(ctx, env.files, policy, now)
	require.NoError(t, err)
	require.Equal(t, 1, got.AbandonedFiles)

	_, code = env.adminOrder(t, "/order.undo", map[string]any{"id": discID, "eventAt": oldAgreed.Format(time.RFC3339Nano)})
	assert.Equal(t, "CONFLICT", code)
	_, res = env.postJSON(t, "/order.list", map[string]any{}, env.token)
	require.True(t, res.OK)
	var list apiorder.ListResult
	require.NoError(t, json.Unmarshal(res.Result, &list))
	for _, o := range list.Items {
		assert.NotEqual(t, discID, o.ID)
	}

	// 2. Purged done order must reject undo on completed
	doneTok := env.createOrder(t, "เสร็จแล้วลบ", "0812345692", settings, samplePDF, "done.pdf")
	_, res = env.submitSlip(t, doneTok, samplePNG)
	require.True(t, res.OK)
	var doneOrd apiorder.Order
	require.NoError(t, json.Unmarshal(res.Result, &doneOrd))
	_, code = env.adminOrder(t, "/order.reviewSlip", map[string]any{"id": doneOrd.ID, "approved": true})
	require.Empty(t, code)
	_, res = env.postJSON(t, "/order.chooseReceive", map[string]any{"token": doneTok, "receive": map[string]any{"method": "pickup"}}, "")
	require.True(t, res.OK)
	_, code = env.adminOrder(t, "/order.advance", map[string]any{"id": doneOrd.ID, "from": apiorder.StatusPrinting})
	require.Empty(t, code)
	_, code = env.adminOrder(t, "/order.advance", map[string]any{"id": doneOrd.ID, "from": apiorder.StatusReady})
	require.Empty(t, code)
	oldDone := now.Add(-8 * 24 * time.Hour).Truncate(time.Microsecond)
	_, err = env.db.ExecContext(ctx, `update order_events set at = $1 where order_id = $2 and type = 'completed'`, oldDone, doneOrd.ID)
	require.NoError(t, err)
	got, err = apiorder.Cleanup(ctx, env.files, policy, now)
	require.NoError(t, err)
	require.Equal(t, 1, got.DoneFiles)

	_, code = env.adminOrder(t, "/order.undo", map[string]any{"id": doneOrd.ID, "eventAt": oldDone.Format(time.RFC3339Nano)})
	assert.Equal(t, "CONFLICT", code)
	afterDone, code := env.adminOrder(t, "/order.get", map[string]any{"id": doneOrd.ID})
	require.Empty(t, code)
	assert.Equal(t, apiorder.StatusDone, afterDone.Status)

	// 3. Purged slip must reject undo on both slip_approved and slip_rejected
	for _, tc := range []struct {
		name     string
		phone    string
		approved bool
		wantSt   string
		evType   string
	}{
		{"approved", "0812345693", true, apiorder.StatusPrinting, "slip_approved"},
		{"rejected", "0812345694", false, apiorder.StatusSlipRejected, "slip_rejected"},
	} {
		t.Run("purged_slip_"+tc.name, func(t *testing.T) {
			tok := env.createOrder(t, "สลิปลบ", tc.phone, settings, samplePDF, "slip.pdf")
			_, res := env.submitSlip(t, tok, samplePNG)
			require.True(t, res.OK)
			var ord apiorder.Order
			require.NoError(t, json.Unmarshal(res.Result, &ord))
			payload := map[string]any{"id": ord.ID, "approved": tc.approved}
			if !tc.approved {
				payload["reason"] = "blurry"
			}
			_, code := env.adminOrder(t, "/order.reviewSlip", payload)
			require.Empty(t, code)
			oldSlip := now.Add(-91 * 24 * time.Hour).Truncate(time.Microsecond)
			_, err := env.db.ExecContext(ctx, `update order_slips set uploaded_at = $1 where order_id = $2`, oldSlip, ord.ID)
			require.NoError(t, err)
			_, err = env.db.ExecContext(ctx, `update order_events set at = $1 where order_id = $2 and type = $3`, oldSlip, ord.ID, tc.evType)
			require.NoError(t, err)
			got, err := apiorder.Cleanup(ctx, env.files, policy, now)
			require.NoError(t, err)
			require.Equal(t, 1, got.Slips)

			_, code = env.adminOrder(t, "/order.undo", map[string]any{"id": ord.ID, "eventAt": oldSlip.Format(time.RFC3339Nano)})
			assert.Equal(t, "CONFLICT", code)
			after, code := env.adminOrder(t, "/order.get", map[string]any{"id": ord.ID})
			require.Empty(t, code)
			assert.Equal(t, tc.wantSt, after.Status)
		})
	}
}
