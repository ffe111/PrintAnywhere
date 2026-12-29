import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { renderReceiptPdf } from '../data/receipt-pdf.ts'
import type { Order, Receipt } from './order.ts'
import type { Quote } from './pricing.ts'
import { bahtText, formatThaiDate, receiptItems, receiptTotal } from './receipt.ts'

const QUOTE: Quote = {
  lines: [
    { rate: 'a4-bw-single', sheets: 20, unitPrice: 5, amount: 100 },
    { rate: 'id-1-6', sheets: 1, unitPrice: 70, amount: 70 },
  ],
  minimumTopUp: 0,
  discount: 20,
  delivery: 45,
  total: 195,
}

describe('receipt', () => {
  it('lists items that add up to the total, with or without delivery', () => {
    for (let withDelivery of [true, false]) {
      let items = receiptItems(QUOTE, withDelivery)
      assert.equal(items.reduce((sum, item) => sum + item.amount, 0), receiptTotal(QUOTE, withDelivery))
      assert.equal(items.some((item) => item.label === 'ค่าจัดส่ง'), withDelivery)
    }
    assert.deepEqual(receiptItems(QUOTE, true)[0], {
      label: 'ปริ้น A4 ขาวดำ',
      quantity: '20 แผ่น',
      unitPrice: 5,
      amount: 100,
    })
  })

  it('spells amounts in Thai', () => {
    for (let [amount, text] of [
      [1, 'หนึ่งบาทถ้วน'],
      [11, 'สิบเอ็ดบาทถ้วน'],
      [21.5, 'ยี่สิบเอ็ดบาทห้าสิบสตางค์'],
      [101, 'หนึ่งร้อยเอ็ดบาทถ้วน'],
      [235, 'สองร้อยสามสิบห้าบาทถ้วน'],
      [12010, 'หนึ่งหมื่นสองพันสิบบาทถ้วน'],
    ] as const) {
      assert.equal(bahtText(amount), text)
    }
  })

  it('dates receipts in Thai time and the Buddhist year', () => {
    assert.equal(formatThaiDate('2026-12-31T18:00:00Z'), '1 มกราคม 2570')
  })

  it('renders a PDF even when the shop left every field blank', async () => {
    let receipt: Receipt = {
      number: '2569-0001',
      issuedAt: '2026-12-30T03:00:00Z',
      buyerName: 'ก'.repeat(150),
      buyerAddress: 'ที่อยู่ '.repeat(35),
      withDelivery: true,
      taxId: '',
      bank: '',
      receiver: '',
    }
    let pdf = await renderReceiptPdf({ id: 'PA-1', quote: QUOTE, events: [] } as unknown as Order, receipt)
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
  })
})
