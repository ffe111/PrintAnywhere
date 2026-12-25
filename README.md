# PrintAnywhere

เว็บรับปริ้นเอกสารออนไลน์ ลูกค้าอัพโหลดไฟล์ เลือกกระดาษ ดูราคา และชำระเงินได้ในเว็บ ส่วนร้านรับและจัดการงานผ่านหลังบ้าน

**สถานะ:** หน้าเว็บต่อกับหลังบ้านจริง (Go + PostgreSQL) แล้ว และหลังบ้านต้องล็อกอิน แต่ยังไม่ควรเปิดรับงานจริง เพราะ QR จ่ายเงินยังเป็นตัวอย่าง และยังไม่มีการลบไฟล์เก่า

## เริ่มใช้งาน

ต้องมี Docker

```sh
cp .env.example .env   # แล้วใส่ POSTGRES_PASSWORD และ ADMIN_PASSWORD
docker compose up --build
```

- หน้าลูกค้า: http://localhost:44100
- หน้าแอดมิน: http://localhost:44100/admin ล็อกอินด้วยค่าใน `.env`

บัญชีแอดมินถูกสร้างครั้งแรกเท่านั้น ถ้าเคยรันด้วยรหัสเดิมมาก่อน ให้ล้างข้อมูลทดสอบด้วย `docker compose down -v` ไม่อย่างนั้นรหัสเก่ายังใช้ได้

### ตอนพัฒนาหน้าเว็บ

ต้องมี Node.js 24.3 ขึ้นไป

```sh
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db api
npm install
BACKEND_URL=http://localhost:8090 npm run dev
```

PowerShell ใช้ `$env:BACKEND_URL="http://localhost:8090"; npm run dev`

ตรวจโค้ดด้วย `npm test` และ `npm run typecheck` ส่วนหลังบ้านดู [`backend/README.md`](backend/README.md)

## ภาพถนนและหน้าร้าน

ภาพใน `public/street` วาดด้วยโค้ดใน `art/street.js` แก้แล้วรัน `npm run art:build` (ต้องต่อเน็ตเพื่อโหลดฟอนต์ Kanit) ชื่อร้านรอบข้างและเวลาปิดอยู่ใน `app/actions/public/street-shops.ts`

โลโก้ LINE MAN และ Grab เป็นเครื่องหมายการค้าของเจ้าของ ใช้บอกว่าร้านส่งผ่านแอปไหนเท่านั้น

## เว็บตัวอย่างบน GitHub Pages

https://ffe111.github.io/PrintAnywhere/ เป็นไฟล์นิ่ง ใช้ UI ชุดเดียวกับเว็บจริง แต่การสั่งงานจำลองในเบราว์เซอร์ ไม่มีหน้าแอดมิน

สร้างใหม่ด้วย `npm run demo:build` แล้วนำไฟล์ใน `tmp/demo` ขึ้น branch `gh-pages`

## เอกสาร

- [`requirement/`](requirement/README.md): บรีฟงาน ราคา และไฟล์จากร้าน
- [`requirement/backend-handoff.md`](requirement/backend-handoff.md): สำหรับคนทำหลังบ้าน
