import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import {
  DEFAULT_PRICES,
  describeAmount,
  papersWorthCopying,
  quote,
  toIdPhotoCount,
  type PriceTable,
  type PrintJob,
} from './pricing.ts'

const DAY = new Date('2026-12-25T12:00:00+07:00')

function job(pageCount: number, overrides: Partial<PrintJob> = {}): PrintJob {
  return {
    pageRange: `1-${pageCount}`,
    pageCount,
    paper: 'a4',
    color: 'bw',
    sides: 1,
    copies: 1,
    ...overrides,
  }
}

function total(jobs: PrintJob[], at = DAY) {
  return quote(jobs, DEFAULT_PRICES, at).total
}

describe('quote', () => {
  it('applies the A4 black and white tiers to every sheet', () => {
    for (let [sheets, expected] of [
      [40, 200],
      [41, 164],
      [70, 280],
      [71, 248.5],
      [110, 385],
      [111, 333],
    ]) {
      assert.equal(total([job(sheets)]), expected)
    }
  })

  it('sells ID photos by the half dozen and dozen', () => {
    // ใบราคาของร้าน: 6 รูป, 12 รูป, แล้วเพิ่มโหลละ
    for (let [paper, half, dozen, next] of [
      ['id-1', 70, 90, 60],
      ['id-1-5', 90, 110, 80],
      ['id-2', 110, 130, 90],
    ] as const) {
      let price = (copies: number) => total([job(1, { paper, color: 'color', copies })])
      assert.deepEqual([price(6), price(12), price(24), price(36)], [half, dozen, dozen + next, dozen + 2 * next])
    }
    // คนละรูปเริ่มนับโหลใหม่
    assert.equal(total([job(2, { paper: 'id-1', color: 'color', copies: 12 })]), 180)
    assert.deepEqual([1, 6, 7, 12, 13].map(toIdPhotoCount), [6, 6, 12, 12, 24])
  })

  it('laminates every sheet, printed or copied', () => {
    assert.equal(total([job(1, { laminate: true })]), 25)
    assert.equal(total([job(1, { paper: 'a5', laminate: true })]), 18)
    assert.equal(total([job(1, { photocopies: 4, laminate: true })]), 13 + 5 * 20)
    assert.equal(total([job(3, { sides: 2, laminate: true })]), 13 + 2 * 20)
    assert.equal(total([job(1, { paper: 'photo-a4', color: 'color', laminate: true })]), 40)
  })

  it('suggests photocopying only where it is cheaper than printing', () => {
    // ถ่าย A5 ราคาเท่าปริ้น A5 ทุกแบบ
    assert.equal(total([job(1, { paper: 'a5', photocopies: 4 })]), 15)
    assert.deepEqual(papersWorthCopying(DEFAULT_PRICES), ['a4'])
    let prices: PriceTable = structuredClone(DEFAULT_PRICES)
    prices.rates['copy-a5-bw-single'] = 2
    assert.deepEqual(papersWorthCopying(prices), ['a4', 'a5'])
  })

  it('counts sheets and pictures apart', () => {
    assert.equal(describeAmount([job(3), job(1, { paper: 'id-1', copies: 12 })]), '3\u00a0แผ่น · 12\u00a0รูป')
  })

  it('charges photocopies at their own flat rate', () => {
    // ปริ้น 1 + ถ่าย 4 แทนการปริ้น 5
    assert.equal(total([job(1, { photocopies: 4 })]), 13)
    assert.equal(total([job(1, { color: 'color', photocopies: 4 })]), 30)
    // 3 หน้าหน้า-หลัง: แผ่นเต็ม 1 กับแผ่นเศษหน้าเดียว 1 ต่อชุด
    assert.equal(total([job(3, { sides: 2, photocopies: 2 })]), 8 + 5 + 2 * (3 + 2))
    // นำต้นฉบับกระดาษมาเอง
    assert.equal(total([job(1, { copies: 0, photocopies: 24 })]), 48)
  })

  it('does not count photocopies towards the print promotion', () => {
    assert.equal(total([job(38), job(1, { copies: 3 })]), 164)
    assert.equal(total([job(38), job(1, { photocopies: 2 })]), 199)
  })

  it('applies the A4 color tiers to every sheet', () => {
    for (let [sheets, expected] of [
      [20, 200],
      [21, 189],
      [30, 270],
      [31, 248],
      [50, 400],
      [51, 357],
    ]) {
      assert.equal(total([job(sheets, { color: 'color' })]), expected)
    }
  })

  it('counts sheets across files and copies, but keeps color separate', () => {
    assert.equal(total([job(20), job(7, { copies: 3 })]), 164)
    assert.equal(total([job(40), job(20, { color: 'color' })]), 400)
  })

  it('does not discount double-sided or A5 work', () => {
    assert.equal(total([job(200, { sides: 2 })]), 800)
    assert.equal(total([job(100, { paper: 'a5' })]), 300)
  })

  it('charges the last sheet of an odd double-sided job as single-sided', () => {
    assert.equal(total([job(5, { sides: 2 })]), 21)
  })

  it('prices photo paper per sheet', () => {
    assert.equal(total([job(3, { paper: 'photo-4r', color: 'color' })]), 30)
    assert.equal(total([job(2, { paper: 'photo-a4', color: 'color' })]), 40)
  })

  it('raises small orders to the minimum only from 21:00 to 7:00', () => {
    let at = (time: string) => new Date(`2026-12-25T${time}:00+07:00`)
    assert.equal(total([job(1)], at('20:59')), 5)
    assert.equal(total([job(1)], at('21:00')), 20)
    assert.equal(total([job(1)], at('06:59')), 20)
    assert.equal(total([job(1)], at('07:00')), 5)
    assert.equal(total([job(10)], at('23:00')), 50)
    assert.equal(total([], at('23:00')), 0)
  })
})
