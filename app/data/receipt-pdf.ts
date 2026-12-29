// ใบเสร็จรับเงินขนาด A4 ฟอนต์ Sarabun ฝังในไฟล์ เปิดที่ไหนก็อ่านภาษาไทยได้

import { fileURLToPath } from 'node:url'
import PDFDocument from 'pdfkit'

import type { Order, Receipt } from '../shared/order.ts'
import { bahtText, formatThaiDate, receiptItems, receiptTotal } from '../shared/receipt.ts'
import { SHOP } from '../shared/shop.ts'

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const REGULAR = file('./fonts/Sarabun-Regular.ttf')
const BOLD = file('./fonts/Sarabun-Bold.ttf')
const LOGO = file('../../public/logo.png')

const LEFT = 50
const RIGHT = 545
const BOTTOM = 790
const LINE = 17
const INK = '#17181a'
const GRAY = '#5c626b'
const COLUMNS = { item: 82, quantity: 345, unitPrice: 445, amount: RIGHT - 6 }

export function renderReceiptPdf(order: Order, receipt: Receipt): Promise<Buffer> {
  let doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: { Title: `ใบเสร็จรับเงิน ${receipt.number}`, Author: SHOP.name },
  })
  let chunks: Buffer[] = []
  let finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  doc.registerFont('regular', REGULAR).registerFont('bold', BOLD)
  draw(doc, order, receipt)
  doc.end()
  return finished
}

type Doc = InstanceType<typeof PDFDocument>
interface TextOptions {
  bold?: boolean
  size?: number
  color?: string
  /** ตำแหน่ง x คือขอบขวาหรือกึ่งกลางของข้อความ */
  align?: 'right' | 'center'
}

function draw(doc: Doc, order: Order, receipt: Receipt) {
  let write = (text: string, x: number, y: number, options: TextOptions = {}) => {
    let { bold = false, size = 11, color = INK, align } = options
    doc.font(bold ? 'bold' : 'regular').fontSize(size).fillColor(color)
    let width = align ? doc.widthOfString(text) : 0
    doc.text(text, align === 'right' ? x - width : align === 'center' ? x - width / 2 : x, y, {
      lineBreak: false,
    })
  }
  let rule = (y: number, weight = 0.6, from = LEFT, to = RIGHT) =>
    doc.moveTo(from, y).lineTo(to, y).lineWidth(weight).strokeColor(INK).stroke()
  let dots = (from: number, to: number, y: number) =>
    doc.moveTo(from, y).lineTo(to, y).lineWidth(0.8).dash(1, { space: 2 }).strokeColor(INK).stroke().undash()

  // หัวใบเสร็จ
  doc.image(LOGO, LEFT, 44, { width: 64 })
  write(SHOP.name, 126, 44, { bold: true, size: 14 })
  let y = 65
  for (let line of [...wrap(doc, SHOP.fullAddress, 235, 10), `โทร. ${SHOP.phones.join(', ')}`]) {
    write(line, 126, y, { size: 10, color: GRAY })
    y += 14
  }
  write('เลขประจำตัวผู้เสียภาษี', 126, y, { size: 10, color: GRAY })
  if (receipt.taxId) write(receipt.taxId, 226, y, { size: 10 })
  else dots(226, 360, y + 11)
  write('ใบเสร็จรับเงิน', RIGHT, 42, { bold: true, size: 22, align: 'right' })
  write('Receipt', RIGHT, 72, { size: 12, color: GRAY, align: 'right' })

  // ลูกค้า และเลขที่
  let top = Math.max(y + 28, 136)
  rule(top - 10, 0.4)
  let facts: [string, string][] = [
    ['เลขที่', receipt.number],
    ['วันที่', formatThaiDate(receipt.issuedAt)],
    ['ออเดอร์', order.id],
  ]
  facts.forEach(([label, value], index) => {
    write(label, 395, top + index * LINE, { bold: true })
    write(value, RIGHT, top + index * LINE, { align: 'right' })
  })
  y = top
  for (let [label, value] of [
    ['ลูกค้า', receipt.buyerName],
    ['ที่อยู่', receipt.buyerAddress],
  ]) {
    write(label, LEFT, y, { bold: true })
    for (let line of wrap(doc, value, 280, 11)) {
      write(line, 98, y)
      y += LINE
    }
  }
  y = Math.max(y, top + facts.length * LINE) + 14

  // รายการ
  let tableHead = () => {
    doc.rect(LEFT, y, RIGHT - LEFT, 24).fill('#eeeeea')
    rule(y, 2)
    write('ที่', LEFT + 8, y + 5, { bold: true })
    write('รายการ', COLUMNS.item, y + 5, { bold: true })
    write('จำนวน', COLUMNS.quantity, y + 5, { bold: true, align: 'right' })
    write('ราคาต่อหน่วย', COLUMNS.unitPrice, y + 5, { bold: true, align: 'right' })
    write('จำนวนเงิน', COLUMNS.amount, y + 5, { bold: true, align: 'right' })
    y += 24
  }
  let ensureRoom = (height: number) => {
    if (y + height <= BOTTOM) return false
    doc.addPage()
    y = 50
    return true
  }
  tableHead()
  receiptItems(order.quote, receipt.withDelivery).forEach((item, index) => {
    if (ensureRoom(22)) tableHead()
    write(String(index + 1), LEFT + 8, y + 4)
    write(item.label, COLUMNS.item, y + 4)
    write(item.quantity, COLUMNS.quantity, y + 4, { align: 'right' })
    write(money(item.unitPrice), COLUMNS.unitPrice, y + 4, { align: 'right' })
    write(money(item.amount), COLUMNS.amount, y + 4, { align: 'right' })
    y += 22
    rule(y, 0.3)
  })

  // ยอดรวม การชำระเงิน และผู้รับเงินอยู่หน้าเดียวกันเสมอ
  ensureRoom(190)
  let total = receiptTotal(order.quote, receipt.withDelivery)
  y += 8
  write(`(${bahtText(total)})`, LEFT + 8, y + 3)
  write('รวมเงิน', COLUMNS.unitPrice, y, { bold: true, size: 14, align: 'right' })
  write(`${money(total)} บาท`, COLUMNS.amount, y, { bold: true, size: 14, align: 'right' })
  y += 28
  rule(y, 2)

  y += 22
  let checkbox = (label: string, checked: boolean) => {
    doc.rect(LEFT, y + 2, 11, 11).lineWidth(1).strokeColor(INK).stroke()
    if (checked) {
      doc.moveTo(LEFT + 2, y + 7).lineTo(LEFT + 5, y + 11).lineTo(LEFT + 11, y).lineWidth(1.8).stroke()
    }
    write(label, LEFT + 20, y)
    y += LINE + 2
  }
  let signY = y
  write('ชำระโดย', LEFT, y, { bold: true })
  y += LINE + 2
  checkbox('เงินสด', false)
  checkbox(`เงินโอน ${receipt.bank}`.trim(), true)
  let slip = order.events.findLast((event) => event.type === 'slip_uploaded')
  if (slip) write(`แจ้งโอนเมื่อ ${formatThaiDate(slip.at)}`, LEFT + 20, y, { size: 10, color: GRAY })

  dots(375, RIGHT, signY + 48)
  write(receipt.receiver ? `(${receipt.receiver})` : '(                                        )', 460, signY + 54, {
    align: 'center',
  })
  write('ผู้รับเงิน', 460, signY + 72, { align: 'center' })
}

function money(amount: number): string {
  return amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** ภาษาไทยไม่มีช่องว่างระหว่างคำ จึงตัดบรรทัดตามคำเอง */
function wrap(doc: Doc, text: string, width: number, size: number): string[] {
  doc.font('regular').fontSize(size)
  let lines = ['']
  for (let { segment } of new Intl.Segmenter('th', { granularity: 'word' }).segment(text)) {
    // คำที่ยาวกว่าทั้งบรรทัดต้องตัดกลางคำ
    let pieces =
      doc.widthOfString(segment) <= width
        ? [segment]
        : [...new Intl.Segmenter('th').segment(segment)].map((cluster) => cluster.segment)
    for (let piece of pieces) {
      let line = lines.at(-1)! + piece
      if (doc.widthOfString(line.trimEnd()) <= width) lines[lines.length - 1] = line
      else lines.push(piece.trimStart())
    }
  }
  return lines.map((line) => line.trimEnd())
}
