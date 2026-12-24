// รูปแบบข้อมูลออเดอร์ที่หน้าเว็บและหลังบ้านใช้ร่วมกัน

import type { PrintJob, Quote } from './pricing.ts'

export type OrderStatus =
  | 'slip_review'
  | 'slip_rejected'
  | 'printing'
  | 'ready'
  | 'delivering'
  | 'done'

export type Receive =
  | { method: 'pickup' }
  | { method: 'lineman' | 'grab'; address: string; mapUrl: string; riderNote: string }

export interface PrintFile {
  id: string
  name: string
  pages: number
  /** ไฟล์เดียวมีหลายรายการได้ เมื่อลูกค้าตั้งค่าทีละใบ */
  jobs: PrintJob[]
}

export interface OrderEvent {
  at: string
  type:
    | 'ordered'
    | 'slip_uploaded'
    | 'slip_approved'
    | 'slip_rejected'
    | 'printed'
    | 'rider_called'
    | 'completed'
  /** เหตุผล เมื่อสลิปไม่ผ่าน */
  note?: string
}

export interface Order {
  id: string
  createdAt: string
  status: OrderStatus
  customer: { name: string; phone: string }
  receive: Receive
  files: PrintFile[]
  /** ราคา ณ เวลาที่สั่ง ไม่เปลี่ยนตามการแก้ราคาภายหลัง */
  quote: Quote
  events: OrderEvent[]
}

export const RECEIVE_LABELS: Record<Receive['method'], string> = {
  pickup: 'รับหน้าร้าน',
  lineman: 'LINE MAN',
  grab: 'Grab',
}

/** สถานะถัดไปเมื่อแอดมินกดทำงานเสร็จ ขั้นตรวจสลิปแยกต่างหาก */
export function nextStatus(order: Order): OrderStatus | null {
  switch (order.status) {
    case 'printing':
      return 'ready'
    case 'ready':
      return order.receive.method === 'pickup' ? 'done' : 'delivering'
    case 'delivering':
      return 'done'
    default:
      return null
  }
}
