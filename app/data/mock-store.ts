// ข้อมูลจำลองในหน่วยความจำ หายเมื่อเริ่มเซิร์ฟเวอร์ใหม่ ชื่อ เบอร์ และที่อยู่เป็นข้อมูลสมมติ

import { readFile } from 'node:fs/promises'

import {
  canChooseReceive,
  canSubmitSlip,
  describeReceive,
  nextStatus,
  undoStatus,
  type Order,
  type OrderEvent,
  type PrintFile,
  type Receive,
} from '../shared/order.ts'
import { DEFAULT_PRICES, formatBaht, quote, type PriceTable, type PrintJob } from '../shared/pricing.ts'
import type { ShopStore } from './store.ts'

export interface MockStore extends ShopStore {
  simulateOrder(): Promise<Order>
  simulateNewSlip(id: string): Promise<Order | null>
  reset(): Promise<void>
}

interface Draft {
  name: string
  phone: string
  receive: Receive | null
  files: Omit<PrintFile, 'id'>[]
  /** ยอดที่โอนมาไม่ครบ ใช้ลองกรณีสลิปไม่ผ่าน */
  underpaidBy?: number
}

export function createMockStore(): MockStore {
  let orders: Order[] = []
  let slipAmounts = new Map<string, number>()
  /** ไฟล์ที่ลูกค้าอัพโหลดจริง ออเดอร์ตัวอย่างไม่มี จึงใช้ไฟล์ที่สร้างขึ้นแทน */
  let uploads = new Map<string, File>()
  let prices: PriceTable
  let nextNumber: number
  let simulated: number

  function place(draft: Draft, at: Date): Order {
    let order: Order = {
      id: `PA-${nextNumber++}`,
      token: crypto.randomUUID(),
      createdAt: at.toISOString(),
      status: 'slip_review',
      customer: { name: draft.name, phone: draft.phone },
      receive: draft.receive,
      files: draft.files.map((file, index) => ({ ...file, id: `f${index + 1}` })),
      quote: quote(
        draft.files.flatMap((file) => file.jobs),
        prices,
        at,
      ),
      printed: [],
      events: [
        { at: at.toISOString(), type: 'ordered' },
        { at: new Date(at.getTime() + 60_000).toISOString(), type: 'slip_uploaded' },
      ],
    }
    if (draft.receive) {
      log(order, 'receive_chosen', describeReceive(draft.receive), new Date(at.getTime() + 60_000))
    }
    slipAmounts.set(order.id, order.quote.total - (draft.underpaidBy ?? 0))
    orders.unshift(order)
    return order
  }

  function log(order: Order, type: OrderEvent['type'], note?: string, at = new Date()) {
    order.events.push({ at: at.toISOString(), type, ...(note ? { note } : {}) })
  }

  function applyReview(
    order: Order,
    review: { approved: true } | { approved: false; reason: string },
    at?: Date,
  ) {
    order.status = review.approved ? 'printing' : 'slip_rejected'
    if (review.approved) log(order, 'slip_approved', undefined, at)
    else log(order, 'slip_rejected', review.reason, at)
  }

  function applyAdvance(order: Order, at?: Date) {
    let next = nextStatus(order)
    if (!next) return
    order.status = next
    log(
      order,
      next === 'ready' ? 'printed' : next === 'delivering' ? 'rider_called' : 'completed',
      undefined,
      at,
    )
  }

  function seed() {
    orders = []
    slipAmounts.clear()
    uploads.clear()
    prices = structuredClone(DEFAULT_PRICES)
    nextNumber = 1041
    simulated = 0

    let now = Date.now()
    let ago = (minutes: number) => new Date(now - minutes * 60_000)

    let done = place(DRAFTS.resume, ago(190))
    applyReview(done, { approved: true }, ago(186))
    applyAdvance(done, ago(180))
    applyAdvance(done, ago(150))

    let delivering = place(DRAFTS.menu, ago(95))
    applyReview(delivering, { approved: true }, ago(92))
    applyAdvance(delivering, ago(70))
    applyAdvance(delivering, ago(12))

    let ready = place(DRAFTS.report, ago(80))
    applyReview(ready, { approved: true }, ago(76))
    applyAdvance(ready, ago(40))

    let printing = place(DRAFTS.photos, ago(45))
    applyReview(printing, { approved: true }, ago(41))

    let rejected = place(DRAFTS.contract, ago(30))
    applyReview(rejected, { approved: false, reason: 'ภาพสลิปไม่ชัด' }, ago(26))

    place(DRAFTS.underpaid, ago(14))
    place(DRAFTS.lecture, ago(5))
  }

  seed()

  let find = (id: string) => orders.find((order) => order.id === id)

  let findByToken = (token: string) => orders.find((order) => order.token === token)

  return {
    async createOrder({ customer, files, quote, createdAt }) {
      let order: Order = {
        id: `PA-${nextNumber++}`,
        token: crypto.randomUUID(),
        createdAt: createdAt.toISOString(),
        status: 'awaiting_payment',
        customer,
        receive: null,
        files: files.map(({ file, pages, jobs }, index) => ({
          id: `f${index + 1}`,
          name: file.name,
          pages,
          jobs,
        })),
        quote,
        printed: [],
        events: [{ at: createdAt.toISOString(), type: 'ordered' }],
      }
      files.forEach(({ file }, index) => uploads.set(`${order.id}/f${index + 1}`, file))
      orders.unshift(order)
      return structuredClone(order)
    },
    async getOrderByToken(token) {
      return structuredClone(findByToken(token) ?? null)
    },
    async submitSlip(token, slip) {
      let order = findByToken(token)
      if (!order || !canSubmitSlip(order.status)) return null
      if (order.status === 'awaiting_payment') {
        // ร้านเพิ่งเห็นออเดอร์นี้ จึงขึ้นเป็นรายการล่าสุด
        orders = [order, ...orders.filter((other) => other !== order)]
      }
      order.status = 'slip_review'
      uploads.set(`${order.id}/slip`, slip)
      log(order, 'slip_uploaded')
      return structuredClone(order)
    },
    async chooseReceive(token, receive) {
      let order = findByToken(token)
      if (!order || !canChooseReceive(order.status)) return null
      order.receive = receive
      log(order, 'receive_chosen', describeReceive(receive))
      return structuredClone(order)
    },
    async listOrders() {
      return structuredClone(orders.filter((order) => order.status !== 'awaiting_payment'))
    },
    async getOrder(id) {
      return structuredClone(find(id) ?? null)
    },
    async reviewSlip(id, review) {
      let order = find(id)
      if (order?.status !== 'slip_review') return null
      applyReview(order, review)
      return structuredClone(order)
    },
    async advance(id, from) {
      let order = find(id)
      if (!order || order.status !== from || !nextStatus(order)) return null
      applyAdvance(order)
      return structuredClone(order)
    },
    async undo(id, eventAt) {
      let order = find(id)
      let previous = order && undoStatus(order)
      if (!order || !previous || order.events.at(-1)!.at !== eventAt) return null
      order.status = previous
      log(order, 'undone')
      return structuredClone(order)
    },
    async markPrinted(id, job, printed) {
      let order = find(id)
      if (order?.status !== 'printing') return null
      order.printed = order.printed.filter((other) => other !== job)
      if (printed) order.printed.push(job)
      return structuredClone(order)
    },
    async readFile(orderId, fileId) {
      let file = find(orderId)?.files.find((candidate) => candidate.id === fileId)
      if (!file) return null
      let uploaded = uploads.get(`${orderId}/${fileId}`)
      if (uploaded) return uploaded
      if (file.name.endsWith('.jpg')) {
        let photo = await readFile(new URL('./sample-photo.jpg', import.meta.url))
        return new File([new Uint8Array(photo)], file.name, { type: 'image/jpeg' })
      }
      return new File([samplePdf(orderId, file.pages)], file.name, { type: 'application/pdf' })
    },
    async readSlip(orderId) {
      let order = find(orderId)
      if (!order) return null
      let slip = uploads.get(`${orderId}/slip`)
      if (slip) return slip
      let uploaded = order.events.findLast((event) => event.type === 'slip_uploaded')!
      return new File([sampleSlip(slipAmounts.get(orderId)!, uploaded.at)], 'slip.svg', {
        type: 'image/svg+xml',
      })
    },
    async getPrices() {
      return structuredClone(prices)
    },
    async savePrices(next) {
      prices = structuredClone(next)
      return structuredClone(prices)
    },
    async simulateOrder() {
      let drafts = Object.values(DRAFTS)
      return structuredClone(place(drafts[simulated++ % drafts.length], new Date()))
    },
    async simulateNewSlip(id) {
      let order = find(id)
      if (order?.status !== 'slip_rejected') return null
      order.status = 'slip_review'
      slipAmounts.set(id, order.quote.total)
      uploads.delete(`${id}/slip`)
      log(order, 'slip_uploaded')
      return structuredClone(order)
    },
    async reset() {
      seed()
    },
  }
}

function pages(from: number, to: number, settings: Partial<PrintJob> = {}): PrintJob {
  return {
    pageRange: from === to ? `${from}` : `${from}-${to}`,
    pageCount: to - from + 1,
    paper: 'a4',
    color: 'bw',
    sides: 1,
    copies: 1,
    ...settings,
  }
}

const DRAFTS = {
  lecture: {
    name: 'มินตรา ใจดี',
    phone: '080-000-0001',
    receive: {
      method: 'grab',
      booking: 'shop',
      name: 'มินตรา ใจดี',
      phone: '080-000-0001',
      address: 'หอพักตัวอย่าง ห้อง 304 ซอยพหลโยธิน 40 กรุงเทพฯ',
      riderNote: 'ฝากไว้ที่ป้อมยามได้เลย',
    },
    files: [
      { name: 'สรุปบทเรียน-บท1-6.pdf', pages: 96, jobs: [pages(1, 96)] },
      { name: 'แบบฝึกหัด.pdf', pages: 15, jobs: [pages(1, 15)] },
    ],
  },
  underpaid: {
    name: 'ธีรภัทร สมมติ',
    phone: '080-000-0002',
    receive: { method: 'pickup' },
    files: [
      {
        name: 'พรีเซนต์งาน.pdf',
        pages: 24,
        jobs: [pages(1, 1, { color: 'color' }), pages(2, 24, { color: 'bw' })],
      },
    ],
    underpaidBy: 25,
  },
  contract: {
    name: 'กานต์ ทดลอง',
    phone: '080-000-0003',
    receive: null,
    files: [{ name: 'สัญญาเช่า.pdf', pages: 7, jobs: [pages(1, 7, { sides: 2, copies: 2 })] }],
  },
  photos: {
    name: 'ปวีณา ตัวอย่าง',
    phone: '080-000-0004',
    receive: {
      method: 'lineman',
      booking: 'shop',
      name: 'ปวีณา ตัวอย่าง',
      phone: '080-000-0004',
      address: 'บ้านเลขที่ 99/9 หมู่บ้านตัวอย่าง แขวงเสนานิคม กรุงเทพฯ',
      riderNote: '',
    },
    files: [
      { name: 'ทริปเชียงใหม่-01.jpg', pages: 1, jobs: [pages(1, 1, { paper: 'photo-4r', color: 'color', copies: 5 })] },
      { name: 'ทริปเชียงใหม่-02.jpg', pages: 1, jobs: [pages(1, 1, { paper: 'photo-a4', color: 'color', copies: 1 })] },
    ],
  },
  report: {
    name: 'ณัฐวุฒิ จำลอง',
    phone: '080-000-0005',
    receive: {
      method: 'lineman',
      booking: 'shop',
      name: 'ณัฐวุฒิ จำลอง',
      phone: '080-000-0005',
      address: 'อาคารตัวอย่าง ชั้น 12 ถนนพหลโยธิน กรุงเทพฯ',
      riderNote: 'โทรหาก่อนถึง 5 นาที',
    },
    files: [
      { name: 'รายงานประจำปี.pdf', pages: 52, jobs: [pages(1, 52, { color: 'color' })] },
    ],
  },
  menu: {
    name: 'ร้านกาแฟสมมติ',
    phone: '080-000-0006',
    receive: {
      method: 'grab',
      booking: 'shop',
      name: 'ร้านกาแฟสมมติ',
      phone: '080-000-0006',
      address: 'ร้านกาแฟสมมติ ซอยลาดพร้าว 1 กรุงเทพฯ',
      riderNote: '',
    },
    files: [
      {
        name: 'เมนูใหม่.pdf',
        pages: 2,
        jobs: [pages(1, 2, { paper: 'a5', color: 'color', sides: 2, copies: 30 })],
      },
    ],
  },
  resume: {
    name: 'ศิริพร ทดสอบ',
    phone: '080-000-0007',
    receive: { method: 'pickup' },
    files: [{ name: 'resume.pdf', pages: 2, jobs: [pages(1, 2, { color: 'color', copies: 5 })] }],
  },
} satisfies Record<string, Draft>

/** PDF ที่เปิดได้จริงและมีจำนวนหน้าตรงกับออเดอร์ */
function samplePdf(orderId: string, pageCount: number): string {
  let objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pageCount} /Kids [${Array.from({ length: pageCount }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (let page = 1; page <= pageCount; page++) {
    let text = `BT /F1 28 Tf 72 740 Td (Sample file ${orderId}) Tj 0 -40 Td (Page ${page} of ${pageCount}) Tj ET`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${3 + page * 2} 0 R >>`,
      `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    )
  }

  let pdf = '%PDF-1.4\n'
  let offsets = objects.map((body, index) => {
    let offset = pdf.length
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  let xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  return `${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
}

function sampleSlip(amount: number, at: string): string {
  let when = new Date(at).toLocaleString('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 380" font-family="Tahoma, sans-serif" text-anchor="middle">
<rect width="300" height="380" fill="#eef4f1"/>
<rect x="16" y="16" width="268" height="348" rx="12" fill="#fff"/>
<circle cx="150" cy="66" r="24" fill="#1f9d61"/>
<path d="M139 66l8 8 15-16" fill="none" stroke="#fff" stroke-width="4"/>
<text x="150" y="120" font-size="18" font-weight="700" fill="#1c1c1c">โอนเงินสำเร็จ</text>
<text x="150" y="142" font-size="12" fill="#666">${when}</text>
<path d="M36 162h228" stroke="#ddd"/>
<text x="150" y="192" font-size="13" fill="#666">จำนวนเงิน</text>
<text x="150" y="228" font-size="30" font-weight="700" fill="#1c1c1c">${formatBaht(amount)} บาท</text>
<path d="M36 252h228" stroke="#ddd"/>
<text x="150" y="282" font-size="13" fill="#666">ไปยังบัญชีร้าน (ข้อมูลสมมติ)</text>
<text x="150" y="336" font-size="20" font-weight="700" fill="#c9302c" opacity=".55">สลิปตัวอย่าง</text>
</svg>`
}
