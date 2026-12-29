// แปลงการตั้งค่ารายหน้าเป็นแผ่นกระดาษจริง แล้วรวมเป็นรายการพิมพ์สำหรับคิดราคาและส่งให้ร้าน

import type { Color, Paper, PrintJob } from './pricing.ts'

export interface PageSettings {
  paper: Paper
  color: Color
  sides: 1 | 2
  copies: number
  /** พิมพ์เต็มแผ่น เลือกได้เฉพาะโฟโต้ A4 */
  borderless?: boolean
}

export interface Sheet extends PageSettings {
  /** เลขหน้าในไฟล์ เริ่มจาก 1 */
  front: number
  back: number | null
  /** สองด้านตั้งสีไม่เหมือนกัน ทั้งแผ่นจึงคิดเป็นงานสี */
  mixedColor: boolean
}

export function isPhoto(paper: Paper): boolean {
  return paper === 'photo-4r' || paper === 'photo-a4'
}

/** กระดาษโฟโต้พิมพ์สีหน้าเดียวเสมอ และมีเฉพาะโฟโต้ A4 ที่เลือกแบบไม่มีขอบได้ */
export function effectiveSettings(settings: PageSettings): PageSettings {
  let { borderless, ...rest } = settings
  if (!isPhoto(rest.paper)) return rest
  let photo: PageSettings = { ...rest, color: 'color', sides: 1 }
  return rest.paper === 'photo-a4' ? { ...photo, borderless: borderless ?? false } : photo
}

/** เย็บได้เมื่อหนึ่งชุดมีกระดาษธรรมดาตั้งแต่ 2 แผ่น */
export function canStaple(pages: PageSettings[]): boolean {
  return toSheets(pages).filter((sheet) => !isPhoto(sheet.paper)).length >= 2
}

/** แผ่นกระดาษของไฟล์หนึ่งชุด หน้าติดกันอยู่แผ่นเดียวกันได้เมื่อกระดาษ ด้าน และจำนวนชุดตรงกัน */
export function toSheets(pages: PageSettings[]): Sheet[] {
  let sheets: Sheet[] = []
  for (let index = 0; index < pages.length; index++) {
    let front = effectiveSettings(pages[index])
    let next = pages[index + 1] && effectiveSettings(pages[index + 1])
    let paired =
      front.sides === 2 &&
      next?.sides === 2 &&
      next.paper === front.paper &&
      next.copies === front.copies

    let mixedColor = paired && next.color !== front.color
    sheets.push({
      ...front,
      color: mixedColor ? 'color' : front.color,
      front: index + 1,
      back: paired ? index + 2 : null,
      mixedColor,
    })
    if (paired) index++
  }
  return sheets
}

export function toJobs(pages: PageSettings[]): PrintJob[] {
  let groups: { sheet: Sheet; pages: number[] }[] = []
  for (let sheet of toSheets(pages)) {
    let sheetPages = sheet.back === null ? [sheet.front] : [sheet.front, sheet.back]
    let group = groups.findLast(
      (candidate) =>
        candidate.sheet.paper === sheet.paper &&
        candidate.sheet.color === sheet.color &&
        candidate.sheet.sides === sheet.sides &&
        candidate.sheet.copies === sheet.copies &&
        candidate.sheet.borderless === sheet.borderless,
    )
    // งานหน้า-หลังรวมได้เฉพาะแผ่นที่ต่อเนื่องกัน ไม่อย่างนั้นจำนวนแผ่นจะผิดเมื่อมีหน้าเศษ
    let joins = group && (sheet.sides === 1 || group.pages.at(-1) === sheet.front - 1)
    if (group && joins) group.pages.push(...sheetPages)
    else groups.push({ sheet, pages: sheetPages })
  }

  return groups.map(({ sheet, pages }) => ({
    pageRange: formatRange(pages),
    pageCount: pages.length,
    paper: sheet.paper,
    color: sheet.color,
    sides: sheet.sides,
    copies: sheet.copies,
    ...(sheet.borderless === undefined ? {} : { borderless: sheet.borderless }),
  }))
}

/** [1, 2, 3, 5] เป็น "1-3, 5" */
function formatRange(pages: number[]): string {
  let ranges: [number, number][] = []
  for (let page of pages) {
    let last = ranges.at(-1)
    if (last && last[1] === page - 1) last[1] = page
    else ranges.push([page, page])
  }
  return ranges.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(', ')
}
