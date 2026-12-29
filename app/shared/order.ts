// รูปแบบข้อมูลออเดอร์ที่หน้าเว็บและหลังบ้านใช้ร่วมกัน

import { isIdPhoto, photocopiedSheets, printedSheets, sheetCount, type IdPhoto, type Paper, type PrintJob, type Quote } from './pricing.ts'
import { isPhoto } from './sheets.ts'

export const MAX_FILES = 50
export const MAX_FILE_MB = 50
export const MAX_ORDER_MB = 300
export const MAX_SLIP_MB = 10
export const MAX_COPIES = 999
/** ต่อหนึ่งรูป เป็นโหลเต็มที่ไม่เกิน MAX_COPIES */
export const MAX_ID_PHOTOS = 996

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
      /** ค่าส่งจ่ายใคร ไม่มีค่าคือจ่ายไรเดอร์ */
      payVia?: 'rider' | 'shop'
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
    /** ร้านแจ้งค่าส่งที่จ่ายรวมกับร้าน */
    | 'delivery_quoted'
    | 'slip_uploaded'
    | 'slip_approved'
    | 'slip_rejected'
    | 'receive_chosen'
    | 'printed'
    | 'rider_called'
    | 'completed'
    | 'receipt_issued'
    | 'receipt_cancelled'
    /** แอดมินย้อนขั้นล่าสุด */
    | 'undone'
  /** เหตุผลเมื่อสลิปไม่ผ่าน วิธีรับที่ลูกค้าเลือก ยอดที่ตกลงกัน หรือเลขที่ใบเสร็จ */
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
  /** ขั้นที่ทำแล้ว ใช้ค่าจาก workSteps() */
  printed: string[]
  /** ใบเสร็จที่ใช้อยู่ ใบที่ยกเลิกแล้วดูได้จาก events */
  receipt: Receipt | null
}

/** ข้อมูล ณ ตอนออกใบเสร็จ ไม่เปลี่ยนตามการตั้งค่าภายหลัง */
export interface Receipt extends ReceiptSettings {
  number: string
  issuedAt: string
  buyerName: string
  buyerAddress: string
  /** แสดงค่าส่งที่จ่ายรวมกับร้าน */
  withDelivery: boolean
}

/** ช่องที่เว้นว่างจะเป็นเส้นให้เขียนเติมในใบเสร็จ */
export interface ReceiptSettings {
  taxId: string
  bank: string
  receiver: string
}

export interface WorkStep {
  key: string
  kind: 'print' | 'copy' | 'laminate'
  job: PrintJob
  sheets: number
}

/** ขั้นที่ร้านต้องทำของไฟล์ เรียงตามลำดับ: ปริ้น แล้วถ่ายต่อ แล้วเคลือบ */
export function workSteps(file: PrintFile): WorkStep[] {
  return file.jobs.flatMap((job, index) => {
    let key = `${file.id}:${index}`
    let steps: WorkStep[] = [{ key, kind: 'print', job, sheets: printedSheets(job) }]
    if (job.photocopies) {
      steps.push({ key: `${key}:copy`, kind: 'copy', job, sheets: photocopiedSheets(job) })
    }
    if (job.laminate) {
      steps.push({ key: `${key}:laminate`, kind: 'laminate', job, sheets: sheetCount(job) })
    }
    return steps
  })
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
  'id-1': 'รูปติดบัตร 1 นิ้ว',
  'id-1-5': 'รูปติดบัตร 1.5 นิ้ว',
  'id-2': 'รูปติดบัตร 2 นิ้ว',
}

/** กว้าง x สูง ที่ร้านตัดจริง เป็นมิลลิเมตร */
export const ID_PHOTO_MM: Record<IdPhoto, [width: number, height: number]> = {
  'id-1': [28, 34],
  'id-1-5': [30, 40],
  'id-2': [40, 55],
}

/** เช่น "2.8 x 3.4 ซม." */
export function idPhotoSize(id: IdPhoto): string {
  return `${ID_PHOTO_MM[id].map((mm) => mm / 10).join(' x ')} ซม.`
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

export function paysShopForDelivery(receive: Receive | null): boolean {
  return (
    receive !== null &&
    receive.method !== 'pickup' &&
    receive.booking === 'shop' &&
    receive.payVia === 'shop'
  )
}

/** ลูกค้าจ่ายค่าส่งรวมกับร้าน แต่ร้านยังไม่ได้แจ้งค่าส่ง */
export function needsDeliveryFee(order: Order): boolean {
  return (
    order.status === 'awaiting_payment' &&
    paysShopForDelivery(order.receive) &&
    !order.quote.delivery
  )
}

/** รอร้านตอบเรื่องราคาหรือค่าส่ง ลูกค้ายังไม่ต้องจ่าย */
export function isPricePending(order: Order): boolean {
  return (
    order.status === 'awaiting_payment' &&
    (order.discount === 'requested' || needsDeliveryFee(order))
  )
}

/** สลิปผ่านแล้ว จึงออกใบเสร็จได้ */
export function isPaid(order: Order): boolean {
  return ['printing', 'ready', 'delivering', 'done'].includes(order.status)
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
    isIdPhoto(job.paper) ? `${job.copies}\u00a0รูป` : describeCopies(job.copies, job.photocopies),
    job.laminate && 'เคลือบ',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function describeCopies(copies: number, photocopies = 0): string {
  return photocopies > 0
    ? `ปริ้น\u00a0${copies} + ถ่าย\u00a0${photocopies}\u00a0ชุด`
    : `${copies}\u00a0ชุด`
}

export function describeBorder(borderless: boolean | undefined): string {
  return borderless === undefined ? '' : borderless ? 'ไม่มีขอบ' : 'มีขอบ'
}

export function describeReceive(receive: Receive): string {
  let label = RECEIVE_LABELS[receive.method]
  if (receive.method === 'pickup') return label
  let caller = receive.booking === 'shop' ? 'ร้านเรียกให้' : 'ลูกค้าเรียกเอง'
  return `${label} (${caller})${paysShopForDelivery(receive) ? ' จ่ายค่าส่งรวมกับร้าน' : ''}`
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
