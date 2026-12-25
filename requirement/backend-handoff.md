# หน้าเว็บกับหลังบ้าน

หน้าเว็บเรียก `/api/*` ของ Remix แล้ว Remix เรียกหลังบ้าน Go ต่อผ่าน [`app/data/backend.ts`](../app/data/backend.ts) รายละเอียดฝั่ง Go อยู่ใน [`backend/docs/api-handoff.md`](../backend/docs/api-handoff.md)

## ไฟล์ที่สองฝั่งใช้ร่วมกัน

| ไฟล์ | เนื้อหา |
|---|---|
| [`app/shared/order.ts`](../app/shared/order.ts) | รูปแบบออเดอร์ และลำดับสถานะ |
| [`app/shared/pricing.ts`](../app/shared/pricing.ts) | ตารางราคาและสูตรคำนวณ |
| [`app/shared/sheets.ts`](../app/shared/sheets.ts) | แปลงการตั้งค่ารายหน้าเป็นแผ่นกระดาษและรายการพิมพ์ |

ถ้าต้องแก้ไฟล์เหล่านี้ ให้ตกลงกันก่อน เพราะกระทบทั้งสองฝั่ง และเบราว์เซอร์โหลดได้ ห้ามใส่ข้อมูลลับ

## API ฝั่งลูกค้า

| Method | Path | Body | ผลลัพธ์ |
|---|---|---|---|
| POST | `/api/orders` | multipart: `name`, `phone`, `files` (หลายไฟล์), `settings` (JSON `PageSettings[][]` ตามลำดับไฟล์), `askDiscount` (`true` ถ้าขอส่วนลด) | `{ token }` |
| GET | `/api/orders/:token` | | `Order` |
| PUT | `/api/orders/:token/discount` | `{ requested }` ขอส่วนลด หรือเลิกรอ | `Order` |
| POST | `/api/orders/:token/slip` | multipart: `slip`, `total` (ยอดที่ลูกค้าเห็น ไม่บังคับ) | `Order` |
| PUT | `/api/orders/:token/receive` | `Receive` | `Order` |

- `/orders/:token` คือหน้าจ่ายเงินและติดตามออเดอร์ ใครมีลิงก์ก็เปิดได้ รหัสจึงต้องสุ่มและเดาไม่ได้
- Remix ตรวจข้อมูลและนับหน้า PDF จากไฟล์จริง ส่วน Go คิดราคา จึง**ห้ามเปิดพอร์ตของ Go ออกข้างนอก**
- ออเดอร์ `awaiting_payment` ต้องไม่อยู่ในรายการของแอดมินจนกว่าจะแนบสลิปหรือขอส่วนลด ถ้าร้านตอบราคาแล้วแต่ไม่จ่ายภายใน 2 วัน จะหายจากรายการ
- `Order.discount` เป็น `null`, `requested`, `agreed` หรือ `declined` ส่วน `quote.discount` คือจำนวนที่ลด โดย `quote.total` หักแล้ว

### ต้องทำเพิ่มก่อนใช้งานจริง

- เปลี่ยน [`sample-qr.tsx`](../app/actions/orders/public/sample-qr.tsx) เป็น QR พร้อมเพย์จริงที่ระบุยอด
- จำกัดจำนวนครั้งที่สั่ง และลบออเดอร์ที่ไม่จ่ายเงินกับไฟล์เก่า เพราะใครก็อัพโหลดได้โดยไม่ต้องล็อกอิน
- หน้าแอดมินดึงออเดอร์ทั้งหมดทุก 3 วินาที ควรดึงเฉพาะงานที่ยังไม่จบ
- ถ้าวาง reverse proxy ไว้หน้าเว็บ ให้ตั้ง `TRUST_PROXY=true` และให้ proxy เขียนทับ `X-Real-IP` เอง ไม่อย่างนั้นผู้ใช้ปลอม IP หรือถูกจำกัดการล็อกอินรวมกันได้

## API ฝั่งแอดมิน

| Method | Path | Body | ผลลัพธ์ |
|---|---|---|---|
| GET | `/api/admin/orders` | | `Order[]` ใหม่สุดก่อน |
| POST | `/api/admin/orders/:orderId/discount` | `{ total }` ยอดที่ตกลงกัน หรือ `null` เมื่อไม่ลด | `Order` |
| POST | `/api/admin/orders/:orderId/slip-review` | `{ approved: true }` หรือ `{ approved: false, reason }` | `Order` |
| POST | `/api/admin/orders/:orderId/advance` | `{ from }` สถานะที่แอดมินเห็นอยู่ | `Order` |
| POST | `/api/admin/orders/:orderId/undo` | `{ eventAt }` เวลาของเหตุการณ์ที่จะย้อน | `Order` |
| PUT | `/api/admin/orders/:orderId/printed` | `{ job, printed }` โดย `job` มาจาก `jobKey()` | `Order` |
| GET | `/api/admin/orders/:orderId/files/:fileId` | | ไฟล์ (เติม `?download` เพื่อดาวน์โหลด) |
| GET | `/api/admin/orders/:orderId/slip` | | ภาพสลิปล่าสุด |
| PUT | `/api/admin/prices` | `PriceTable` | `PriceTable` |

- ผิดพลาดตอบ `{ message }` เป็นภาษาไทย หน้าจอนำไปแสดงตรงๆ: 400 ข้อมูลไม่ถูกต้อง, 404 ไม่พบ, 409 สถานะเปลี่ยนไปแล้ว
- `reviewSlip` และ `advance` ต้องเช็คสถานะและบันทึกในคำสั่งเดียวกัน เพื่อกันแอดมินสองคนกดพร้อมกัน
- `undo` ย้อนได้เฉพาะเมื่อเหตุการณ์ล่าสุดยังเป็นของร้านและตรงกับ `eventAt` ไม่ลบประวัติเดิม แต่เพิ่มเหตุการณ์ `undone`
- `Order.printed` จำว่ารายการพิมพ์ไหนปริ้นแล้ว หน้าจอกันไม่ให้กดปริ้นครบถ้ายังติ๊กไม่หมด
- เวลารอในคิวคำนวณจาก `Order.events` เกณฑ์สีแดงอยู่ใน [`queue.ts`](../app/actions/admin/public/queue.ts)
- หน้าจอดึงรายการใหม่ทุก 3 วินาที ออเดอร์ที่เพิ่งเข้าสถานะ `slip_review` หรือเพิ่งขอส่วนลดจะเด้งแจ้งเตือนและมีเสียง

## ลำดับสถานะ

```mermaid
stateDiagram-v2
    [*] --> awaiting_payment: ยืนยันสั่งพิมพ์
    awaiting_payment --> slip_review: ลูกค้าแนบสลิป
    slip_review --> slip_rejected: สลิปไม่ผ่าน
    slip_rejected --> slip_review: แนบสลิปใหม่
    slip_review --> printing: สลิปถูกต้อง
    printing --> ready: ปริ้นเสร็จ
    ready --> done: รับหน้าร้าน หรือไรเดอร์ที่ลูกค้าเรียกมารับ
    ready --> delivering: ร้านเรียกไรเดอร์
    delivering --> done: ส่งถึงลูกค้า
```

`ready` ไปต่อไม่ได้จนกว่าลูกค้าจะเลือกวิธีรับ (`Order.receive` ยังเป็น `null`)

## ยังไม่มีในระบบ

- การยกเลิกออเดอร์และคืนเงิน ยังไม่ได้ตกลงขั้นตอน
- การแจ้งเตือนลูกค้า ตอนนี้ลูกค้าต้องเปิดลิงก์ติดตามดูเอง
