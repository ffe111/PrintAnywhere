# PrintAnywhere Go Backend Agent Guide

Rules and patterns for Go code under `backend/` (single Go module: `github.com/ffe111/PrintAnywhere/backend`).

## Stack

- HTTP: `github.com/moonrhythm/parapet` + `github.com/moonrhythm/httpmux` + `github.com/acoshift/arpc/v2`
- DB: PostgreSQL via `database/sql` + `github.com/lib/pq` + `github.com/acoshift/pgsql` (`pgctx`, `pgstmt`)
- Validation: `github.com/moonrhythm/validator`
- Config: `github.com/acoshift/configfile` (validated on startup in `pkg/config`)
- Money/pricing: `github.com/shopspring/decimal` (never float arithmetic for currency)
- Passwords: `github.com/moonrhythm/passwordtool` (`Argon2id`)
- Logging: `log/slog`
- Tests: `testing` + `httptest` + `github.com/stretchr/testify` + `pkg/tu` (real isolated PostgreSQL)

## Ownership & Layout

- `cmd/api/main.go`: composition root only (load config, open/configure DB pool, ping, migrate, optional bootstrap admin, mount routes, middleware order, graceful shutdown). No business SQL in `main.go`.
- `api/<domain>/<domain>.go`: application-owned operations (`auth`, `price`, `order`). Keep params, validation, results, and operations in the domain file; do not split into `types.go`/`dto.go`/`validate.go`/`helpers.go`.
- `pkg/<purpose>/`: shared code reused across domains (`codes`, `config`, `auth`, `pricing`, `storage`, `tu`). Do not create catch-all `pkg/utils` or `pkg/types`.
- `schema/`: embedded numbered SQL migrations (`01.sql`..`99.sql`) with advisory lock and SHA-256 ledger (`schema_migrations`).
- Do not introduce single-use helper functions, unnecessary interfaces, or repository/service layers without a real second caller or explicit approval.

## Domain Operation Layout

For every RPC operation in `api/<domain>/<domain>.go`, keep one contiguous block top to bottom:

1. `<Op>Params` struct with camelCase JSON tags
2. `func (p *<Op>Params) Valid() error`
3. `<Op>Result` / row types (when returning data)
4. `func <Op>(ctx context.Context, p *<Op>Params) (*<Op>Result, error)` (or `error`)

Execution order inside each operation: `p.Valid()` -> `pkgauth.Require(ctx)` (for admin operations) -> query/mutation -> return typed errors from `pkg/codes`.

## Validation

- Write `Valid()` using only `validator.New()`, `v.Must`, `v.Mustf`, and `v.Add`, always ending with `return v.Error()`.
- Do not early-return hand-written errors from `Valid()`.
- Guard integer multiplication overflow on pagination (`p.Paginate.Page-1 <= math.MaxInt/p.Paginate.PerPage`) and enforce bounded `perPage`.
- Keep `Valid()` pure (no DB access, no side effects).

## HTTP & Response Contract

- JSON RPC routes: `POST /<resource>.<action>` wired through `arpc.Manager` in `api/handler.go`.
- Multipart uploads and binary downloads use raw `httpmux` handlers with the same `writeOK`/`writeError` envelope.
- Envelope:
  - Success: HTTP `200` `{"ok":true,"result":...}` (`result` omitted when nil)
  - Validation error: HTTP `400` `{"ok":false,"error":{"code":"VALIDATION","message":"validation error","items":[...]}}`
  - Typed domain/auth error: HTTP `200` `{"ok":false,"error":{"code":"<UPPER_SNAKE_CASE>","message":"..."}}`
  - Unknown error: HTTP `200` `{"ok":false,"error":{"code":"INTERNAL_SERVER_ERROR","message":"..."}}` (never leak raw SQL/internal errors)
- Admin routes sit behind `requireAdmin` middleware verifying `Authorization: Bearer <token>` against SHA-256 hashed rows in `admin_sessions`.
- Binary endpoints set `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, verified `Content-Type`, and RFC 5987 `filename*=UTF-8''...` `Content-Disposition`.
- Put `api.CORSMiddleware` before `pgctx.Middleware` on `parapet` so `OPTIONS` preflight returns `204`.

## SQL & Migrations

- Use `pgctx` for simple fixed parameterized SQL (`pgctx.Query`, `pgctx.QueryRow`, `pgctx.Exec`).
- Use `pgstmt` for dynamic/conditional queries (filters, `ILIKE` search with `\`, `%`, `_` escaped, allowlisted sorting). Never build dynamic SQL with string concatenation or `fmt.Sprintf`.
- Wrap grouped OR predicates inside `c.And(func(a pgstmt.Cond) { a.Mode().Or(); ... })` so top-level conditions (like `status <> 'awaiting_payment'`) cannot leak.
- Bind all runtime values; allowlist sort columns/directions with a deterministic tie-breaker (`id`).
- Use count-free `limit + 1` pagination where exact totals are unnecessary; return `items: []`, never `null`.
- Atomic state transitions: update with `WHERE status = ...` or `SELECT ... FOR UPDATE` inside `pgctx.RunInTx`; use the callback `txctx` for every query inside the transaction.
- Handle JSONB nullable fields safely (`len(trimmed) > 0 && string(trimmed) != "null"`).
- Write uploaded files atomically to disk before DB commit and delete staged files on error or rollback; catch both `storage.ErrTooLarge` and `*http.MaxBytesError` as `FILE_TOO_LARGE`.
- Migrations: strictly `01.sql`..`99.sql` (no gaps, duplicates, or edits to committed/applied files). Default to one numbered migration per schema change commit.

## Testing & Verification

- Use real PostgreSQL via `pkg/tu` (never mock SQL alone). Every package using `pkg/tu` defines `TestMain` calling `os.Exit(tu.Run(m))`.
- Test mounted HTTP routes + middleware envelopes (`400 VALIDATION` vs `200 ok:false` typed vs `200 ok:true`), auth revocation, concurrent state transitions, pagination overflow, wildcard search escaping, and UTF-8 round-trips.
- Commands (run from `backend/`):
  ```sh
  gofmt -l .
  go build ./...
  go vet ./...
  go test -p 4 -race ./...
  ```
- Optional external test server: `TEST_DB_MODE=external TEST_DB_URL='postgres://user@127.0.0.1:5432/%s?sslmode=disable'`.
- Keep `backend/docs/api-handoff.md` in sync whenever a route, field, or error code changes.
