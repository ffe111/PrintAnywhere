// สูตรราคาที่หน้าเว็บและเซิร์ฟเวอร์ใช้ร่วมกัน กติกาอยู่ใน requirement/pricing.md

export type IdPhoto = 'id-1' | 'id-1-5' | 'id-2'
export type Paper = 'a4' | 'a5' | 'photo-a4' | 'photo-4r' | IdPhoto
export type Color = 'bw' | 'color'

export interface PrintJob {
  /** ช่วงหน้าในไฟล์ เช่น "1-10" */
  pageRange: string
  pageCount: number
  paper: Paper
  color: Color
  sides: 1 | 2
  /** จำนวนชุดที่ปริ้น หรือจำนวนรูปเมื่อเป็นรูปติดบัตร */
  copies: number
  /** มีเฉพาะโฟโต้ A4 ออเดอร์ก่อนมีตัวเลือกนี้จะไม่มีค่า */
  borderless?: boolean
  /** ชุดที่ถ่ายเอกสารเพิ่มจากชุดที่ปริ้น ไม่รวมอยู่ใน copies มีเฉพาะ A4 และ A5 */
  photocopies?: number
  /** เคลือบทุกแผ่นของงานนี้ */
  laminate?: boolean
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
  'copy-a4-bw-single': 'ถ่าย A4 ขาวดำ',
  'copy-a4-bw-double': 'ถ่าย A4 ขาวดำ หน้า-หลัง',
  'copy-a4-color-single': 'ถ่าย A4 สี',
  'copy-a4-color-double': 'ถ่าย A4 สี หน้า-หลัง',
  'id-1-6': 'รูปติดบัตร 1 นิ้ว 6 รูป',
  'id-1-12': 'รูปติดบัตร 1 นิ้ว 12 รูป',
  'id-1-next': 'รูปติดบัตร 1 นิ้ว โหลถัดไป',
  'id-1-5-6': 'รูปติดบัตร 1.5 นิ้ว 6 รูป',
  'id-1-5-12': 'รูปติดบัตร 1.5 นิ้ว 12 รูป',
  'id-1-5-next': 'รูปติดบัตร 1.5 นิ้ว โหลถัดไป',
  'id-2-6': 'รูปติดบัตร 2 นิ้ว 6 รูป',
  'id-2-12': 'รูปติดบัตร 2 นิ้ว 12 รูป',
  'id-2-next': 'รูปติดบัตร 2 นิ้ว โหลถัดไป',
  'laminate-a4': 'เคลือบ A4',
  'laminate-a5': 'เคลือบ A5',
  'laminate-card': 'เคลือบบัตร (ที่ร้าน)',
  'copy-a5-bw-single': 'ถ่าย A5 ขาวดำ',
  'copy-a5-bw-double': 'ถ่าย A5 ขาวดำ หน้า-หลัง',
  'copy-a5-color-single': 'ถ่าย A5 สี',
  'copy-a5-color-double': 'ถ่าย A5 สี หน้า-หลัง',
}
export type RateKey = keyof typeof RATE_LABELS
export const RATE_KEYS = Object.keys(RATE_LABELS) as RateKey[]

/** หน่วยของจำนวนใน QuoteLine */
export function rateUnit(rate: RateKey): string {
  if (!rate.startsWith('id-')) return 'แผ่น'
  return rate.endsWith('-next') ? 'โหล' : 'ชุด'
}

export const ID_PHOTOS: IdPhoto[] = ['id-1', 'id-1-5', 'id-2']

export function isIdPhoto(paper: Paper): paper is IdPhoto {
  return paper.startsWith('id-')
}

/** รูปติดบัตรขายเป็นครึ่งโหล หรือเต็มโหล */
export function isIdPhotoCount(count: number): boolean {
  return count === 6 || (count > 0 && count % 12 === 0)
}

/** ปัดขึ้นเป็นจำนวนที่ร้านขาย */
export function toIdPhotoCount(count: number): number {
  return count <= 6 ? 6 : Math.ceil(count / 12) * 12
}

export interface BulkTier {
  /** จำนวนใบขั้นต่ำของช่วงนี้ */
  from: number
  price: number
}

export interface PriceTable {
  /** บาทต่อแผ่น รูปติดบัตรเป็นบาทต่อชุดหรือต่อโหล */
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
    'copy-a4-bw-single': 2,
    'copy-a4-bw-double': 3,
    'copy-a4-color-single': 5,
    'copy-a4-color-double': 7,
    'copy-a5-bw-single': 3,
    'copy-a5-bw-double': 4,
    'copy-a5-color-single': 5,
    'copy-a5-color-double': 6,
    'id-1-6': 70,
    'id-1-12': 90,
    'id-1-next': 60,
    'id-1-5-6': 90,
    'id-1-5-12': 110,
    'id-1-5-next': 80,
    'id-2-6': 110,
    'id-2-12': 130,
    'id-2-next': 90,
    'laminate-a4': 20,
    'laminate-a5': 15,
    'laminate-card': 10,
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
  /** ค่าส่งที่จ่ายรวมกับร้าน รวมอยู่ใน total แล้ว */
  delivery?: number
  total: number
}

const SHEET_KINDS = ['bw-single', 'bw-double', 'color-single', 'color-double'] as const

/** ราคาเรียงตามหัวตาราง: ขาวดำหน้าเดียว หน้า-หลัง แล้วสี */
export function photocopyRates(paper: 'a4' | 'a5', prices: PriceTable): number[] {
  return SHEET_KINDS.map((kind) => prices.rates[`copy-${paper}-${kind}`])
}

/** กระดาษที่ถ่ายแล้วถูกกว่าปริ้นซ้ำ ถ้าราคาเท่ากันลูกค้าได้แค่งานที่ชัดน้อยลง */
export function papersWorthCopying(prices: PriceTable): Paper[] {
  return (['a4', 'a5'] as const).filter((paper) =>
    SHEET_KINDS.some(
      (kind) => prices.rates[`copy-${paper}-${kind}`] < prices.rates[`${paper}-${kind}`],
    ),
  )
}

/** หน่วยของจำนวนที่ sheetCount() นับ */
export function unitOf(paper: Paper): string {
  return isIdPhoto(paper) ? 'รูป' : 'แผ่น'
}

/** เช่น "3 แผ่น · 12 รูป" */
export function describeAmount(jobs: PrintJob[]): string {
  let count = (idPhotos: boolean) =>
    jobs
      .filter((job) => isIdPhoto(job.paper) === idPhotos)
      .reduce((sum, job) => sum + sheetCount(job), 0)
  let [sheets, pictures] = [count(false), count(true)]
  return [
    (sheets > 0 || pictures === 0) && `${formatBaht(sheets)}\u00a0แผ่น`,
    pictures > 0 && `${formatBaht(pictures)}\u00a0รูป`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** กระดาษทั้งหมดที่ลูกค้าได้ ทั้งที่ปริ้นและที่ถ่ายเอกสาร */
export function sheetCount(job: PrintJob): number {
  return printedSheets(job) + photocopiedSheets(job)
}

export function printedSheets(job: PrintJob): number {
  return Math.ceil(job.pageCount / job.sides) * job.copies
}

export function photocopiedSheets(job: PrintJob): number {
  return Math.ceil(job.pageCount / job.sides) * (job.photocopies ?? 0)
}

/** คิดราคาทั้งออเดอร์พร้อมกัน เพราะโปรโมชันนับจำนวนรวมทุกไฟล์ */
export function quote(jobs: PrintJob[], prices: PriceTable, placedAt: Date): Quote {
  let sheets = new Map<RateKey, number>()
  let add = (rate: RateKey, count: number) => {
    if (count > 0) sheets.set(rate, (sheets.get(rate) ?? 0) + count)
  }

  let addSets = (rate: 'a4' | 'a5' | 'copy-a4' | 'copy-a5', job: PrintJob, sets: number) => {
    if (job.sides === 1) {
      add(`${rate}-${job.color}-single`, job.pageCount * sets)
    } else {
      // จำนวนหน้าเป็นเลขคี่: แผ่นสุดท้ายพิมพ์ด้านเดียว จึงนับเป็นงานหน้าเดียว
      add(`${rate}-${job.color}-double`, Math.floor(job.pageCount / 2) * sets)
      add(`${rate}-${job.color}-single`, (job.pageCount % 2) * sets)
    }
  }

  for (let job of jobs) {
    if (job.laminate) add(job.paper === 'a5' ? 'laminate-a5' : 'laminate-a4', sheetCount(job))
    if (isIdPhoto(job.paper)) {
      // แต่ละรูปเริ่มนับโหลของตัวเอง
      if (job.copies === 6) {
        add(`${job.paper}-6`, job.pageCount)
      } else {
        add(`${job.paper}-12`, job.pageCount)
        add(`${job.paper}-next`, job.pageCount * (job.copies / 12 - 1))
      }
      continue
    }
    if (job.paper === 'photo-a4' || job.paper === 'photo-4r') {
      add(job.paper, sheetCount(job))
      continue
    }
    addSets(job.paper, job, job.copies)
    // ถ่ายเอกสารราคาเดียวทุกจำนวน และไม่นับเข้าโปรโมชันปริ้น
    addSets(`copy-${job.paper}`, job, job.photocopies ?? 0)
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
