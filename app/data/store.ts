import type { Order, OrderStatus, Receive } from '../shared/order.ts'
import type { PriceTable, PrintJob, Quote } from '../shared/pricing.ts'
import { createMockStore } from './mock-store.ts'

export interface NewOrder {
  customer: Order['customer']
  files: { file: File; pages: number; jobs: PrintJob[] }[]
  quote: Quote
  createdAt: Date
}

/** ทุกอย่างที่หน้าเว็บต้องใช้จากหลังบ้าน */
export interface ShopStore {
  /** สร้างออเดอร์ที่รอชำระเงิน พร้อมเลขออเดอร์และรหัสลิงก์ติดตาม */
  createOrder(order: NewOrder): Promise<Order>
  getOrderByToken(token: string): Promise<Order | null>
  /** คืน null ถ้าสถานะปัจจุบันรับสลิปไม่ได้ */
  submitSlip(token: string, slip: File): Promise<Order | null>
  /** คืน null ถ้าเลยขั้นที่เลือกวิธีรับได้แล้ว */
  chooseReceive(token: string, receive: Receive): Promise<Order | null>

  /** ออเดอร์ที่แนบสลิปแล้ว ใหม่สุดก่อน */
  listOrders(): Promise<Order[]>
  getOrder(id: string): Promise<Order | null>
  /** คืน null ถ้าออเดอร์ไม่ได้อยู่ในขั้นรอตรวจสลิปแล้ว */
  reviewSlip(id: string, review: { approved: true } | { approved: false; reason: string }): Promise<Order | null>
  /** เลื่อนไปสถานะถัดไป คืน null ถ้าสถานะปัจจุบันไม่ตรงกับ from */
  advance(id: string, from: OrderStatus): Promise<Order | null>
  /** ย้อนการกระทำล่าสุดของร้าน คืน null ถ้ามีเหตุการณ์ใหม่กว่า eventAt แล้ว */
  undo(id: string, eventAt: string): Promise<Order | null>
  /** จำว่ารายการพิมพ์ (jobKey) ปริ้นแล้วหรือยัง คืน null ถ้าไม่ได้อยู่ในขั้นปริ้น */
  markPrinted(id: string, job: string, printed: boolean): Promise<Order | null>
  /** ไฟล์งานของลูกค้า */
  readFile(orderId: string, fileId: string): Promise<File | null>
  /** ภาพสลิปล่าสุด */
  readSlip(orderId: string): Promise<File | null>
  getPrices(): Promise<PriceTable>
  savePrices(prices: PriceTable): Promise<PriceTable>
}

// ต่อหลังบ้านจริง: เปลี่ยนบรรทัดนี้เป็นตัวที่ implement ShopStore
export const mockStore = createMockStore()
export const store: ShopStore = mockStore
