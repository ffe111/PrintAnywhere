// แทน app/actions/public/api.ts: เก็บออเดอร์เดียวไว้ในเบราว์เซอร์ และให้สถานะเดินเองเหมือนมีร้านทำงานอยู่

import { describeReceive, needsDeliveryFee, nextStatus, type Order, type OrderEvent, type Receive } from '../app/shared/order.ts'
import { DEFAULT_PRICES, quote } from '../app/shared/pricing.ts'
import { toJobs, type PageSettings } from '../app/shared/sheets.ts'

const STORAGE_KEY = 'print-anywhere-demo-order'
const STEP_MS = 8000

export function loadOrder(): Order | null {
  let saved = localStorage.getItem(STORAGE_KEY)
  return saved ? JSON.parse(saved) : null
}

function saveOrder(order: Order): Order {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(order))
  return order
}

function log(order: Order, type: OrderEvent['type'], note?: string) {
  order.events.push({ at: new Date().toISOString(), type, ...(note ? { note } : {}) })
}

/** หน้าออเดอร์เรียกเป็นระยะเพื่อดูสถานะ และเรียกเมื่อเลือกวิธีรับ */
export async function callApi<T>(
  href: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  let order = loadOrder()
  if (!order) throw new Error('ไม่พบออเดอร์นี้')

  if (init.method === 'PUT' && href.endsWith('/discount')) {
    order.discount = (init.body as { requested: boolean }).requested ? 'requested' : null
    log(order, order.discount ? 'discount_requested' : 'discount_cancelled')
    return saveOrder(order) as T
  }

  if (init.method === 'PUT') {
    let form = init.body as Record<string, string>
    order.receive = (
      form.method !== 'pickup' && form.booking === 'shop'
        ? { ...form, address: form.address.trim(), riderNote: form.riderNote.trim() }
        : form.method === 'pickup'
          ? { method: 'pickup' }
          : { method: form.method, booking: 'customer' }
    ) as Receive
    log(order, 'receive_chosen', describeReceive(order.receive))
    return saveOrder(order) as T
  }

  let waited = Date.now() - Date.parse(order.events.at(-1)!.at)
  if (waited < STEP_MS) return order as T
  let next = nextStatus(order)
  if (order.discount === 'requested') {
    // ร้านสมมติลดให้ 10%
    let total = Math.floor(order.quote.total * 0.9)
    order.quote.discount = order.quote.total - total
    order.quote.total = total
    order.discount = 'agreed'
    log(order, 'discount_agreed', String(total))
  } else if (needsDeliveryFee(order)) {
    order.quote.delivery = 45
    order.quote.total += 45
    log(order, 'delivery_quoted', '45')
  } else if (order.status === 'slip_review') {
    order.status = 'printing'
    log(order, 'slip_approved')
  } else if (next) {
    order.status = next
    log(order, next === 'ready' ? 'printed' : next === 'delivering' ? 'rider_called' : 'completed')
  }
  return saveOrder(order) as T
}

export async function uploadForm<T>(
  href: string,
  form: FormData,
  onProgress: (percent: number) => void,
): Promise<T> {
  for (let percent = 0; percent <= 100; percent += 4) {
    onProgress(percent)
    await new Promise((resolve) => setTimeout(resolve, 60))
  }

  if (href.endsWith('/slip')) {
    let order = loadOrder()!
    order.status = 'slip_review'
    log(order, 'slip_uploaded')
    return saveOrder(order) as T
  }

  let settings: PageSettings[][] = JSON.parse(String(form.get('settings')))
  let staple: boolean[] = JSON.parse(String(form.get('staple')))
  let createdAt = new Date()
  let files = (form.getAll('files') as File[]).map((file, index) => ({
    id: `f${index + 1}`,
    name: file.name,
    pages: settings[index].length,
    jobs: toJobs(settings[index]),
    staple: staple[index],
  }))
  saveOrder({
    id: 'PA-ตัวอย่าง',
    token: 'demo',
    createdAt: createdAt.toISOString(),
    status: 'awaiting_payment',
    customer: { name: String(form.get('name')), phone: String(form.get('phone')) },
    receive: null,
    discount: form.get('askDiscount') === 'true' ? 'requested' : null,
    printed: [],
    receipt: null,
    files,
    quote: quote(files.flatMap((file) => file.jobs), DEFAULT_PRICES, createdAt),
    events: [
      { at: createdAt.toISOString(), type: 'ordered' },
      ...(form.get('askDiscount') === 'true'
        ? [{ at: createdAt.toISOString(), type: 'discount_requested' as const }]
        : []),
    ],
  })
  return { token: 'demo' } as T
}
