import { routes } from '../routes.ts'
import { Document } from './document.tsx'

// หน้าชั่วคราว จนกว่าจะทำหน้าแรกของลูกค้าตาม requirement 2.1
export function HomePage() {
  return () => (
    <Document title="PrintAnywhere" head={<link rel="stylesheet" href="/admin.css" />}>
      <main class="login">
        <div class="login-card">
          <img src="/logo.png" alt="ถ่ายเอกสารด่วนจี๋ สาขา 3" width={128} height={128} />
          <h1>PrintAnywhere</h1>
          <p>หน้าสำหรับลูกค้ายังไม่ได้ทำ ตอนนี้ลองใช้หลังบ้านตัวอย่างได้</p>
          <a class="button primary" href={routes.admin.login.href()}>
            เปิดหลังบ้าน
          </a>
        </div>
      </main>
    </Document>
  )
}
