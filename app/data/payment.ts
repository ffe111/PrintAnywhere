// QR พร้อมเพย์ของร้าน อ่านจาก .env เพราะ repo เป็น public จึงห้ามใส่ข้อมูลบัญชีในโค้ด

import QRCode from 'qrcode'

export interface Payment {
  /** ชื่อบัญชีให้ลูกค้าเทียบก่อนโอน */
  name: string
}

interface Field {
  id: string
  value: string
}

let warned = false

/** null เมื่อยังไม่ได้ตั้งค่าหรือค่าผิด หน้าเว็บจะแสดง QR ตัวอย่างที่จ่ายไม่ได้แทน */
export function getPayment(): Payment | null {
  let payload = process.env.PAYMENT_QR?.trim()
  if (!payload) return null
  if (!isValidPayload(payload)) {
    if (!warned) console.error('PAYMENT_QR ไม่ถูกต้อง หน้าจ่ายเงินจะแสดง QR ตัวอย่าง')
    warned = true
    return null
  }
  return { name: process.env.PAYMENT_NAME?.trim() ?? '' }
}

export function renderPaymentQr(amount: number): Promise<Buffer> {
  let payload = withAmount(process.env.PAYMENT_QR!.trim(), amount)
  return QRCode.toBuffer(payload, { errorCorrectionLevel: 'M', margin: 4, scale: 10 })
}

/** เปลี่ยน QR แบบรับโอนทั่วไปเป็น QR ที่ระบุยอด แอปธนาคารจะกรอกยอดให้ลูกค้าเอง */
export function withAmount(payload: string, amount: number): string {
  let fields = parseFields(payload)!.filter(({ id }) => !['01', '54', '63'].includes(id))
  fields.push({ id: '01', value: '12' }, { id: '54', value: amount.toFixed(2) })
  fields.sort((a, b) => Number(a.id) - Number(b.id))
  let body =
    fields
      .map(({ id, value }) => `${id}${String(value.length).padStart(2, '0')}${value}`)
      .join('') + '6304'
  return body + checksum(body)
}

export function isValidPayload(payload: string): boolean {
  let fields = parseFields(payload)
  return (
    fields?.[0]?.id === '00' &&
    fields.at(-1)!.id === '63' &&
    checksum(payload.slice(0, -4)) === payload.slice(-4).toUpperCase()
  )
}

/** รูปแบบ EMVCo: รหัส 2 หลัก ความยาว 2 หลัก แล้วตามด้วยค่า */
function parseFields(payload: string): Field[] | null {
  let fields: Field[] = []
  for (let at = 0; at < payload.length; ) {
    let length = Number(payload.slice(at + 2, at + 4))
    let value = payload.slice(at + 4, at + 4 + length)
    if (!Number.isInteger(length) || length === 0 || value.length !== length) return null
    fields.push({ id: payload.slice(at, at + 2), value })
    at += 4 + length
  }
  return fields
}

/** CRC-16/CCITT-FALSE */
function checksum(text: string): string {
  let crc = 0xffff
  for (let byte of Buffer.from(text)) {
    crc ^= byte << 8
    for (let bit = 0; bit < 8; bit++) crc = ((crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1)) & 0xffff
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}
