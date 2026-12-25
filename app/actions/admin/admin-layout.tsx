import type { Handle, RemixNode } from 'remix/component'

import { routes } from '../../routes.ts'
import { Document } from '../document.tsx'

export function AdminLayout(
  handle: Handle<{ title: string; current: 'orders' | 'prices'; children?: RemixNode }>,
) {
  return () => {
    let { title, current, children } = handle.props
    return (
      <Document
        title={`${title} | หลังบ้าน`}
        head={<link rel="stylesheet" href="/admin.css" />}
      >
        <div class="admin">
          <header class="topbar">
            <img src="/logo.png" alt="" width={40} height={40} />
            <strong class="shop-name">ด่วนจี๋ สาขา 3</strong>
            <nav aria-label="เมนูหลังบ้าน">
              <a
                href={routes.admin.orders.href()}
                aria-current={current === 'orders' ? 'page' : undefined}
              >
                ออเดอร์
              </a>
              <a
                href={routes.admin.prices.href()}
                aria-current={current === 'prices' ? 'page' : undefined}
              >
                ราคา
              </a>
            </nav>
            <form class="logout" action={routes.admin.logout.href()} method="post">
              <button class="logout-button" type="submit">
                ออกจากระบบ
              </button>
            </form>
          </header>
          {children}
        </div>
      </Document>
    )
  }
}
