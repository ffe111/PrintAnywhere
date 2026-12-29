import { on, type Handle } from 'remix/component'

import { needsDeliveryFee, RECEIVE_LABELS, type Order } from '../../../shared/order.ts'
import { formatBaht } from '../../../shared/pricing.ts'
import { lineMessageUrl, SHOP } from '../../../shared/shop.ts'
import { CopyButton } from '../../public/copy-button.tsx'
import { copyText } from '../../public/copy-text.ts'

/**
 * ส่งลูกค้าไปคุยราคาหรือค่าส่งใน LINE พร้อมข้อความที่มีเลขออเดอร์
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
    let { order } = handle.props
    let { id, quote } = order
    let total = `(${formatBaht(quote.total)} บาท)`
    let topic = describeTopic(order)
    let message = `${topic} ออเดอร์ ${id} ${total}`
    return (
      <div class="line-chat">
        <div class="line-message">
          <p>
            <b>ส่งข้อความนี้ให้ร้าน</b>
            ตกลงกันแล้ว ยอดใหม่ขึ้นที่หน้านี้เอง
          </p>
          <blockquote>
            {topic} ออเดอร์ <span>{id}</span> <span>{total}</span>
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
            copied = await copyText(message)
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

function describeTopic(order: Order): string {
  let delivery =
    needsDeliveryFee(order) && order.receive
      ? `ค่าส่ง ${RECEIVE_LABELS[order.receive.method]}`
      : ''
  if (order.discount !== 'requested') return `ขอทราบ${delivery}`
  return delivery ? `ขอส่วนลดและ${delivery}` : 'ขอส่วนลด'
}
