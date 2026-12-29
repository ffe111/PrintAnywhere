import { clientEntry, on, type Handle, type RemixNode } from 'remix/component'

import { routes } from '../../../routes.ts'
import { SoundToggle } from '../../public/sound-toggle.tsx'

export function AdminHeader(
  handle: Handle<{ current: 'orders' | 'prices' | 'receipt'; dark: boolean; children?: RemixNode }>,
) {
  return () => {
    let { current, dark, children } = handle.props
    return (
      <header class="topbar">
        <img src="/logo.png" alt="ด่วนจี๋ สาขา 3" width={40} height={40} />
        <nav aria-label="เมนูหลังบ้าน">
          <a
            href={routes.admin.orders.href()}
            aria-current={current === 'orders' ? 'page' : undefined}
          >
            คิวงาน
          </a>
          <a
            href={routes.admin.prices.href()}
            aria-current={current === 'prices' ? 'page' : undefined}
          >
            ราคา
          </a>
          <a
            href={routes.admin.receipt.href()}
            aria-current={current === 'receipt' ? 'page' : undefined}
          >
            ใบเสร็จ
          </a>
        </nav>
        {children}
        <div class="topbar-tools">
          {current === 'orders' && <SoundToggle />}
          <ThemeToggle dark={dark} />
          <form class="logout" action={routes.admin.logout.href()} method="post">
            <button type="submit">ออกจากระบบ</button>
          </form>
        </div>
      </header>
    )
  }
}

/** จอมืดเก็บในคุกกี้ เซิร์ฟเวอร์จึงส่งหน้าที่ถูกสีมาตั้งแต่แรก */
export const ThemeToggle = clientEntry(
  import.meta.url,
  function ThemeToggle(handle: Handle<{ dark: boolean }>) {
    let { dark } = handle.props
    return () => (
      <button
        type="button"
        class="theme-toggle"
        aria-pressed={dark ? 'true' : 'false'}
        mix={on('click', () => {
          dark = !dark
          document.querySelector('.admin')?.classList.toggle('dark', dark)
          document.cookie = `admin-theme=${dark ? 'dark' : 'light'}; path=/; max-age=31536000; samesite=lax`
          handle.update()
        })}
      >
        <i aria-hidden="true" />
        <span>จอมืด</span>
      </button>
    )
  },
)
