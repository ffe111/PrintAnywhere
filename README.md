<p align="center">
  <img src="docs/media/night-mate.svg" alt="พี่กะดึก เครื่องพิมพ์มาสคอตของ PrintAnywhere" width="96" height="96">
</p>

<h1 align="center">PrintAnywhere</h1>

<p align="center">
  เว็บสั่งพิมพ์เอกสารออนไลน์สำหรับร้านถ่ายเอกสาร<br>
  ลูกค้าส่งไฟล์และติดตามออเดอร์ได้เอง ส่วนร้านจัดการทุกงานจากคิวเดียว
</p>

<p align="center">
  <a href="https://ffe111.github.io/PrintAnywhere/"><strong>ลองเดโม</strong></a> ·
  <a href="#quick-start">รันบนเครื่อง</a> ·
  <a href="#deployment">Deploy</a>
</p>

<p align="center">
  <a href="https://github.com/ffe111/PrintAnywhere/actions/workflows/deploy.yml">
    <img src="https://github.com/ffe111/PrintAnywhere/actions/workflows/deploy.yml/badge.svg?branch=main" alt="สถานะ workflow ci-deploy บน main">
  </a>
</p>

## Demo

**[เปิดเว็บตัวอย่างบน GitHub Pages](https://ffe111.github.io/PrintAnywhere/)** — ลองตั้งค่าพิมพ์ ขอส่วนลด และดูสถานะจำลองได้โดยไม่ต้องลงโปรแกรม เดโมไม่มีหน้าแอดมิน ไม่ส่งไฟล์เข้าร้าน และไม่รับชำระเงินจริง ส่วนปุ่ม LINE เปิดแชทของร้านจริง

| สำหรับลูกค้า | สำหรับร้าน |
| --- | --- |
| อัปโหลด PDF, JPG หรือ PNG ดูตัวอย่าง และตั้งกระดาษ สี หน้าเดียว/สองหน้า และจำนวนชุด | ล็อกอินเพื่อค้นหาออเดอร์ ตรวจสลิป และแก้ยอดตามที่ตกลงกับลูกค้า |
| ดูราคาก่อนยืนยัน หรือส่งคำขอส่วนลดทาง LINE | เปิดใบงานแยกตามไฟล์ ดาวน์โหลดต้นฉบับ และติ๊กงานพิมพ์ทีละรายการ |
| ส่งสลิป เลือกรับที่ร้านหรือจัดส่ง และกลับมาดูสถานะจากลิงก์ออเดอร์ | อัปเดตสถานะจนส่งมอบงานและจัดการตารางราคา |

<details>
<summary>ดูภาพเคลื่อนไหวสาธิตและภาพหน้าจอ</summary>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/printanywhere-poster.webp">
  <img src="docs/media/printanywhere-tour.gif" alt="ตัวอย่าง 4 ขั้น: เปิดหน้าร้าน ตั้งค่าพิมพ์ ขอส่วนลดผ่าน LINE และจัดคิวงานในหลังบ้าน" width="900">
</picture>

**หน้าตั้งค่าพิมพ์ของลูกค้า** — ดูตัวอย่างแต่ละหน้าและยอดรวมก่อนสั่ง

![หน้าตั้งค่าพิมพ์พร้อมตัวอย่างเอกสาร ตัวเลือกกระดาษ สี และจำนวนชุด](docs/media/print-settings.webp)

**โต๊ะทำงานแอดมิน** — คิวออเดอร์ ใบงานพิมพ์ และข้อมูลรับงาน (ข้อมูลตัวอย่าง)

![หน้าคิวแอดมินพร้อมใบงานแยกตามไฟล์และช่องติ๊กรายการที่พิมพ์แล้ว](docs/media/admin-workbench.webp)

</details>

## Quick Start

**ต้องมี:** Git และ Docker พร้อม Compose v2 หรือใหม่กว่า

```sh
git clone https://github.com/ffe111/PrintAnywhere.git
cd PrintAnywhere
cp .env.example .env
```

บน PowerShell ใช้ `Copy-Item .env.example .env` แทน `cp` ได้ ตั้ง `POSTGRES_PASSWORD` และ `ADMIN_PASSWORD` ใน `.env` ก่อนรัน (`ADMIN_USERNAME` ค่าเริ่มต้นคือ `admin`) **อย่า commit `.env`**

```sh
docker compose up --build -d
docker compose ps
```

- หน้าลูกค้า: [localhost:44100](http://localhost:44100/)
- หน้าแอดมิน: [localhost:44100/admin](http://localhost:44100/admin) — ใช้บัญชีที่ตั้งใน `.env`
- หยุดระบบโดยเก็บข้อมูลไว้: `docker compose down`

> บัญชีแอดมินถูกสร้างเมื่อยังไม่มีชื่อผู้ใช้นั้น การแก้ `ADMIN_PASSWORD` ใน `.env` ไม่เปลี่ยนรหัสของบัญชีเดิม และ `docker compose down -v` จะลบทั้งฐานข้อมูลและไฟล์อัปโหลด ใช้เฉพาะเมื่อตั้งใจล้างข้อมูลทดสอบ

## Development

| ส่วน | เทคโนโลยีและตำแหน่งไฟล์ |
| --- | --- |
| เว็บลูกค้าและแอดมิน | Node.js 24.3+, TypeScript, Remix — [`app/`](app/), [`public/`](public/) |
| API และระบบจัดการงานพิมพ์ | Go 1.25 — [`backend/`](backend/) |
| ฐานข้อมูลและไฟล์ | PostgreSQL 16 และ Docker volumes — [`docker-compose.yml`](docker-compose.yml) |
| เดโมไม่ใช้เซิร์ฟเวอร์ | GitHub Pages — [`demo/`](demo/) |

สำหรับพัฒนาเว็บ ให้เปิดเฉพาะฐานข้อมูลกับ API แล้วรันเว็บด้วย Node.js:

```sh
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db api
npm ci
BACKEND_URL=http://localhost:8090 npm run dev
```

บน PowerShell ใช้ `$env:BACKEND_URL = 'http://localhost:8090'; npm run dev`

```sh
npm run typecheck     # ตรวจ TypeScript
npm test              # เทสต์ฝั่งเว็บ
npm run demo:build    # สร้าง static demo ที่ tmp/demo สำหรับ branch gh-pages
```

คำสั่ง build และทดสอบ Go อยู่ใน [คู่มือ backend](backend/README.md)

## Deployment

บน GitHub เปิด **Actions → ci-deploy → Run workflow** แล้วเลือก `main` กระบวนการจะทดสอบเว็บและ Go, build และ publish Docker images ไปที่ GHCR แล้วรออนุมัติใน environment `production` ก่อน deploy ไป EC2 การ push เข้า `main` ไม่ได้เริ่ม deploy อัตโนมัติ

- **GitHub Actions:** ใช้ `EC2_HOST`, `EC2_USER` และ `EC2_SSH_KEY` สำหรับเชื่อมต่อ EC2
- **EC2:** ต้องมี Docker Compose และไฟล์ `~/printanywhere/.env` บนเครื่อง Workflow ไม่คัดลอก `.env` ไปให้
- **ก่อนเปิดรับงานจริง:** ตั้ง `PAYMENT_QR` และ `PAYMENT_NAME` ใน `.env` ไม่อย่างนั้นหน้าจ่ายเงินจะแสดง QR ตัวอย่าง และกรอกข้อมูลร้านในหลังบ้านเมนู "ใบเสร็จ"

ดู [workflow](.github/workflows/deploy.yml) และ [Compose สำหรับ production](docker-compose.prod.yml)

### สำรองและกู้คืนข้อมูล

ฐานข้อมูลสำรองเองทุกวันเวลา 04:00 น. และก่อน deploy ทุกครั้ง ถ้าสำรองไม่สำเร็จจะไม่ deploy ไฟล์อยู่ที่ `~/printanywhere/backups` บน EC2 เก็บไว้ 14 วัน (`BACKUP_KEEP_DAYS`) ไฟล์เหล่านี้มีชื่อ เบอร์ และที่อยู่ลูกค้า

```sh
cd ~/printanywhere
alias pa='docker compose -f docker-compose.yml -f docker-compose.prod.yml'

pa ps backup                              # healthy คือสำรองสำเร็จภายใน 26 ชั่วโมง
pa run --rm --no-deps backup list         # ดูไฟล์สำรอง
pa run --rm --no-deps backup now          # สำรองเดี๋ยวนี้

# กู้คืน: ทับข้อมูลปัจจุบัน ระบบสำรองข้อมูลก่อนกู้ไว้ให้ในชื่อ ...-before-restore.dump
pa stop web api
pa run --rm --no-deps backup restore <ชื่อไฟล์>
pa start api web
```

สำรองเฉพาะฐานข้อมูล และเก็บไว้ในเครื่องเดียวกัน จึงกันได้แค่ลบพลาดหรืออัปเดตแล้วพัง **ไฟล์งานกับสลิปของลูกค้า และกรณีเครื่องเสีย ต้องใช้ EBS snapshot** ตั้งครั้งเดียวที่ EC2 → Lifecycle Manager → EBS snapshot policy เลือก volume ของเครื่องนี้ ทุก 24 ชั่วโมง

## Documentation

- [บรีฟร้าน ราคา และทรัพยากร](requirement/README.md)
- [ข้อกำหนดสำหรับคนทำ API](requirement/backend-handoff.md) และ [สัญญา API](backend/docs/api-handoff.md)
- [ภาพประกอบหน้าร้าน](art/street.js) สร้างเป็น SVG ใน [`public/street/`](public/street/) ด้วย `npm run art:build` (ต้องใช้อินเทอร์เน็ตเพื่อโหลดฟอนต์ Kanit) แก้ชื่อและเวลาปิดของร้านรอบข้างได้ที่ [`street-shops.ts`](app/actions/public/street-shops.ts)
- **พี่กะดึก** เครื่องพิมพ์ที่อยู่เฝ้าร้านทั้งคืน เป็นมาสคอตของโปรเจกต์: [SVG](docs/media/night-mate.svg) · [PNG พื้นโปร่งใส](docs/media/night-mate.png) · [ภาพนิ่งฉากหน้าร้าน](docs/media/night-street-poster.webp)

โลโก้ LINE MAN และ Grab เป็นเครื่องหมายการค้าของเจ้าของ ใช้เพื่อบอกช่องทางจัดส่งเท่านั้น

---

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/night-street-poster.webp">
    <img src="docs/media/night-street-loop.gif" alt="ฉากหน้าร้านยามค่ำคืน: ร้านยังเปิด พี่กะดึกกำลังพิมพ์งานและมีไรเดอร์ผ่านหน้าร้าน" width="1120">
  </picture>
</p>
