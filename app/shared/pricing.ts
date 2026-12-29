// สูตรราคาที่หน้าเว็บและเซิร์ฟเวอร์ใช้ร่วมกัน กติกาอยู่ใน requirement/pricing.md

export type Paper = 'a4' | 'a5' | 'photo-a4' | 'photo-4r'
export type Color = 'bw' | 'color'

export interface PrintJob {
  /** ช่วงหน้าในไฟล์ เช่น "1-10" */
  pageRange: string
  pageCount: number
  paper: Paper
  color: Color
  sides: 1 | 2
  copies: number
  /** มีเฉพาะโฟโต้ A4 ออเดอร์ก่อนมีตัวเลือกนี้จะไม่มีค่า */
  borderless?: boolean
}

export const RATE_LABELS = {
  'a4-bw-single': 'A4 ขาวดำ',
  'a4-bw-double': 'A4 ขาวดำ หน้า-หลัง',
  'a4-color-single': 'A4 สี',
  'a4-color-double': 'A4 สี หน้า-หลัง',
  'a5-bw-single': 'A5 ขาวดำ',
  'a5-bw-double': 'A5 ขาวดำ หน้า-หลัง',
  'a5-color-single': 'A5 สี',
  'a5-color-double': 'A5 สี หน้า-หลัง',
  'photo-4r': 'โฟโต้ 4R (4x6 นิ้ว)',
  'photo-a4': 'โฟโต้ A4',
}
export type RateKey = keyof typeof RATE_LABELS
export const RATE_KEYS = Object.keys(RATE_LABELS) as RateKey[]

export interface BulkTier {
  /** จำนวนใบขั้นต่ำของช่วงนี้ */
  from: number
  price: number
}

export interface PriceTable {
  /** บาทต่อแผ่น */
  rates: Record<RateKey, number>
  /** โปรโมชัน A4 หน้าเดียว เรียงจากน้อยไปมาก */
  a4Bulk: Record<Color, BulkTier[]>
  /** ค่าปริ้นขั้นต่ำช่วง 21:00 - 7:00 น. */
  nightMinimum: number
}

export const DEFAULT_PRICES: PriceTable = {
  rates: {
    'a4-bw-single': 5,
    'a4-bw-double': 8,
    'a4-color-single': 10,
    'a4-color-double': 15,
    'a5-bw-single': 3,
    'a5-bw-double': 4,
    'a5-color-single': 5,
    'a5-color-double': 6,
    'photo-4r': 10,
    'photo-a4': 20,
  },
  a4Bulk: {
    bw: [
      { from: 41, price: 4 },
      { from: 71, price: 3.5 },
      { from: 111, price: 3 },
    ],
    color: [
      { from: 21, price: 9 },
      { from: 31, price: 8 },
      { from: 51, price: 7 },
    ],
  },
  nightMinimum: 20,
}

export interface QuoteLine {
  rate: RateKey
  sheets: number
  unitPrice: number
  amount: number
}

export interface Quote {
  lines: QuoteLine[]
  /** ส่วนที่เพิ่มให้ถึงขั้นต่ำช่วงกลางคืน */
  minimumTopUp: number
  /** ส่วนที่ร้านลดให้ หักออกจาก total แล้ว */
  discount?: number
  total: number
}

export function sheetCount(job: PrintJob): number {
  return Math.ceil(job.pageCount / job.sides) * job.copies
}

/** คิดราคาทั้งออเดอร์พร้อมกัน เพราะโปรโมชันนับจำนวนรวมทุกไฟล์ */
export function quote(jobs: PrintJob[], prices: PriceTable, placedAt: Date): Quote {
  let sheets = new Map<RateKey, number>()
  let add = (rate: RateKey, count: number) => {
    if (count > 0) sheets.set(rate, (sheets.get(rate) ?? 0) + count)
  }

  for (let job of jobs) {
    if (job.paper === 'photo-a4' || job.paper === 'photo-4r') {
      add(job.paper, sheetCount(job))
    } else if (job.sides === 1) {
      add(`${job.paper}-${job.color}-single`, sheetCount(job))
    } else {
      // จำนวนหน้าเป็นเลขคี่: แผ่นสุดท้ายพิมพ์ด้านเดียว จึงนับเป็นงานหน้าเดียว
      add(`${job.paper}-${job.color}-double`, Math.floor(job.pageCount / 2) * job.copies)
      add(`${job.paper}-${job.color}-single`, (job.pageCount % 2) * job.copies)
    }
  }

  let lines = RATE_KEYS.filter((rate) => sheets.has(rate)).map((rate) => {
    let count = sheets.get(rate)!
    let unitPrice = unitPriceFor(rate, count, prices)
    return { rate, sheets: count, unitPrice, amount: roundBaht(count * unitPrice) }
  })
  let subtotal = roundBaht(lines.reduce((sum, line) => sum + line.amount, 0))
  let total =
    subtotal > 0 && isNight(placedAt) ? Math.max(subtotal, prices.nightMinimum) : subtotal

  return { lines, minimumTopUp: roundBaht(total - subtotal), total }
}

function unitPriceFor(rate: RateKey, count: number, prices: PriceTable): number {
  let tiers =
    rate === 'a4-bw-single'
      ? prices.a4Bulk.bw
      : rate === 'a4-color-single'
        ? prices.a4Bulk.color
        : []
  return tiers.findLast((tier) => count >= tier.from)?.price ?? prices.rates[rate]
}

function isNight(date: Date): boolean {
  let hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Asia/Bangkok',
    }).format(date),
  )
  return hour >= 21 || hour < 7
}

function roundBaht(amount: number): number {
  return Math.round(amount * 100) / 100
}

export function formatBaht(amount: number): string {
  return amount.toLocaleString('en-US', { maximumFractionDigits: 2 })
}
