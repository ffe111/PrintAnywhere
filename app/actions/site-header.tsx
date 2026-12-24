import type { Handle } from 'remix/component'

import { routes } from '../routes.ts'
import { SHOP } from '../shared/shop.ts'

export function SiteHeader(handle: Handle<{ showRates?: boolean }>) {
  return () => (
    <header class="site-header">
      <a class="brand" href={routes.home.href()}>
        <img src="/logo.png" alt="" width={48} height={48} />
        <span>
          <strong>{SHOP.name}</strong>
          <small>{SHOP.address} · เปิด 24 ชม.</small>
        </span>
      </a>
      {handle.props.showRates && (
        <a class="rates-link" href="#rates">
          ดูเรทราคา
        </a>
      )}
      <a class="call" href={telHref(SHOP.phones[0])}>
        โทร
      </a>
    </header>
  )
}

export function telHref(phone: string) {
  return `tel:${phone.replaceAll('-', '')}`
}

export function ChatButton() {
  return () => (
    <a class="chat" href={SHOP.lineUrl} target="_blank" rel="noreferrer">
      <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
        <path
          fill="currentColor"
          d="M12 3C6.5 3 2 6.6 2 11c0 2.5 1.5 4.8 3.8 6.2L5 21l4.3-2.3c.9.2 1.8.3 2.7.3 5.5 0 10-3.6 10-8s-4.5-8-10-8Z"
        />
      </svg>
      <span>แชทกับร้าน</span>
    </a>
  )
}
