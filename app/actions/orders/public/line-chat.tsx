import { on, type Handle } from 'remix/component'

import type { Order } from '../../../shared/order.ts'
import { formatBaht } from '../../../shared/pricing.ts'
import { lineMessageUrl, SHOP } from '../../../shared/shop.ts'
import { CopyButton } from '../../public/copy-button.tsx'

/**
 * ส่งลูกค้าไปคุยราคาใน LINE พร้อมข้อความที่มีเลขออเดอร์
 * ลิงก์ที่เติมข้อความให้ใช้ได้เฉพาะมือถือ บนคอมจึงเปิดหน้าแชทของร้านและคัดลอกข้อความให้แทน
 */
export function LineChat(handle: Handle<{ order: Order }>) {
  let phone = false
  let copied = false

  handle.queueTask(() => {
    if (!matchMedia('(hover: none)').matches) return
    phone = true
    handle.update()
  })

  return () => {
    let { id, quote } = handle.props.order
    let total = `(${formatBaht(quote.total)} บาท)`
    let message = `ขอส่วนลดออเดอร์ ${id} ${total}`
    return (
      <div class="line-chat">
        <div class="line-message">
          <p>
            <b>ส่งข้อความนี้ให้ร้าน</b>
            ตกลงกันแล้ว ยอดใหม่ขึ้นที่หน้านี้เอง
          </p>
          <blockquote>
            ขอส่วนลดออเดอร์ <span>{id}</span> <span>{total}</span>
          </blockquote>
          <CopyButton text={message} label="ข้อความ" />
        </div>
        <a
          class="button"
          href={phone ? lineMessageUrl(message) : SHOP.lineUrl}
          target="_blank"
          rel="noreferrer"
          mix={on('click', async () => {
            if (phone) return
            try {
              await navigator.clipboard.writeText(message)
            } catch {
              // ยังคัดลอกเองได้จากปุ่มใต้ข้อความ
              return
            }
            copied = true
            handle.update()
          })}
        >
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path
              d="M12 3C6.5 3 2 6.5 2 10.9c0 3.9 3.5 7.2 8.3 7.8l-.4 3 4.6-3.3C19 17.3 22 14.4 22 10.9 22 6.5 17.5 3 12 3z"
              fill="currentColor"
            />
          </svg>
          <span role="status">
            {copied ? 'คัดลอกแล้ว วางในแชทได้เลย' : 'คุยกับร้านใน LINE'}
          </span>
        </a>
      </div>
    )
  }
}
