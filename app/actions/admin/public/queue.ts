// กติกาจัดคิวงานหลังบ้าน: งานไหนอยู่กลุ่มไหน รอมานานเท่าไร และงานไหนควรทำก่อน

import { isPricePending, type Order, type OrderEvent, type OrderStatus } from '../../../shared/order.ts'

export type Stage = 'slip' | 'print' | 'handover' | 'discount' | 'unpaid' | 'customer' | 'done'

/** กลุ่มที่ร้านต้องลงมือทำ เรียงตามลำดับที่ควรทำ งานที่จ่ายแล้วมาก่อนคนที่ยังต่อราคา */
export const WORK_STAGES = ['slip', 'print', 'handover', 'discount'] as const

export const STAGE_LABELS: Record<Stage, string> = {
  slip: 'ตรวจสลิป',
  print: 'ต้องปริ้น',
  handover: 'ส่งมอบ',
  discount: 'คุยราคา',
  unpaid: 'รอจ่าย',
  customer: 'รอลูกค้า',
  done: 'เสร็จแล้ว',
}

/** รอเกินกี่นาทีจึงเตือนเป็นสีแดง */
const LATE_AFTER: Partial<Record<Stage, number>> = {
  slip: 10,
  print: 30,
  handover: 30,
  discount: 10,
}

/** เลขที่คนใช้เรียกกัน ทุกออเดอร์ขึ้นต้น PA- เหมือนกันจึงตัดออก */
export function shortId(order: Order): string {
  return order.id.replace(/^PA-/, '')
}

/** ค้นจากเลข ชื่อ หรือเบอร์ เลขที่ตรงพอดีขึ้นก่อน */
export function searchOrders(orders: Order[], input: string): Order[] {
  let term = input.trim().toLowerCase().replace(/^pa-?(?=\d)/, '')
  let digits = term.replaceAll('-', '')
  let isPhone = /^\d+$/.test(digits)
  return orders
    .filter(
      (order) =>
        shortId(order).toLowerCase().includes(term) ||
        order.customer.name.toLowerCase().includes(term) ||
        (isPhone && order.customer.phone.replaceAll('-', '').includes(digits)),
    )
    .sort((a, b) => Number(shortId(b) === term) - Number(shortId(a) === term))
}

export function stageOf(order: Order): Stage {
  switch (order.status) {
    case 'awaiting_payment':
      return isPricePending(order) ? 'discount' : 'unpaid'
    case 'slip_review':
      return 'slip'
    case 'printing':
      return 'print'
    case 'ready':
      return order.receive ? 'handover' : 'customer'
    case 'delivering':
      return 'handover'
    case 'done':
      return 'done'
    default:
      return 'customer'
  }
}

const ENTERED_BY: Record<OrderStatus, OrderEvent['type'][]> = {
  // เลือกจ่ายค่าส่งรวมกับร้าน เริ่มรอตั้งแต่เลือกวิธีรับ
  awaiting_payment: ['ordered', 'discount_requested', 'receive_chosen'],
  slip_review: ['slip_uploaded'],
  slip_rejected: ['slip_rejected'],
  printing: ['slip_approved'],
  // งานที่ปริ้นเสร็จก่อนลูกค้าเลือกวิธีรับ เริ่มนับเมื่อร้านส่งมอบได้
  ready: ['printed', 'receive_chosen'],
  delivering: ['rider_called'],
  done: ['completed'],
}

/** ออเดอร์ที่ต้องเคาะเรียกพนักงาน: ลูกค้าส่งงานมาให้ตอบ หรือออเดอร์ใหม่ที่รอจ่าย */
export function isNews(order: Order, known: Order | undefined): boolean {
  let stage = stageOf(order)
  if (stage === 'unpaid') return !known
  return (stage === 'slip' || stage === 'discount') && (!known || stageOf(known) !== stage)
}

export function waitedMinutes(order: Order, now: number): number {
  let entered = order.events.findLast((event) => ENTERED_BY[order.status].includes(event.type))
  return Math.max(0, Math.floor((now - Date.parse(entered?.at ?? order.createdAt)) / 60_000))
}

export function isLate(order: Order, now: number): boolean {
  let limit = LATE_AFTER[stageOf(order)]
  return order.status !== 'delivering' && limit !== undefined && waitedMinutes(order, now) >= limit
}

/** รอนานสุดก่อน งานที่ไรเดอร์กำลังส่งอยู่ท้ายกลุ่มเพราะร้านไม่ต้องทำอะไร */
export function ordersIn(stage: Stage, orders: Order[], now: number): Order[] {
  return orders
    .filter((order) => stageOf(order) === stage)
    .sort(
      (a, b) =>
        Number(a.status === 'delivering') - Number(b.status === 'delivering') ||
        waitedMinutes(b, now) - waitedMinutes(a, now),
    )
}

/** งานถัดไปที่ร้านทำได้เลย ทำกลุ่มเดิมต่อให้หมดก่อน */
export function nextToDo(orders: Order[], now: number, after?: Stage): Order | null {
  let stages = [...WORK_STAGES].sort((a, b) => Number(b === after) - Number(a === after))
  for (let stage of stages) {
    let order = ordersIn(stage, orders, now).find((candidate) => candidate.status !== 'delivering')
    if (order) return order
  }
  return null
}

export function mostLate(orders: Order[], now: number): Order | null {
  return (
    orders
      .filter((order) => isLate(order, now))
      .sort((a, b) => waitedMinutes(b, now) - waitedMinutes(a, now))[0] ?? null
  )
}
