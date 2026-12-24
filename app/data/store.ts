import type { Order, OrderStatus } from '../shared/order.ts'
import type { PriceTable } from '../shared/pricing.ts'
import { createMockStore } from './mock-store.ts'

/** ทุกอย่างที่หน้าแอดมินต้องใช้จากหลังบ้าน */
export interface ShopStore {
  /** ใหม่สุดก่อน */
  listOrders(): Promise<Order[]>
  getOrder(id: string): Promise<Order | null>
  /** คืน null ถ้าออเดอร์ไม่ได้อยู่ในขั้นรอตรวจสลิปแล้ว */
  reviewSlip(id: string, review: { approved: true } | { approved: false; reason: string }): Promise<Order | null>
  /** เลื่อนไปสถานะถัดไป คืน null ถ้าสถานะปัจจุบันไม่ตรงกับ from */
  advance(id: string, from: OrderStatus): Promise<Order | null>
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
