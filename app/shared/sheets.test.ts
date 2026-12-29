import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { DEFAULT_PRICES, quote, sheetCount } from './pricing.ts'
import {
  canStaple,
  changeSheets,
  copyInstead,
  printInstead,
  toJobs,
  toSheets,
  type PageSettings,
} from './sheets.ts'

const DAY = new Date('2026-12-25T12:00:00+07:00')

function pages(count: number, base: Partial<PageSettings> = {}, changes: Record<number, Partial<PageSettings>> = {}) {
  return Array.from({ length: count }, (_, index): PageSettings => ({
    paper: 'a4',
    color: 'bw',
    sides: 1,
    copies: 1,
    ...base,
    ...changes[index + 1],
  }))
}

function summary(settings: PageSettings[]) {
  return toJobs(settings).map((job) => `${job.pageRange} ${job.paper} ${job.color} ${job.sides} x${job.copies}`)
}

describe('toJobs', () => {
  it('keeps a uniform file as one job', () => {
    assert.deepEqual(summary(pages(10)), ['1-10 a4 bw 1 x1'])
  })

  it('collects single-sided pages with the same settings even when they are apart', () => {
    assert.deepEqual(summary(pages(6, {}, { 2: { color: 'color' }, 5: { color: 'color' } })), [
      '1, 3-4, 6 a4 bw 1 x1',
      '2, 5 a4 color 1 x1',
    ])
  })

  it('prints a double-sided sheet with one color page as a color sheet', () => {
    let settings = pages(6, { sides: 2 }, { 3: { color: 'color' } })
    assert.deepEqual(summary(settings), ['1-2 a4 bw 2 x1', '3-4 a4 color 2 x1', '5-6 a4 bw 2 x1'])
    assert.deepEqual(toSheets(settings).map((sheet) => sheet.mixedColor), [false, true, false])
    assert.equal(quote(toJobs(settings), DEFAULT_PRICES, DAY).total, 31)
  })

  it('does not merge double-sided runs that are interrupted', () => {
    let jobs = toJobs(pages(7, { sides: 2 }, { 4: { paper: 'photo-4r' } }))
    assert.deepEqual(jobs.map((job) => job.pageRange), ['1-3', '4', '5-7'])
    assert.equal(jobs.reduce((sum, job) => sum + sheetCount(job), 0), 5)
  })

  it('does not put pages with different copies on one sheet', () => {
    assert.deepEqual(summary(pages(2, { sides: 2 }, { 2: { copies: 3 } })), [
      '1 a4 bw 2 x1',
      '2 a4 bw 2 x3',
    ])
  })

  it('always prints photo paper in color on one side', () => {
    assert.deepEqual(summary(pages(2, { paper: 'photo-a4', sides: 2 })), ['1-2 photo-a4 color 1 x1'])
  })

  it('keeps bordered and borderless A4 photos apart, at the same price', () => {
    let jobs = toJobs(pages(3, { paper: 'photo-a4' }, { 2: { borderless: true } }))
    assert.deepEqual(jobs.map((job) => [job.pageRange, job.borderless]), [['1, 3', false], ['2', true]])
    assert.equal(quote(jobs, DEFAULT_PRICES, DAY).total, 60)
    // ตัวเลือกนี้ไม่มีผลกับกระดาษอื่น
    assert.ok(!('borderless' in toJobs(pages(1, { borderless: true }))[0]))
    assert.ok(!('borderless' in toJobs(pages(1, { paper: 'photo-4r', borderless: true }))[0]))
  })

  it('changes both sides of a sheet together, once', () => {
    let file = pages(3, { sides: 2 })
    changeSheets(file, [file[1]], () => ({ photocopies: 4, laminate: true }))
    assert.deepEqual(file.map((page) => page.photocopies ?? 0), [4, 4, 0])
    changeSheets(file, file, ({ photocopies = 0 }) => ({ photocopies: photocopies + 1 }))
    assert.deepEqual(file.map((page) => page.photocopies ?? 0), [5, 5, 1])
    assert.deepEqual(
      toJobs(file).map((job) => [job.pageRange, job.photocopies, job.laminate]),
      [['1-2', 5, true], ['3', 1, undefined]],
    )
  })

  it('photocopies plain paper only', () => {
    let file = pages(3, { photocopies: 2 }, { 2: { paper: 'a5' }, 3: { paper: 'photo-a4' } })
    assert.deepEqual(toJobs(file).map((job) => job.photocopies), [2, 2, undefined])
  })

  it('switches between printing every set and photocopying the rest', () => {
    let [page, a5] = pages(2, { copies: 5 }, { 2: { paper: 'a5' } })
    assert.deepEqual([copyInstead(page, ['a4']).copies, copyInstead(page, ['a4']).photocopies], [1, 4])
    assert.equal(copyInstead(a5, ['a4']), a5)
    assert.equal(copyInstead(a5, ['a4', 'a5']).photocopies, 4)
    let back = printInstead(copyInstead(page, ['a4']))
    assert.deepEqual([back.copies, back.photocopies], [5, 0])
  })

  it('staples only when a copy has at least two plain sheets', () => {
    assert.ok(canStaple(pages(2)))
    assert.ok(!canStaple(pages(1, { copies: 5 })))
    assert.ok(!canStaple(pages(2, { sides: 2 })))
    assert.ok(canStaple(pages(3, { sides: 2 })))
    assert.ok(!canStaple(pages(4, { paper: 'photo-a4' })))
    assert.ok(!canStaple(pages(4, { laminate: true })))
    assert.ok(canStaple(pages(100)))
    assert.ok(!canStaple(pages(101)))
    assert.ok(canStaple(pages(200, { sides: 2 })))
  })

  it('matches the sheet count that pricing uses', () => {
    for (let count of [1, 2, 7, 20]) {
      let settings = pages(count, { sides: 2, copies: 2 }, { 5: { color: 'color' } })
      let priced = toJobs(settings).reduce((sum, job) => sum + sheetCount(job), 0)
      assert.equal(priced, toSheets(settings).length * 2)
    }
  })
})
