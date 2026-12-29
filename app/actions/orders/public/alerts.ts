// แจ้งลูกค้าเมื่อสถานะออเดอร์เปลี่ยน ทำงานเฉพาะตอนที่หน้าออเดอร์ยังเปิดอยู่

import { needsDeliveryFee, type Order } from '../../../shared/order.ts'
import { isSoundOn, playChime, toggleSound } from '../../public/sound.ts'

export type AlertMode = 'off' | 'notification' | 'sound'

/** iPhone และหน้า HTTP ไม่มี Notification จึงเหลือแค่เสียง */
export function canNotify(): boolean {
  return 'Notification' in window && window.isSecureContext
}

export function currentMode(): AlertMode {
  if (canNotify() && Notification.permission === 'granted') return 'notification'
  return isSoundOn() ? 'sound' : 'off'
}

/** ต้องเรียกจากการกดปุ่ม เบราว์เซอร์จึงจะยอมให้เปิดเสียงและขออนุญาต */
export async function enableAlerts(): Promise<void> {
  if (!isSoundOn()) toggleSound()
  if (!canNotify()) return
  if ((await Notification.requestPermission()) === 'granted') {
    await navigator.serviceWorker?.register('/sw.js').catch(() => {})
  }
}

/** เรื่องที่ลูกค้ารออยู่ ไม่รวมสิ่งที่ลูกค้าเพิ่งทำเอง */
export function isNewsForCustomer(before: Order, after: Order): boolean {
  if (before.discount === 'requested' && (after.discount === 'agreed' || after.discount === 'declined')) {
    return true
  }
  if (needsDeliveryFee(before) && after.quote.delivery) return true
  return (
    before.status !== after.status && ['slip_rejected', 'ready', 'delivering'].includes(after.status)
  )
}

export async function alertCustomer(orderId: string, title: string, body = ''): Promise<void> {
  playChime()
  if (!document.hidden) return

  let pageTitle = document.title
  document.title = `(1) ${title}`
  document.addEventListener('visibilitychange', () => (document.title = pageTitle), { once: true })

  if (!canNotify() || Notification.permission !== 'granted') return
  let options = { body, tag: orderId, icon: '/logo.png', data: location.href }
  // Chrome บน Android แจ้งเตือนได้ผ่าน service worker เท่านั้น
  let worker = await navigator.serviceWorker?.getRegistration()
  if (worker?.active) await worker.showNotification(title, options)
  else new Notification(title, options).onclick = () => window.focus()
}
