package api

import (
	"context"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"github.com/acoshift/arpc/v2"
	"github.com/acoshift/pgsql/pgctx"
	"github.com/moonrhythm/httpmux"

	apiauth "github.com/ffe111/PrintAnywhere/backend/api/auth"
	apiorder "github.com/ffe111/PrintAnywhere/backend/api/order"
	apiprice "github.com/ffe111/PrintAnywhere/backend/api/price"
	pkgauth "github.com/ffe111/PrintAnywhere/backend/pkg/auth"
	"github.com/ffe111/PrintAnywhere/backend/pkg/codes"
	"github.com/ffe111/PrintAnywhere/backend/pkg/storage"
)

type Dependencies struct {
	Files      *storage.Store
	SessionTTL time.Duration
	TrustProxy bool
	Now        func() time.Time
}

func Mount(mux *httpmux.Mux, am *arpc.Manager, deps Dependencies) {
	authSvc := apiauth.NewService(deps.SessionTTL)
	authSvc.Now = deps.Now
	orderSvc := &apiorder.Service{
		Files:      deps.Files,
		WriteOK:    writeOK,
		WriteError: writeError,
	}

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		var ok int
		if err := pgctx.QueryRow(ctx, "select 1").Scan(&ok); err != nil {
			writeError(w, r, codes.New("UNAVAILABLE", "database unavailable"))
			return
		}
		writeOK(w, r, map[string]string{"status": "ok"})
	})

	mux.Handle("POST /auth.login", withClientIP(deps.TrustProxy)(am.Handler(authSvc.Login)))
	mux.Handle("POST /price.get", am.Handler(apiprice.Get))
	mux.HandleFunc("POST /order.create", orderSvc.Create)
	mux.Handle("POST /order.getByToken", am.Handler(apiorder.GetByToken))
	mux.Handle("POST /order.requestDiscount", am.Handler(apiorder.RequestDiscount))
	mux.HandleFunc("POST /order.submitSlip", orderSvc.SubmitSlip)
	mux.Handle("POST /order.chooseReceive", am.Handler(apiorder.ChooseReceive))
	mux.Handle("POST /order.issueReceipt", am.Handler(apiorder.IssueReceipt))

	admin := mux.Group("/", requireAdmin)
	admin.Handle("POST /auth.logout", am.Handler(apiauth.Logout))
	admin.Handle("POST /auth.me", am.Handler(apiauth.Me))
	admin.Handle("POST /order.list", am.Handler(apiorder.List))
	admin.Handle("POST /order.get", am.Handler(apiorder.Get))
	admin.Handle("POST /order.setDiscount", am.Handler(apiorder.SetDiscount))
	admin.Handle("POST /order.setDelivery", am.Handler(apiorder.SetDelivery))
	admin.Handle("POST /order.cancelReceipt", am.Handler(apiorder.CancelReceipt))
	admin.Handle("POST /receipt.getSettings", am.Handler(apiorder.GetReceiptSettings))
	admin.Handle("POST /receipt.saveSettings", am.Handler(apiorder.SaveReceiptSettings))
	admin.Handle("POST /order.reviewSlip", am.Handler(apiorder.ReviewSlip))
	admin.Handle("POST /order.advance", am.Handler(apiorder.Advance))
	admin.Handle("POST /order.undo", am.Handler(apiorder.Undo))
	admin.Handle("POST /order.setPrinted", am.Handler(apiorder.SetPrinted))
	admin.HandleFunc("GET /order.file", orderSvc.ReadFile)
	admin.HandleFunc("GET /order.slip", orderSvc.ReadSlip)
	admin.Handle("POST /price.save", am.Handler(apiprice.Save))
}

func withClientIP(trustProxy bool) httpmux.Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ip := ""
			if trustProxy {
				ip = parseRightmostXFF(r.Header.Values("X-Forwarded-For"))
				if ip == "" {
					ip = parseIP(r.Header.Get("X-Real-Ip"))
				}
			}
			if ip == "" {
				host, _, err := net.SplitHostPort(r.RemoteAddr)
				if err != nil {
					host = r.RemoteAddr
				}
				ip = parseIP(host)
			}
			if ip != "" {
				r = r.WithContext(pkgauth.WithClientIP(r.Context(), ip))
			}
			next.ServeHTTP(w, r)
		})
	}
}

func parseRightmostXFF(values []string) string {
	for i := len(values) - 1; i >= 0; i-- {
		parts := strings.Split(values[i], ",")
		for j := len(parts) - 1; j >= 0; j-- {
			if ip := parseIP(parts[j]); ip != "" {
				return ip
			}
		}
	}
	return ""
}

func parseIP(raw string) string {
	addr, err := netip.ParseAddr(strings.TrimSpace(raw))
	if err != nil {
		return ""
	}
	return addr.Unmap().String()
}

func requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rawToken, ok := pkgauth.ParseBearer(r.Header.Get("Authorization"))
		if !ok {
			writeError(w, r, codes.ErrUnauthorized)
			return
		}
		id, tokenHash, err := apiauth.LookupSession(r.Context(), rawToken)
		if err != nil {
			writeError(w, r, err)
			return
		}
		ctx := pkgauth.WithIdentity(r.Context(), id)
		ctx = pkgauth.WithTokenHash(ctx, tokenHash)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func CORSMiddleware(origin string) httpmux.Middleware {
	origin = strings.TrimSpace(origin)
	return func(next http.Handler) http.Handler {
		if origin == "" {
			return next
		}
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
