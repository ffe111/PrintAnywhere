import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { DEFAULT_PRICES, quote, type PrintJob } from './pricing.ts'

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
