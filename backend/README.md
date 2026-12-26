# PrintAnywhere Go Backend

Single-module Go backend for PrintAnywhere (`github.com/ffe111/PrintAnywhere/backend`), built with `parapet`, `httpmux`, `arpc/v2`, PostgreSQL (`database/sql` + `lib/pq` + `pgsql`), `validator`, and `shopspring/decimal`.

## Layout

- `cmd/api/main.go` — composition root (env config, PostgreSQL pool, migrations, optional bootstrap admin, HTTP server)
- `api/handler.go` — route mounting, bearer session middleware, CORS middleware
- `api/rest.go` — `arpc` envelope and error encoders
- `api/auth/auth.go` — admin login, logout, session lookup (`POST /auth.*`)
- `api/price/price.go` — price table read/update (`POST /price.*`)
- `api/order/order.go` — order creation, slip upload, receive method, admin review/advance/list/get/files (`POST /order.*`, `GET /order.file`, `GET /order.slip`)
- `pkg/pricing/` — server-side sheet grouping and exact decimal quote engine matching `app/shared/{pricing,sheets}.ts`
- `pkg/storage/` — local disk storage with path traversal checks and magic-byte sniffing (PDF/JPEG/PNG)
- `pkg/auth/` — opaque token generation, SHA-256 hashing, context identity helpers
- `pkg/codes/` — typed `UPPER_SNAKE_CASE` errors
- `pkg/config/` — typed environment config loader and startup validation
- `pkg/tu/` — isolated PostgreSQL test harness (`auto` / `embedded` / `external`)
- `schema/` — embedded SQL migrations (`01.sql`..`99.sql`) with PostgreSQL advisory lock and SHA-256 checksum ledger

## Configuration

Copy `.env.example` to `.env` and fill in values:

- `HTTP_ADDR` (default `:8080`)
- `DB_URL` (required) — PostgreSQL DSN
- `DB_MAX_OPEN` (default `10`)
- `DB_MAX_IDLE` (default `5`)
- `DB_CONN_MAX_LIFETIME` (default `5m`)
- `DB_CONN_MAX_IDLE_TIME` (default `2m`)
- `STORAGE_DIR` (default `./uploads`)
- `SESSION_TTL` (default `24h`)
- `FILE_RETENTION_DONE` (default `168h`; `0` disables)
- `FILE_RETENTION_ABANDONED` (default `48h`; `0` disables)
- `SLIP_RETENTION` (default `2160h`; `0` disables)
- `CLEANUP_INTERVAL` (default `1h`; `0` disables)
- `CORS_ORIGIN` (optional, e.g. `http://localhost:3000`)
- `TRUST_PROXY` (default `false`)
- `ADMIN_USERNAME` and `ADMIN_PASSWORD` (optional pair; inserted only when username does not already exist)

## Commands

```sh
cd backend
go run ./cmd/api
go build ./cmd/api
go build ./...
go vet ./...
go test -p 4 -race ./...
```

### Database test modes

- `TEST_DB_MODE=auto` (default): uses `TEST_DB_URL` if set, otherwise downloads/starts `embedded-postgres` (`15.13.0`) on loopback with a random port and temporary directory.
- `TEST_DB_MODE=external`: requires `TEST_DB_URL` with exactly one `%s` placeholder (for an isolated test-only server, e.g. `postgres://user:pass@127.0.0.1:5432/%s?sslmode=disable`).
- `TEST_DB_MODE=embedded`: ignores `TEST_DB_URL` and always uses `embedded-postgres`.

See [docs/api-handoff.md](./docs/api-handoff.md) for the frontend integration contract.
