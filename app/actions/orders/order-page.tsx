import type { Handle } from 'remix/component'

import { routes } from '../../routes.ts'
import type { Order } from '../../shared/order.ts'
import { SHOP } from '../../shared/shop.ts'
import { Document } from '../document.tsx'
import { ChatButton, SiteHeader } from '../site-header.tsx'
import { OrderTracker } from './public/order-tracker.tsx'

const STYLES = (
  <>
    <link rel="stylesheet" href="/customer.css" />
    <link rel="stylesheet" href="/order-page.css" />
  </>
)

/** หน้าเดียวตั้งแต่จ่ายเงินจนรับงาน ลิงก์ของหน้านี้คือลิงก์ติดตามออเดอร์ */
export function OrderPage(
  handle: Handle<{
    order: Order
    nightMinimum: number
    /** null คือยังไม่ได้ตั้ง QR จริง */
    payment: { name: string } | null
    receipts?: boolean
  }>,
) {
  return () => {
    let { order, nightMinimum, payment, receipts = true } = handle.props
    return (
      <Document title={`ออเดอร์ ${order.id} | ${SHOP.name}`} head={STYLES}>
        <SiteHeader />
        <OrderTracker
          initialOrder={order}
          nightMinimum={nightMinimum}
          payment={payment}
          receipts={receipts}
          now={new Date().toISOString()}
        />
        <ChatButton />
      </Document>
    )
  }
}

export function OrderNotFoundPage() {
  return () => (
    <Document title={`ไม่พบออเดอร์ | ${SHOP.name}`} head={STYLES}>
      <SiteHeader />
      <main class="track-missing">
        <h1>ไม่พบออเดอร์นี้</h1>
        <p>ตรวจว่าคัดลอกลิงก์มาครบ หรือแชทถามร้านพร้อมบอกเบอร์โทรที่ใช้สั่ง</p>
        <a class="button primary" href={routes.home.href()}>
          กลับหน้าแรก
        </a>
      </main>
      <ChatButton />
    </Document>
  )
}
