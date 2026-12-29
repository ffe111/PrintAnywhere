// แปลงการตั้งค่ารายหน้าเป็นแผ่นกระดาษจริง แล้วรวมเป็นรายการพิมพ์สำหรับคิดราคาและส่งให้ร้าน

import { isIdPhoto, type Color, type Paper, type PrintJob } from './pricing.ts'

export interface PageSettings {
  paper: Paper
  color: Color
  sides: 1 | 2
  copies: number
  /** พิมพ์เต็มแผ่น เลือกได้เฉพาะโฟโต้ A4 */
  borderless?: boolean
  /** ชุดที่ถ่ายเอกสารเพิ่มจากชุดที่ปริ้น เลือกได้เฉพาะ A4 และ A5 */
  photocopies?: number
  /** เคลือบ เลือกได้เฉพาะ A4, A5 และโฟโต้ A4 */
  laminate?: boolean
}

export interface Sheet extends PageSettings {
  /** เลขหน้าในไฟล์ เริ่มจาก 1 */
  front: number
  back: number | null
  /** สองด้านตั้งสีไม่เหมือนกัน ทั้งแผ่นจึงคิดเป็นงานสี */
  mixedColor: boolean
}

/** รวมรูปติดบัตรด้วย */
export function isPhoto(paper: Paper): boolean {
  return paper === 'photo-4r' || paper === 'photo-a4' || isIdPhoto(paper)
}

export function canLaminate(paper: Paper): boolean {
  return paper === 'a4' || paper === 'a5' || paper === 'photo-a4'
}

/** กระดาษโฟโต้พิมพ์สีหน้าเดียวเสมอ และมีเฉพาะโฟโต้ A4 ที่เลือกแบบไม่มีขอบได้ */
export function effectiveSettings(settings: PageSettings): PageSettings {
  let { borderless, photocopies, ...rest } = settings
  rest.laminate = canLaminate(rest.paper) && (rest.laminate ?? false)
  if (!isPhoto(rest.paper)) return { ...rest, photocopies: photocopies ?? 0 }
  let photo: PageSettings = { ...rest, color: 'color', sides: 1 }
  return rest.paper === 'photo-a4' ? { ...photo, borderless: borderless ?? false } : photo
}

/** เปลี่ยนค่าของแผ่นที่มีหน้าที่เลือก ใช้กับสิ่งที่ทำทั้งแผ่น หน้า-หลังจึงเปลี่ยนไปด้วยกัน */
export function changeSheets(
  file: PageSettings[],
  targets: PageSettings[],
  change: (sheet: Sheet) => Partial<PageSettings>,
) {
  for (let sheet of toSheets(file)) {
    let pages = [file[sheet.front - 1]]
    if (sheet.back !== null) pages.push(file[sheet.back - 1])
    if (!pages.some((page) => targets.includes(page))) continue
    let changes = change(sheet)
    for (let page of pages) Object.assign(page, changes)
  }
}

/** งานหลายชุด: ปริ้นชุดเดียวแล้วถ่ายที่เหลือ papers คือกระดาษที่ร้านรับถ่าย */
export function copyInstead(page: PageSettings, papers: Paper[]): PageSettings {
  if (!papers.includes(page.paper) || page.copies < 2) return page
  return { ...page, copies: 1, photocopies: (page.photocopies ?? 0) + page.copies - 1 }
}

/** กลับกัน: ปริ้นทุกชุด ไม่ถ่ายเอกสาร */
export function printInstead(page: PageSettings): PageSettings {
  let { photocopies = 0 } = effectiveSettings(page)
  return photocopies === 0 ? page : { ...page, copies: page.copies + photocopies, photocopies: 0 }
}

/** เครื่องเย็บของร้านรับได้เท่านี้ต่อหนึ่งชุด */
export const MAX_STAPLE_SHEETS = 100

/** แผ่นที่ต้องเย็บในหนึ่งชุด โฟโต้และแผ่นเคลือบไม่เย็บ */
export function stapleSheets(pages: PageSettings[]): number {
  return toSheets(pages).filter((sheet) => !isPhoto(sheet.paper) && !sheet.laminate).length
}

export function canStaple(pages: PageSettings[]): boolean {
  let sheets = stapleSheets(pages)
  return sheets >= 2 && sheets <= MAX_STAPLE_SHEETS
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
      next.copies === front.copies &&
      next.photocopies === front.photocopies &&
      next.laminate === front.laminate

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
        candidate.sheet.borderless === sheet.borderless &&
        candidate.sheet.photocopies === sheet.photocopies &&
        candidate.sheet.laminate === sheet.laminate,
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
    ...(sheet.photocopies ? { photocopies: sheet.photocopies } : {}),
    ...(sheet.laminate ? { laminate: true } : {}),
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
