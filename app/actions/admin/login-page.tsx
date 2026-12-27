import type { Handle } from 'remix/component'

import { routes } from '../../routes.ts'
import { Document } from '../document.tsx'

export function LoginPage(handle: Handle<{ error?: string }>) {
  return () => {
    let { error } = handle.props
    return (
      <Document
        title="เข้าสู่ระบบ | หลังบ้าน"
        head={
          <>
            <meta name="robots" content="noindex" />
            <link rel="stylesheet" href="/admin.css" />
          </>
        }
      >
        <main class="login">
          <form class="login-card" action={routes.admin.submitLogin.href()} method="post">
            <img src="/logo.png" alt="ถ่ายเอกสารด่วนจี๋ สาขา 3" width={112} height={112} />
            <h1>เข้าสู่ระบบหลังบ้าน</h1>
            {error && (
              <p class="login-error" role="alert">
                {error}
              </p>
            )}
            <label>
              ชื่อผู้ใช้
              <input name="username" type="text" autoComplete="username" required />
            </label>
            <label>
              รหัสผ่าน
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
            <button class="button primary" type="submit">
              เข้าสู่ระบบ
            </button>
          </form>
        </main>
      </Document>
    )
  }
}
