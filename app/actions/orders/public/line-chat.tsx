import type { Handle } from 'remix/component'
import { encode } from 'uqr'

import type { Order } from '../../../shared/order.ts'
import { formatBaht } from '../../../shared/pricing.ts'
import { lineMessageUrl } from '../../../shared/shop.ts'
import { CopyButton } from '../../public/copy-button.tsx'

/**
 * เปิดแชทร้านพร้อมข้อความที่มีเลขออเดอร์
 * LINE บนคอมไม่รองรับลิงก์แบบนี้ จอที่ใช้เมาส์จึงเห็น QR ไว้สแกนด้วยมือถือแทนปุ่ม
 */
export function LineChat(handle: Handle<{ order: Order }>) {
  return () => {
    let { id, quote } = handle.props.order
    let total = `(${formatBaht(quote.total)} บาท)`
    let message = `ขอส่วนลดออเดอร์ ${id} ${total}`
    let href = lineMessageUrl(message)
    let { data, size } = encode(href, { border: 3 })
    let dots = data
      .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
      .join('')
    return (
      <div class="line-chat">
        <figure>
          <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR เปิดแชท LINE ของร้าน">
            <path d={`M0 0h${size}v${size}H0z`} fill="#fff" />
            <path d={dots} fill="#17181a" shape-rendering="crispEdges" />
          </svg>
          <figcaption>สแกนด้วยมือถือ</figcaption>
        </figure>
        <div>
          <p>ข้อความเตรียมไว้ให้แล้ว แค่กดส่ง</p>
          <blockquote>
            ขอส่วนลดออเดอร์ <span>{id}</span> <span>{total}</span>
          </blockquote>
          <a class="button line" href={href} target="_blank" rel="noreferrer">
            คุยกับร้านใน LINE
          </a>
          <CopyButton text={message} label="ข้อความ" />
        </div>
      </div>
    )
  }
}
