import type { Handle, RemixNode } from 'remix/component'

import { routes } from '../../../routes.ts'
import { describeReceive, type Order } from '../../../shared/order.ts'
import { formatBaht, RATE_LABELS } from '../../../shared/pricing.ts'
import { CopyButton } from '../../public/copy-button.tsx'
import { OrderHistory } from './order-history.tsx'

/** ข้อมูลของออเดอร์ที่ต้องใช้ได้ทุกขั้น อยู่ข้างงานตลอดโดยไม่ต้องเปิดหน้าต่างเพิ่ม */
export function OrderInfo(handle: Handle<{ order: Order }>) {
  return () => {
    let { order } = handle.props
    let { receive, quote } = order
    return (
      <aside class="order-info" aria-label="ข้อมูลออเดอร์">
        <Section title="ลูกค้า">
          <p class="info-line">
            <a href={`tel:${order.customer.phone.replaceAll('-', '')}`}>{order.customer.phone}</a>
            <CopyButton text={order.customer.phone} label="เบอร์โทร" />
          </p>
          <p class="info-line">
            <span>ลิงก์ติดตามงาน</span>
            <CopyButton
              text={() => new URL(routes.order.href({ token: order.token }), location.href).href}
              label="ลิงก์ติดตามออเดอร์"
            />
          </p>
        </Section>

        <Section title="วิธีรับ">
          <p>{receive ? describeReceive(receive) : 'ลูกค้ายังไม่เลือก'}</p>
          {receive && receive.method !== 'pickup' && receive.booking === 'shop' && (
            <p class="info-address">{receive.address}</p>
          )}
        </Section>

        <Section title="ไฟล์">
          <ul>
            {order.files.map((file) => (
              <li key={file.id} class="info-line">
                <a
                  href={routes.adminApi.file.href({ orderId: order.id, fileId: file.id })}
                  target="_blank"
                  rel="noreferrer"
                >
                  {file.name}
                </a>
                <span>{file.pages} หน้า</span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="ราคา">
          <ul>
            {quote.lines.map((line) => (
              <li key={line.rate} class="info-line">
                <span>
                  {RATE_LABELS[line.rate]}{' '}
                  <small>
                    {formatBaht(line.sheets)} × {formatBaht(line.unitPrice)}
                  </small>
                </span>
                <span>{formatBaht(line.amount)}</span>
              </li>
            ))}
            {quote.minimumTopUp > 0 && (
              <li class="info-line">
                <span>ปรับเป็นขั้นต่ำกลางคืน</span>
                <span>{formatBaht(quote.minimumTopUp)}</span>
              </li>
            )}
            <li class="info-line info-total">
              <span>รวม</span>
              <span>{formatBaht(quote.total)} บาท</span>
            </li>
          </ul>
        </Section>

        <Section title="ประวัติ">
          <OrderHistory order={order} />
        </Section>
      </aside>
    )
  }
}

function Section(handle: Handle<{ title: string; children?: RemixNode }>) {
  return () => (
    <section>
      <h2>{handle.props.title}</h2>
      {handle.props.children}
    </section>
  )
}
