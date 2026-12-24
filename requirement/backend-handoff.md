# เชื่อมหลังบ้านจริงกับ mock-up

หน้าลูกค้าและหน้าแอดมินเรียก API จริงอยู่แล้ว แต่ข้อมูลมาจาก store จำลองในหน่วยความจำ งานหลักของหลังบ้านคือเปลี่ยน store โดยไม่ต้องแก้หน้าจอ

## ขั้นตอน

1. สร้างตัวที่ implement `ShopStore` ใน [`app/data/store.ts`](../app/data/store.ts)
2. เปลี่ยน `export const store` ในไฟล์เดียวกันให้ใช้ตัวใหม่
3. เพิ่มการล็อกอินและตรวจสิทธิ์ให้ `/admin` และ `/api/admin` ทุกเส้นทาง (ตอนนี้**ใครก็เข้าได้**)
4. ลบของจำลอง: `app/data/mock-store.ts`, `app/data/sample-photo.jpg`, `app/actions/api/mock/`, `mockApi` ใน `app/routes.ts` และ `app/router.ts`, และส่วน `mock-tools` กับปุ่มจำลองสลิปใน `order-desk.tsx`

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
| POST | `/api/orders` | multipart: `name`, `phone`, `files` (หลายไฟล์), `settings` (JSON `PageSettings[][]` ตามลำดับไฟล์) | `{ token }` |
| GET | `/api/orders/:token` | | `Order` |
| POST | `/api/orders/:token/slip` | multipart: `slip` | `Order` |
| PUT | `/api/orders/:token/receive` | `Receive` | `Order` |

- `/orders/:token` คือหน้าจ่ายเงินและติดตามออเดอร์ ใครมีลิงก์ก็เปิดได้ รหัสจึงต้องสุ่มและเดาไม่ได้
- Controller ตรวจข้อมูล นับหน้า PDF และคิดราคาจากไฟล์จริงให้แล้ว store มีหน้าที่บันทึก
- ออเดอร์ `awaiting_payment` ต้องไม่อยู่ใน `listOrders()` จนกว่าจะแนบสลิป

### ต้องทำเพิ่มก่อนใช้งานจริง

- เปลี่ยน [`sample-qr.tsx`](../app/actions/orders/public/sample-qr.tsx) เป็น QR พร้อมเพย์จริงที่ระบุยอด
- เก็บไฟล์ลงที่เก็บไฟล์ถาวร ตอนนี้ไฟล์อยู่ในหน่วยความจำของเซิร์ฟเวอร์
- จำกัดจำนวนครั้งที่สั่ง และลบออเดอร์ที่ไม่จ่ายเงิน เพราะใครก็อัพโหลดได้โดยไม่ต้องล็อกอิน

## API ฝั่งแอดมิน

| Method | Path | Body | ผลลัพธ์ |
|---|---|---|---|
| GET | `/api/admin/orders` | | `Order[]` ใหม่สุดก่อน |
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
- หน้าจอดึงรายการใหม่ทุก 3 วินาที ออเดอร์ที่เพิ่งเข้าสถานะ `slip_review` จะเด้งแจ้งเตือนและมีเสียง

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

## ยังไม่มีใน mock-up

- การยกเลิกออเดอร์และคืนเงิน ยังไม่ได้ตกลงขั้นตอน
- การแจ้งเตือนลูกค้า ตอนนี้ลูกค้าต้องเปิดลิงก์ติดตามดูเอง
