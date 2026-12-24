// เชื่อมปุ่มสั่งปริ้นหลายจุดในหน้าเข้ากับ modal เดียว

export const orderEvents = new EventTarget()

let started = false

export function openOrder() {
  orderEvents.dispatchEvent(new Event('open'))
}

/** ลูกค้ามีไฟล์ค้างอยู่ใน modal หรือไม่ */
export function isOrderStarted() {
  return started
}

export function setOrderStarted(value: boolean) {
  if (value === started) return
  started = value
  orderEvents.dispatchEvent(new Event('change'))
}
