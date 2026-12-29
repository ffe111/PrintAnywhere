import type { Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { RECEIVE_LABELS, type Order, type OrderEvent } from '../../../shared/order.ts'
import { formatBaht } from '../../../shared/pricing.ts'

/** ประวัติออเดอร์แบบแชท ฝั่งซ้ายคือลูกค้า ฝั่งขวาคือร้าน */
export function OrderHistory(handle: Handle<{ order: Order }>) {
  return () => (
    <ol class="messages">
      {handle.props.order.events.map((event, index) => (
        <Message key={index} order={handle.props.order} event={event} />
      ))}
    </ol>
  )
}

function Message(handle: Handle<{ order: Order; event: OrderEvent }>) {
  return () => {
    let { order, event } = handle.props
    let fromCustomer = [
      'ordered',
      'discount_requested',
      'discount_cancelled',
      'slip_uploaded',
      'receive_chosen',
      'receipt_issued',
    ].includes(event.type)
    return (
      <li class={fromCustomer ? 'message customer' : 'message shop'}>
        <div class="bubble">
          <p>{describeEvent(order, event)}</p>
          {event.type === 'ordered' &&
            order.files.map((file) =>
              file.purgedAt ? (
                <small key={file.id}>
                  {file.name} ({file.pages} หน้า · ลบไฟล์แล้วตามกำหนด)
                </small>
              ) : (
                <a
                  key={file.id}
                  href={routes.adminApi.file.href({ orderId: order.id, fileId: file.id })}
                  target="_blank"
                  rel="noreferrer"
                >
                  {file.name} ({file.pages} หน้า)
                </a>
              ),
            )}
        </div>
        <time dateTime={event.at}>{formatTime(event.at)}</time>
      </li>
    )
  }
}

function describeEvent(order: Order, event: OrderEvent): string {
  let method = order.receive ? RECEIVE_LABELS[order.receive.method] : ''
  let delivered = order.receive?.method !== 'pickup' && order.receive?.booking === 'shop'
  switch (event.type) {
    case 'ordered':
      return `สั่งพิมพ์ ${order.files.length} ไฟล์`
    case 'discount_requested':
      return 'ขอส่วนลด'
    case 'discount_agreed':
      return `ตกลงราคา ${formatBaht(Number(event.note))} บาท`
    case 'discount_declined':
      return 'ไม่ลดราคา'
    case 'discount_cancelled':
      return 'ไม่รอส่วนลด จ่ายราคาปกติ'
    case 'delivery_quoted':
      return `แจ้งค่าส่ง ${formatBaht(Number(event.note))} บาท`
    case 'slip_uploaded':
      return 'แนบสลิปโอนเงิน'
    case 'receipt_issued':
      return `ออกใบเสร็จเลขที่ ${event.note}`
    case 'receipt_cancelled':
      return `ยกเลิกใบเสร็จเลขที่ ${event.note}`
    case 'slip_approved':
      return 'สลิปถูกต้อง เริ่มปริ้นงาน'
    case 'slip_rejected':
      return `สลิปไม่ผ่าน: ${event.note}`
    case 'receive_chosen':
      return `เลือกวิธีรับ: ${event.note}`
    case 'printed':
      return 'ปริ้นเสร็จแล้ว'
    case 'rider_called':
      return `เรียก ${method} แล้ว`
    case 'completed':
      return delivered ? 'ส่งถึงลูกค้าแล้ว' : 'ส่งมอบงานแล้ว'
    case 'undone':
      return 'ย้อนกลับขั้นก่อนหน้า'
  }
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Bangkok',
  })
}
