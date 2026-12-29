// เนื้อหาใบเสร็จรับเงิน ใช้ทั้งตัวอย่างบนหน้าเว็บและไฟล์ PDF

import { RATE_LABELS, rateUnit, type Quote } from './pricing.ts'

export interface ReceiptItem {
  label: string
  quantity: string
  unitPrice: number
  /** ติดลบเมื่อเป็นส่วนลด */
  amount: number
}

export function receiptItems(quote: Quote, withDelivery: boolean): ReceiptItem[] {
  let items: ReceiptItem[] = quote.lines.map((line) => ({
    label: /^(a4|a5|photo)-/.test(line.rate) ? `ปริ้น ${RATE_LABELS[line.rate]}` : RATE_LABELS[line.rate],
    quantity: `${line.sheets.toLocaleString('en-US')} ${rateUnit(line.rate)}`,
    unitPrice: line.unitPrice,
    amount: line.amount,
  }))
  let add = (label: string, amount: number) =>
    items.push({ label, quantity: '1', unitPrice: amount, amount })
  if (quote.minimumTopUp > 0) add('ค่าบริการขั้นต่ำช่วง 21:00-7:00 น.', quote.minimumTopUp)
  if (quote.discount) add('ส่วนลด', -quote.discount)
  if (quote.delivery && withDelivery) add('ค่าจัดส่ง', quote.delivery)
  return items
}

export function receiptTotal(quote: Quote, withDelivery: boolean): number {
  return withDelivery ? quote.total : Math.round((quote.total - (quote.delivery ?? 0)) * 100) / 100
}

/** เช่น "30 ธันวาคม 2569" ตามเวลาไทย */
export function formatThaiDate(iso: string): string {
  let parts = new Intl.DateTimeFormat('th-TH-u-ca-buddhist-nu-latn', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Bangkok',
  }).formatToParts(new Date(iso))
  let part = (type: string) => parts.find((candidate) => candidate.type === type)?.value ?? ''
  return `${part('day')} ${part('month')} ${part('year')}`
}

const DIGITS = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า']
const PLACES = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน']

/** จำนวนเงินเป็นตัวอักษร เช่น 235 เป็น "สองร้อยสามสิบห้าบาทถ้วน" */
export function bahtText(amount: number): string {
  let satang = Math.round(amount * 100)
  let baht = Math.floor(satang / 100)
  let rest = satang % 100
  if (satang === 0) return 'ศูนย์บาทถ้วน'
  return (
    (baht > 0 ? `${readNumber(baht)}บาท` : '') + (rest > 0 ? `${readNumber(rest)}สตางค์` : 'ถ้วน')
  )
}

function readNumber(value: number): string {
  if (value >= 1_000_000) {
    let rest = value % 1_000_000
    return `${readNumber(Math.floor(value / 1_000_000))}ล้าน${rest > 0 ? readNumber(rest) : ''}`
  }
  let digits = String(value)
  return [...digits]
    .map((character, index) => {
      let digit = Number(character)
      let place = digits.length - 1 - index
      if (digit === 0) return ''
      if (place === 1 && digit === 1) return 'สิบ'
      if (place === 1 && digit === 2) return 'ยี่สิบ'
      if (place === 0 && digit === 1 && value > 10) return 'เอ็ด'
      return DIGITS[digit] + PLACES[place]
    })
    .join('')
}
