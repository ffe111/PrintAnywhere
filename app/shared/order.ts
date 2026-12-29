// รูปแบบข้อมูลออเดอร์ที่หน้าเว็บและหลังบ้านใช้ร่วมกัน

import type { Paper, PrintJob, Quote } from './pricing.ts'
import { isPhoto } from './sheets.ts'

export const MAX_FILES = 50
export const MAX_FILE_MB = 50
export const MAX_ORDER_MB = 300
export const MAX_SLIP_MB = 10
export const MAX_COPIES = 999

export type OrderStatus =
  /** ยังไม่แนบสลิป ร้านเห็นเมื่อลูกค้าเลือกวิธีรับหรือขอส่วนลดแล้ว */
  | 'awaiting_payment'
  | 'slip_review'
  | 'slip_rejected'
  | 'printing'
  | 'ready'
  | 'delivering'
  | 'done'

/** null คือไม่ได้ขอส่วนลด ร้านตอบได้จนกว่าลูกค้าจะแนบสลิป */
export type Discount = 'requested' | 'agreed' | 'declined' | null

export type RiderApp = 'lineman' | 'grab'

export type Receive =
  | { method: 'pickup' }
  /** ลูกค้าเรียกไรเดอร์มารับที่ร้านเอง */
  | { method: RiderApp; booking: 'customer' }
  /** ร้านเรียกไรเดอร์ไปส่งให้ */
  | {
      method: RiderApp
      booking: 'shop'
      name: string
      phone: string
      address: string
      riderNote?: string
    }

export interface PrintFile {
  id: string
  name: string
  pages: number
  /** ไฟล์เดียวมีหลายรายการได้ เมื่อลูกค้าตั้งค่าทีละใบ */
  jobs: PrintJob[]
  /** ลูกค้าขอให้เย็บมุมทีละชุด */
  staple?: boolean
  purgedAt?: string
}

export interface OrderEvent {
  at: string
  type:
    | 'ordered'
    | 'discount_requested'
    | 'discount_agreed'
    | 'discount_declined'
    /** ลูกค้าไม่รอ จ่ายราคาปกติ */
    | 'discount_cancelled'
    | 'slip_uploaded'
    | 'slip_approved'
    | 'slip_rejected'
    | 'receive_chosen'
    | 'printed'
    | 'rider_called'
    | 'completed'
    /** แอดมินย้อนขั้นล่าสุด */
    | 'undone'
  /** เหตุผลเมื่อสลิปไม่ผ่าน วิธีรับที่ลูกค้าเลือก หรือยอดที่ตกลงกัน */
  note?: string
}

export interface Order {
  id: string
  /** รหัสในลิงก์ติดตาม ใครมีลิงก์ก็เปิดออเดอร์ได้ จึงต้องเดาไม่ได้ */
  token: string
  createdAt: string
  status: OrderStatus
  customer: { name: string; phone: string }
  /** null จนกว่าลูกค้าจะเลือก ต้องเลือกก่อนจ่ายเงิน */
  receive: Receive | null
  files: PrintFile[]
  /** ราคา ณ เวลาที่สั่ง ไม่เปลี่ยนตามการแก้ราคาภายหลัง */
  quote: Quote
  discount: Discount
  events: OrderEvent[]
  /** รายการพิมพ์ที่ปริ้นแล้ว ใช้ค่าจาก jobKey() */
  printed: string[]
}

export function jobKey(fileId: string, jobIndex: number): string {
  return `${fileId}:${jobIndex}`
}

export const RECEIVE_LABELS: Record<Receive['method'], string> = {
  pickup: 'รับหน้าร้าน',
  lineman: 'LINE MAN',
  grab: 'Grab',
}

export const PAPER_LABELS: Record<Paper, string> = {
  a4: 'A4',
  a5: 'A5',
  'photo-4r': 'โฟโต้ 4R',
  'photo-a4': 'โฟโต้ A4',
}

/** ลูกค้าเลือกหรือเปลี่ยนวิธีรับได้จนกว่าร้านจะส่งมอบงาน */
export function canChooseReceive(status: OrderStatus): boolean {
  return ['awaiting_payment', 'slip_review', 'slip_rejected', 'printing', 'ready'].includes(status)
}

export function canSubmitSlip(status: OrderStatus): boolean {
  return status === 'awaiting_payment' || status === 'slip_rejected'
}

/** ต้องเลือกวิธีรับก่อน จึงจะจ่ายเงินได้ */
export function needsReceive(order: Order): boolean {
  return canSubmitSlip(order.status) && !order.receive
}

/** ถึงขั้นสแกน QR และแนบสลิปแล้ว */
export function canPay(order: Order): boolean {
  return (
    canSubmitSlip(order.status) &&
    !needsReceive(order) &&
    !isPricePending(order) &&
    !isOrderExpired(order)
  )
}

/** รอร้านตอบเรื่องราคา ลูกค้ายังไม่ต้องจ่าย */
export function isPricePending(order: Order): boolean {
  return order.status === 'awaiting_payment' && order.discount === 'requested'
}

export function isOrderExpired(order: Order): boolean {
  return order.status === 'awaiting_payment' && order.files.some((file) => Boolean(file.purgedAt))
}

export function describeJob(job: PrintJob): string {
  let photo = isPhoto(job.paper)
  return [
    PAPER_LABELS[job.paper],
    describeBorder(job.borderless),
    !photo && (job.color === 'bw' ? 'ขาวดำ' : 'สี'),
    !photo && (job.sides === 1 ? 'หน้าเดียว' : 'หน้า-หลัง'),
    `${job.copies}\u00a0ชุด`,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function describeBorder(borderless: boolean | undefined): string {
  return borderless === undefined ? '' : borderless ? 'ไม่มีขอบ' : 'มีขอบ'
}

export function describeReceive(receive: Receive): string {
  let label = RECEIVE_LABELS[receive.method]
  if (receive.method === 'pickup') return label
  return `${label} (${receive.booking === 'shop' ? 'ร้านเรียกให้' : 'ลูกค้าเรียกเอง'})`
}

/** สถานะถัดไปเมื่อแอดมินกดทำงานเสร็จ ขั้นตรวจสลิปแยกต่างหาก */
export function nextStatus(order: Order): OrderStatus | null {
  switch (order.status) {
    case 'printing':
      return 'ready'
    case 'ready':
      if (!order.receive) return null
      // ร้านติดตามได้เฉพาะไรเดอร์ที่ร้านเรียกเอง
      return order.receive.method !== 'pickup' && order.receive.booking === 'shop'
        ? 'delivering'
        : 'done'
    case 'delivering':
      return 'done'
    default:
      return null
  }
}

/**
 * สถานะที่จะกลับไปเมื่อย้อนการกระทำล่าสุดของร้าน
 * คืน null ถ้าเหตุการณ์ล่าสุดไม่ใช่ของร้าน เช่นลูกค้าแนบสลิปใหม่มาแล้ว
 */
export function undoStatus(order: Order): OrderStatus | null {
  switch (order.events.at(-1)?.type) {
    case 'slip_approved':
    case 'slip_rejected':
      return 'slip_review'
    case 'printed':
      return 'printing'
    case 'rider_called':
      return 'ready'
    case 'completed':
      return order.receive && order.receive.method !== 'pickup' && order.receive.booking === 'shop'
        ? 'delivering'
        : 'ready'
    default:
      return null
  }
}
