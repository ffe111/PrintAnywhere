# PrintAnywhere Backend API Handoff

Base URL: configured via `HTTP_ADDR` (default `http://localhost:8080`).

## Response Envelope

All JSON endpoints and upload errors return:

- Success (`HTTP 200`):
  ```json
  { "ok": true, "result": {} }
  ```
- Validation error (`HTTP 400`):
  ```json
  {
    "ok": false,
    "error": {
      "code": "VALIDATION",
      "message": "validation error",
      "items": ["username is required"]
    }
  }
  ```
- Typed application/auth/state error (`HTTP 200`):
  ```json
  {
    "ok": false,
    "error": {
      "code": "CONFLICT",
      "message": "สถานะของข้อมูลเปลี่ยนไปแล้ว กรุณาลองใหม่"
    }
  }
  ```
- Unknown error (`HTTP 200`): `code: "INTERNAL_SERVER_ERROR"`.

Common error codes: `VALIDATION`, `UNAUTHORIZED`, `INVALID_CREDENTIALS`, `TOO_MANY_REQUESTS`, `NOT_FOUND`, `CONFLICT`, `INVALID_REQUEST`, `FILE_TOO_LARGE`, `UNAVAILABLE`, `INTERNAL_SERVER_ERROR`.

Do not treat `HTTP 200` alone as success; always check `body.ok`.

## Authentication

Protected routes require header:

```text
Authorization: Bearer <accessToken>
```

Session tokens are opaque random values stored as SHA-256 hashes in PostgreSQL (`admin_sessions`) with TTL controlled by `SESSION_TTL`.

`POST /auth.login` enforces failed-login rate limiting per username and per client IP (default: 5 failures within 1 minute locks out for 1 minute and returns `TOO_MANY_REQUESTS`, mapped to HTTP `429` by the Remix BFF). Client IP is read from the rightmost valid `X-Forwarded-For` entry or `X-Real-Ip` only when `TRUST_PROXY=true`; otherwise `RemoteAddr` is used. Unknown usernames run a dummy Argon2id comparison (bounded to 4 concurrent hashes) before responding with `INVALID_CREDENTIALS`. In `docker-compose.yml`, database credentials are passed via `PGUSER`/`PGPASSWORD`/`PGDATABASE` so special characters in passwords do not break URL parsing.

## Public Endpoints

| Method | Path | Content-Type | Request | Result |
|---|---|---|---|---|
| GET | `/healthz` | - | - | `{ "status": "ok" }` |
| POST | `/auth.login` | `application/json` | `{ "username": string, "password": string }` | `{ "accessToken": string, "expiresAt": string, "admin": { "adminId": uuid, "username": string } }` |
| POST | `/price.get` | - | empty body | `PriceTable` |
| POST | `/order.create` | `multipart/form-data` | `name`, `phone`, `settings` (JSON `PageSettings[][]`), `askDiscount`? (`true`), `files` (1..50 PDF/JPEG/PNG files) | `{ "token": string }` |
| POST | `/order.getByToken` | `application/json` | `{ "token": string }` | `Order` |
| POST | `/order.requestDiscount` | `application/json` | `{ "token": string, "requested": bool }` | `Order` |
| POST | `/order.submitSlip` | `multipart/form-data` | `token`, `total`?, `slip` (1 JPEG/PNG file, max 10 MB; PDF rejected) | `Order` |
| POST | `/order.issueReceipt` | `application/json` | `{ "token": string, "name": string, "address": string, "withDelivery"?: bool }` | `Order` |
| POST | `/order.chooseReceive` | `application/json` | `{ "token": string, "receive": Receive }` | `Order` |

Notes:
- `order.create` computes `jobs` and `quote` server-side from `settings` and the active DB `prices` table; any client-supplied price is ignored.
- PDF/JPEG/PNG file types are sniffed from magic bytes (`%PDF-`, `FF D8 FF`, `89 50 4E 47`). PDF page count verification remains the caller's responsibility when calling directly (e.g. Remix `pdfjs-dist` in front of Go).
- Phone numbers accept `0XX-XXX-XXXX`, `0X-XXX-XXXX`, spaces, hyphens, or `+66` prefix and normalize to hyphenated Thai format.
- A stapled file can have at most 100 plain sheets per copy (`VALIDATION`).
- `order.create` takes an optional `staple` field, a JSON `boolean[]` with one flag per file in upload order, returned as `PrintFile.staple`. `PageSettings.borderless` only applies to `photo-a4`; its jobs always carry `borderless`, except on orders placed before the choice existed.
- ID photos use `paper` `id-1`, `id-1-5` or `id-2`. `copies` is then the number of pictures, 6 or full dozens, priced per picture by `<paper>-6`, `<paper>-12` and `<paper>-next`.
- `PageSettings.laminate` (A4, A5 and `photo-a4`) charges `laminate-a4` or `laminate-a5` for every sheet.
- `PageSettings.photocopies` (0..999) adds sets copied from the printed one, charged at the `copy-<paper>-*` rates. They do not count towards the A4 print promotion.
- `order.create` rejects >50 files, >50 MB per file, or >300 MB total with `FILE_TOO_LARGE`.
- `order.chooseReceive` succeeds only when order status is `awaiting_payment`, `slip_review`, `slip_rejected`, `printing`, or `ready`. Full recipient fields (`name`, `phone`, `address`) are required only when `method` is `"lineman"` or `"grab"` and `booking` is `"shop"`.
- `Receive.payVia` (`rider` by default, or `shop`) applies when `booking` is `shop`. With `shop` the customer cannot pay until `order.setDelivery` sets `quote.delivery`, which is part of `quote.total`. A new rider or address clears the fee, and nothing about delivery can change once it is paid for.
- `order.issueReceipt` works from `printing` on, once per order. Numbers run per Buddhist year (`2569-0001`) and are never reused. The receipt keeps the shop settings of that moment.
- `order.submitSlip` succeeds only when status is `awaiting_payment` or `slip_rejected`, `receive` has been chosen, and no order files have been purged (otherwise `CONFLICT`). If `total` is sent and differs from the current `quote.total`, it returns `CONFLICT` so nobody pays a stale price. An unanswered discount request ends here.
- `order.requestDiscount` works only while `awaiting_payment`, until the shop has answered, and while order files have not been purged (otherwise `CONFLICT`). `requested: false` withdraws the request.

## Admin Endpoints (Bearer Required)

| Method | Path | Content-Type | Request | Result |
|---|---|---|---|---|
| POST | `/auth.me` | - | empty body | `{ "adminId": uuid, "username": string }` |
| POST | `/auth.logout` | - | empty body | omitted (`{ "ok": true }`) |
| POST | `/order.list` | `application/json` | `{ "statuses"?: string[], "search"?: string, "paginate"?: { "page": int, "perPage": int }, "sort"?: { "field": "listAt"\|"createdAt"\|"id", "direction": "asc"\|"desc" } }` | `{ "items": Order[], "page": int, "perPage": int, "next": bool }` |
| POST | `/order.get` | `application/json` | `{ "id": string }` | `Order` |
| POST | `/order.setDiscount` | `application/json` | `{ "id": string, "total": number \| null }` | `Order` |
| POST | `/order.setDelivery` | `application/json` | `{ "id": string, "fee": number }` | `Order` |
| POST | `/order.cancelReceipt` | `application/json` | `{ "id": string }` | `Order` |
| POST | `/receipt.getSettings` | `application/json` | `{}` | `ReceiptSettings` |
| POST | `/receipt.saveSettings` | `application/json` | `ReceiptSettings` | `ReceiptSettings` |
| POST | `/order.reviewSlip` | `application/json` | `{ "id": string, "approved": bool, "reason"?: string }` | `Order` |
| POST | `/order.advance` | `application/json` | `{ "id": string, "from": OrderStatus }` | `Order` |
| POST | `/order.undo` | `application/json` | `{ "id": string, "eventAt": string }` | `Order` |
| POST | `/order.setPrinted` | `application/json` | `{ "id": string, "job": "<fileId>:<jobIndex>[:copy\|:laminate]", "printed": bool }` | `Order` |
| GET | `/order.file?orderId=<id>&fileId=<fid>[&download=1]` | - | query params | raw file bytes (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`) |
| GET | `/order.slip?orderId=<id>` | - | query param | latest slip image bytes |
| POST | `/price.save` | `application/json` | `PriceTable` | `PriceTable` |

Notes:
- `order.list` excludes `awaiting_payment` orders unless the customer has chosen `receive` or asked for a discount (all but unanswered requests drop off two days after ordering or once their files are purged), defaults to `page=1`, `perPage=50` (max `1000`), and sorts by `listAt desc, id desc` (`coalesce(slip_submitted_at, created_at)`). It uses count-free `limit + 1` pagination and always returns `items: []` when empty.
- `order.setDiscount` stores the agreed `total` (`null` keeps the regular price) and can be repeated until a slip arrives or files are purged (`CONFLICT`). It always starts from the regular price, `quote.total + quote.discount`.
- `order.reviewSlip` requires non-empty `reason` when `approved: false`. Transition is atomic (`WHERE id = $1 AND status = 'slip_review'`).
- `order.advance` locks the order row (`FOR UPDATE`), verifies `status == from`, and advances:
  - `printing` -> `ready`
  - `ready` -> `delivering` (if shop-booked rider) or `done` (if pickup or customer-booked rider); returns `CONFLICT` while `receive` is `null`
  - `delivering` -> `done`
- `order.undo` reverts the shop's latest step (`discount_agreed`, `discount_declined`, `slip_approved`, `slip_rejected`, `printed`, `rider_called`, `completed`) and appends an `undone` event. It returns `CONFLICT` if `eventAt` is not the latest event, if any order file has been purged, or when reverting to `slip_review` after all slips have been purged.
- `order.setPrinted` only works while the order is `printing`. `Order.printed` lists the finished step keys. A job with `photocopies` adds the step `<fileId>:<jobIndex>:copy`, and one with `laminate` adds `<fileId>:<jobIndex>:laminate`.
- `order.file` and `order.slip` return HTTP `404` when the record, file, or purged artifact is missing, and the standard JSON envelope with `UNAUTHORIZED` when unauthenticated. `PrintFile.purgedAt` is omitted while the file is still stored and set to an RFC 3339 timestamp after cleanup purges it.
- Background file cleanup runs on startup and every `CLEANUP_INTERVAL` (default `1h`; `0` disables) in batches of 500. It purges files from disk (pruning empty parent directories) and marks `purged_at` (keeping order metadata) using `FILE_RETENTION_DONE` (default `168h`), `FILE_RETENTION_ABANDONED` (default `48h`, skips `discount = 'requested'`, anchored on the latest `discount_agreed`/`discount_declined`/`discount_cancelled` event or `created_at`), and `SLIP_RETENTION` (default `2160h`, skips orders in `slip_review`). Setting any retention duration to `0` disables that category.
- `price.save` validates all 30 `RateKeys` are finite and `> 0`, `nightMinimum > 0`, and `a4Bulk.bw`/`a4Bulk.color` tiers have strictly increasing `from > 1` with `price > 0`. Existing orders keep their saved `quote` snapshot.

## Shared Contracts

`Order`, `PrintFile`, `OrderEvent`, `Receive`, `PriceTable`, `PrintJob`, `PageSettings`, and `Quote` use the exact camelCase JSON field names defined in `app/shared/order.ts`, `app/shared/pricing.ts`, and `app/shared/sheets.ts`.

## Wiring into Remix (`app/data/backend.ts`)

The Remix frontend is wired to this backend via:
1. `app/data/backend.ts`: BFF HTTP client calling the routes above (checking `body.ok`, mapping error codes to HTTP statuses, forwarding admin bearer tokens, streaming files/slips).
2. `app/data/admin-session.ts`: `HttpOnly` cookie session helper (`pa_admin_session`) with charset validation and scheme/`COOKIE_SECURE`-based `Secure` flag.
3. `app/actions/admin/controller.tsx` and `app/actions/api/admin/controller.ts`: SSR and API auth gating against `/auth.login`, `/auth.me`, and `/auth.logout`.
4. `app/data/payment.ts`: PromptPay QR with the order total, built from `PAYMENT_QR`. Without it the page shows a sample QR that cannot be paid.
