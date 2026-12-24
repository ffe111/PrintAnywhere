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

Common error codes: `VALIDATION`, `UNAUTHORIZED`, `INVALID_CREDENTIALS`, `NOT_FOUND`, `CONFLICT`, `INVALID_REQUEST`, `FILE_TOO_LARGE`, `UNAVAILABLE`, `INTERNAL_SERVER_ERROR`.

Do not treat `HTTP 200` alone as success; always check `body.ok`.

## Authentication

Protected routes require header:

```text
Authorization: Bearer <accessToken>
```

Session tokens are opaque random values stored as SHA-256 hashes in PostgreSQL (`admin_sessions`) with TTL controlled by `SESSION_TTL`.

## Public Endpoints

| Method | Path | Content-Type | Request | Result |
|---|---|---|---|---|
| GET | `/healthz` | - | - | `{ "status": "ok" }` |
| POST | `/auth.login` | `application/json` | `{ "username": string, "password": string }` | `{ "accessToken": string, "expiresAt": string, "admin": { "adminId": uuid, "username": string } }` |
| POST | `/price.get` | - | empty body | `PriceTable` |
| POST | `/order.create` | `multipart/form-data` | `name`, `phone`, `settings` (JSON `PageSettings[][]`), `files` (1..50 PDF/JPEG/PNG files) | `{ "token": string }` |
| POST | `/order.getByToken` | `application/json` | `{ "token": string }` | `Order` |
| POST | `/order.submitSlip` | `multipart/form-data` | `token`, `slip` (1 JPEG/PNG file, max 10 MB; PDF rejected) | `Order` |
| POST | `/order.chooseReceive` | `application/json` | `{ "token": string, "receive": Receive }` | `Order` |

Notes:
- `order.create` computes `jobs` and `quote` server-side from `settings` and the active DB `prices` table; any client-supplied price is ignored.
- PDF/JPEG/PNG file types are sniffed from magic bytes (`%PDF-`, `FF D8 FF`, `89 50 4E 47`). PDF page count verification remains the caller's responsibility when calling directly (e.g. Remix `pdfjs-dist` in front of Go).
- Phone numbers accept `0XX-XXX-XXXX`, `0X-XXX-XXXX`, spaces, hyphens, or `+66` prefix and normalize to hyphenated Thai format.
- `order.create` rejects >50 files, >50 MB per file, or >300 MB total with `FILE_TOO_LARGE`.
- `order.chooseReceive` succeeds only when order status is `slip_review`, `slip_rejected`, `printing`, or `ready`. Full recipient fields (`name`, `phone`, `address`) are required only when `method` is `"lineman"` or `"grab"` and `booking` is `"shop"`.
- `order.submitSlip` succeeds only when status is `awaiting_payment` or `slip_rejected`.

## Admin Endpoints (Bearer Required)

| Method | Path | Content-Type | Request | Result |
|---|---|---|---|---|
| POST | `/auth.me` | - | empty body | `{ "adminId": uuid, "username": string }` |
| POST | `/auth.logout` | - | empty body | omitted (`{ "ok": true }`) |
| POST | `/order.list` | `application/json` | `{ "statuses"?: string[], "search"?: string, "paginate"?: { "page": int, "perPage": int }, "sort"?: { "field": "listAt"\|"createdAt"\|"id", "direction": "asc"\|"desc" } }` | `{ "items": Order[], "page": int, "perPage": int, "next": bool }` |
| POST | `/order.get` | `application/json` | `{ "id": string }` | `Order` |
| POST | `/order.reviewSlip` | `application/json` | `{ "id": string, "approved": bool, "reason"?: string }` | `Order` |
| POST | `/order.advance` | `application/json` | `{ "id": string, "from": OrderStatus }` | `Order` |
| GET | `/order.file?orderId=<id>&fileId=<fid>[&download=1]` | - | query params | raw file bytes (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`) |
| GET | `/order.slip?orderId=<id>` | - | query param | latest slip image bytes |
| POST | `/price.save` | `application/json` | `PriceTable` | `PriceTable` |

Notes:
- `order.list` excludes `awaiting_payment` orders, defaults to `page=1`, `perPage=50` (max `1000`), and sorts by `listAt desc, id desc` (`coalesce(slip_submitted_at, created_at)`). It uses count-free `limit + 1` pagination and always returns `items: []` when empty.
- `order.reviewSlip` requires non-empty `reason` when `approved: false`. Transition is atomic (`WHERE id = $1 AND status = 'slip_review'`).
- `order.advance` locks the order row (`FOR UPDATE`), verifies `status == from`, and advances:
  - `printing` -> `ready`
  - `ready` -> `delivering` (if shop-booked rider) or `done` (if pickup or customer-booked rider); returns `CONFLICT` while `receive` is `null`
  - `delivering` -> `done`
- `order.file` and `order.slip` return HTTP `404` when the record or file is missing, and the standard JSON envelope with `UNAUTHORIZED` when unauthenticated.
- `price.save` validates all 10 `RateKeys` are finite and `> 0`, `nightMinimum > 0`, and `a4Bulk.bw`/`a4Bulk.color` tiers have strictly increasing `from > 1` with `price > 0`. Existing orders keep their saved `quote` snapshot.

## Shared Contracts

`Order`, `PrintFile`, `OrderEvent`, `Receive`, `PriceTable`, `PrintJob`, `PageSettings`, and `Quote` use the exact camelCase JSON field names defined in `app/shared/order.ts`, `app/shared/pricing.ts`, and `app/shared/sheets.ts`.

## Wiring into Remix (`app/data/store.ts`)

To connect the existing Remix UI to this backend:
1. Implement `ShopStore` in `app/data/go-store.ts` calling the routes above (checking `body.ok`, forwarding admin bearer tokens from an `HttpOnly` cookie set on `/admin/login`).
2. Swap `export const store` in `app/data/store.ts` to the new implementation.
3. Update `app/actions/admin/login-page.tsx` and `app/actions/admin/controller.tsx` to authenticate via `/auth.login` and gate `/admin` + `/api/admin`.
4. Replace `app/actions/orders/public/sample-qr.tsx` with a real PromptPay QR generator and remove mock routes/files once cut over.
