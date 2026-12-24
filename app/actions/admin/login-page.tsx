import { routes } from '../../routes.ts'
import { Document } from '../document.tsx'

export function LoginPage() {
  return () => (
    <Document title="เข้าสู่ระบบ | หลังบ้าน" head={<link rel="stylesheet" href="/admin.css" />}>
      <main class="login">
        {/* ช่องกรอกไม่มี name โดยตั้งใจ รหัสผ่านจึงไม่ถูกส่งไปกับ URL */}
        <form class="login-card" action={routes.admin.orders.href()} method="get">
          <img src="/logo.png" alt="ถ่ายเอกสารด่วนจี๋ สาขา 3" width={112} height={112} />
          <h1>เข้าสู่ระบบหลังบ้าน</h1>
          <label>
            ชื่อผู้ใช้
            <input type="text" autoComplete="off" />
          </label>
          <label>
            รหัสผ่าน
            <input type="password" autoComplete="off" />
          </label>
          <button class="button primary" type="submit">
            เข้าสู่ระบบ
          </button>
          <p class="mock-note">ตัวอย่าง: ยังไม่ตรวจรหัสผ่าน กดเข้าสู่ระบบได้เลย</p>
        </form>
      </main>
    </Document>
  )
}
