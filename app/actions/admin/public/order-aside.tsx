import { on, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { isPaid, paysShopForDelivery, type Order, type Receive } from '../../../shared/order.ts'
import { describeAmount, formatBaht } from '../../../shared/pricing.ts'
import { CopyButton } from '../../public/copy-button.tsx'
import { RiderLogo } from '../../public/rider-logo.tsx'
import { shortId, STAGE_LABELS, stageOf } from './queue.ts'

/** ข้อมูลที่อยู่กับที่ทุกขั้นของงาน: ลูกค้าคือใคร รับแบบไหน สั่งอะไร */
export function OrderAside(
  handle: Handle<{
    order: Order
    /** ออเดอร์อื่นที่ใช้เบอร์เดียวกัน */
    others: Order[]
    onOpen: (id: string) => void
    onHistory: () => void
    onCancelReceipt: () => void
  }>,
) {
  return () => {
    let { order, others, onOpen, onHistory, onCancelReceipt } = handle.props
    let { customer, quote, files } = order
    return (
      <aside class="order-aside" aria-label="ข้อมูลออเดอร์">
        <section class="who">
          <h2>{customer.name}</h2>
          <p>
            <a href={`tel:${customer.phone.replaceAll('-', '')}`}>{customer.phone}</a>
            <CopyButton text={customer.phone} label="เบอร์โทร" />
          </p>
          {others.length > 0 && (
            <details>
              <summary>เบอร์นี้มีอีก {others.length} ออเดอร์</summary>
              <ul>
                {others.map((other) => (
                  <li key={other.id}>
                    <button type="button" class="link" mix={on('click', () => onOpen(other.id))}>
                      <b>{shortId(other)}</b> {STAGE_LABELS[stageOf(other)]}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <ReceiveCard order={order} />

        {isPaid(order) && (
          <section class="receipt-box">
            <h2>ใบเสร็จ</h2>
            {order.receipt ? (
              <>
                <p>
                  <b>{order.receipt.number}</b> {order.receipt.buyerName}
                </p>
                <a
                  class="button"
                  href={routes.adminApi.receiptPdf.href({ orderId: order.id })}
                  target="_blank"
                  rel="noreferrer"
                >
                  เปิดหรือปริ้นใบเสร็จ
                </a>
                <details key={order.receipt.number}>
                  <summary>ข้อมูลผิด ต้องออกใหม่</summary>
                  <p>ยกเลิกใบนี้แล้วลูกค้าขอใหม่ได้จากลิงก์เดิม เลขที่นี้จะไม่ใช้ซ้ำ</p>
                  <button type="button" class="button danger" mix={on('click', () => onCancelReceipt())}>
                    ยกเลิกใบเสร็จ
                  </button>
                </details>
              </>
            ) : (
              <p>ลูกค้ายังไม่ได้ขอ</p>
            )}
          </section>
        )}

        <section class="order-facts">
          <dl>
            <div>
              <dt>ยอดที่ลูกค้าโอน</dt>
              <dd>
                <strong>{formatBaht(quote.total)}</strong> บาท
              </dd>
            </div>
            {!!quote.delivery && (
              <div>
                <dt>รวมค่าส่ง</dt>
                <dd>{formatBaht(quote.delivery)} บาท</dd>
              </div>
            )}
            {quote.discount && (
              <div>
                <dt>ลดให้แล้ว</dt>
                <dd>
                  {formatBaht(quote.discount)} จาก{' '}
                  {formatBaht(quote.total + quote.discount - (quote.delivery ?? 0))} บาท
                </dd>
              </div>
            )}
            <div>
              <dt>งานปริ้น</dt>
              <dd>
                {describeAmount(files.flatMap((file) => file.jobs))} · {files.length} ไฟล์
              </dd>
            </div>
            <div>
              <dt>สั่งเมื่อ</dt>
              <dd>{formatDateTime(order.createdAt)}</dd>
            </div>
          </dl>
          <button type="button" class="link" mix={on('click', () => onHistory())}>
            ประวัติออเดอร์
          </button>
        </section>
      </aside>
    )
  }
}

/** แถบสีและโลโก้บอกวิธีรับ บรรทัดถัดมาบอกว่าใครต้องเรียกไรเดอร์ */
function ReceiveCard(handle: Handle<{ order: Order }>) {
  return () => {
    let { order } = handle.props
    let { receive } = order
    let [headline, detail] = describe(order)
    return (
      <section class="receive-card" data-method={receive?.method ?? 'none'}>
        <h2>
          <ReceiveMark receive={receive} />
        </h2>
        <div>
          <p>
            <b>{headline}</b>
            {detail}
          </p>
          {/* ขั้นส่งมอบมีที่อยู่ให้คัดลอกอยู่ตรงกลางแล้ว */}
          {receive?.method !== 'pickup' &&
            receive?.booking === 'shop' &&
            stageOf(order) !== 'handover' && (
              <address>
                {receive.name !== order.customer.name && <span>ผู้รับ {receive.name}</span>}
                {receive.phone !== order.customer.phone && <span>โทร. {receive.phone}</span>}
                <span>{receive.address}</span>
                {receive.riderNote && <span>บอกไรเดอร์: {receive.riderNote}</span>}
              </address>
            )}
          {!receive && (
            <CopyButton
              text={() => new URL(routes.order.href({ token: order.token }), location.href).href}
              label="ลิงก์ให้ลูกค้าเลือก"
            />
          )}
        </div>
      </section>
    )
  }
}

/** ใช้ทั้งในคิวและในการ์ด */
export function ReceiveMark(handle: Handle<{ receive: Receive | null }>) {
  return () => {
    let { receive } = handle.props
    if (!receive) return <>ยังไม่เลือกวิธีรับ</>
    if (receive.method !== 'pickup') return <RiderLogo app={receive.method} />
    return (
      <>
        <svg viewBox="0 0 24 24" width="1.15em" height="1.15em" aria-hidden="true">
          <path
            d="M3 9.5 4.5 4h15L21 9.5M4 9.5V20h16V9.5M3 9.5c0 3 4.5 3 4.5 0 0 3 4.5 3 4.5 0 0 3 4.5 3 4.5 0 0 3 4.5 3 4.5 0M10 20v-5h4v5"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linejoin="round"
          />
        </svg>
        รับหน้าร้าน
      </>
    )
  }
}

function describe({ receive, status }: Order): [headline: string, detail: string] {
  if (!receive) {
    return status === 'awaiting_payment'
      ? ['รอลูกค้าเลือก', 'ต้องเลือกก่อนจึงจะจ่ายเงินได้']
      : ['รอลูกค้าเลือก', 'ปริ้นไปก่อนได้ ส่งลิงก์นี้ให้ลูกค้าเลือก']
  }
  if (receive.method === 'pickup') return ['ลูกค้ามารับเอง', 'ถามเลขออเดอร์ก่อนส่งงาน']
  return receive.booking === 'shop'
    ? [
        'ร้านเป็นคนเรียกไรเดอร์',
        paysShopForDelivery(receive) ? 'ลูกค้าจ่ายค่าส่งรวมกับร้าน' : 'เก็บค่าส่งปลายทาง',
      ]
    : ['ลูกค้าเรียกไรเดอร์เอง', 'ร้านแค่ส่งงานให้ไรเดอร์']
}

function formatDateTime(iso: string): string {
  let date = new Date(iso)
  let options = { timeZone: 'Asia/Bangkok' } as const
  let day = date.toLocaleDateString('en-GB', { ...options, day: '2-digit', month: '2-digit' })
  let time = date.toLocaleTimeString('en-GB', { ...options, hour: '2-digit', minute: '2-digit' })
  return `${day} ${time} น.`
}
