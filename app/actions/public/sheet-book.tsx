import { on, ref, type Handle } from 'remix/component'

import { describeBorder, describeCopies, idPhotoSize, PAPER_LABELS } from '../../shared/order.ts'
import { isIdPhoto, type Paper } from '../../shared/pricing.ts'
import { effectiveSettings, isPhoto, toSheets, type PageSettings, type Sheet } from '../../shared/sheets.ts'
import { drawIdSheet, idPhotosPerSheet } from './id-sheet.ts'
import type { PrintDocument } from './print-document.ts'
import { formatCm, Ruler } from './ruler.tsx'

/** กว้าง x สูง เป็นมิลลิเมตร ในแนวตั้ง */
const PAPER_MM: Record<Paper, [number, number]> = {
  a4: [210, 297],
  a5: [148, 210],
  'photo-4r': [102, 152],
  'photo-a4': [210, 297],
  // ร้านปริ้นรูปติดบัตรลงโฟโต้ 4R
  'id-1': [102, 152],
  'id-1-5': [102, 152],
  'id-2': [102, 152],
}
/** ลากเกินสัดส่วนนี้แล้วปล่อย จะพลิกต่อให้จบ */
const TURN_THRESHOLD = 0.2
const CLICK_PIXELS = 6

interface BookFile {
  id: number
  file: File
  document: PrintDocument
  pages: PageSettings[]
}

/** แผ่นจริงหนึ่งแผ่น รูปติดบัตรหนึ่งหน้าอาจต้องใช้หลายแผ่น */
interface Leaf extends Sheet {
  /** ลำดับใน toSheets() */
  source: number
  /** จำนวนรูปติดบัตรบนแผ่นนี้ */
  photos: number
}

function toLeaves(pages: PageSettings[]): Leaf[] {
  return toSheets(pages).flatMap((sheet, source) => {
    if (!isIdPhoto(sheet.paper)) return [{ ...sheet, source, photos: 0 }]
    let full = idPhotosPerSheet(sheet.paper)
    return Array.from({ length: Math.ceil(sheet.copies / full) }, (_, index) => ({
      ...sheet,
      source,
      photos: Math.min(full, sheet.copies - index * full),
    }))
  })
}

/** งานที่จะได้ เรียงเป็นแผ่นจริงที่พลิกดูหน้า-หลังได้ */
export function SheetBook(handle: Handle<{ files: BookFile[] }>) {
  let fileId = handle.props.files[0].id
  /** จำนวนแผ่นที่พลิกไปแล้ว */
  let turned = 0
  let landscape: boolean[] = []
  /** ไม้บรรทัดและกรอบ A4 ไว้เทียบขนาดจริง */
  let showScale = true
  let drag: { startX: number; width: number; progress: number } | null = null
  let spine: HTMLElement

  handle.queueTask(() => void measure())

  /** กระดาษวางตามแนวของด้านหน้า */
  async function measure() {
    let file = currentFile()
    let result = await Promise.all(
      toSheets(file.pages).map(
        (sheet) =>
          !isIdPhoto(sheet.paper) && file.document.isLandscape(sheet.front).catch(() => false),
      ),
    )
    if (handle.signal.aborted || file.id !== fileId) return
    landscape = result
    handle.update()
  }

  function currentFile() {
    return handle.props.files.find((file) => file.id === fileId) ?? handle.props.files[0]
  }

  function turn(step: number, last: number) {
    turned = Math.min(last, Math.max(0, turned + step))
    handle.update()
  }

  return () => {
    let file = currentFile()
    let sheets = toLeaves(file.pages)
    let sizes = sheets.map((sheet) => {
      let [width, height] = PAPER_MM[sheet.paper]
      return landscape[sheet.source] ? { width: height, height: width } : { width, height }
    })
    // แผ่นสุดท้ายที่พิมพ์หน้าเดียวไม่ต้องพลิก เพราะด้านหลังว่าง
    let last = sheets.at(-1)!.back === null ? sheets.length - 1 : sheets.length
    // ขยายและจัดกลางเฉพาะด้านที่มีงานพิมพ์ ด้านหลังที่ว่างปล่อยให้ล้นขอบได้
    let left = turned > 0 && sheets[turned - 1].back !== null ? sizes[turned - 1] : null
    let right = turned < sheets.length ? sizes[turned] : null
    let leftWidth = left?.width ?? 0
    let rightWidth = right?.width ?? 0
    let ready = landscape.length > 0

    // เทียบขนาดจากแผ่นที่กำลังดู ถ้าเล็กกว่า A4 ย่อลงให้เห็นกรอบ A4 ด้วย
    // ยกเว้นรูปติดบัตร ย่อแล้วจะมองไม่เห็นหน้า
    let focus = right ?? left!
    let a4 = focus.width > focus.height ? { width: 297, height: 210 } : { width: 210, height: 297 }
    let isIdSheet = sheets[right ? turned : turned - 1].photos > 0
    let ghost = showScale && !isIdSheet && focus.width < a4.width ? a4 : null
    let leftSpan = Math.max(leftWidth, !right && ghost ? ghost.width : 0)
    let rightSpan = Math.max(rightWidth, right && ghost ? ghost.width : 0)
    let focusLeft = right ? 0 : -leftWidth
    // แผ่นที่พลิกไปแล้วบังด้านซ้าย ไม้แนวตั้งจึงย้ายไปขวา
    let rulerSide: 'left' | 'right' = right && turned > 0 ? 'right' : 'left'

    return (
      <section class="book" aria-label="ตัวอย่างงานที่จะได้">
        {handle.props.files.length > 1 && (
          <label class="book-file">
            ไฟล์
            <select
              mix={on('change', (event) => {
                fileId = Number(event.currentTarget.value)
                turned = 0
                landscape = []
                handle.update()
                void measure()
              })}
            >
              {handle.props.files.map((option) => (
                <option key={option.id} value={String(option.id)} selected={option.id === fileId}>
                  {option.file.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <div
          class="book-stage"
          data-dragging={drag ? 'true' : undefined}
          mix={[
            on('pointerdown', (event) => {
              if (event.button !== 0 || !ready) return
              event.currentTarget.setPointerCapture(event.pointerId)
              drag = {
                startX: event.clientX,
                width: event.currentTarget.clientWidth * 0.6,
                progress: 0,
              }
              handle.update()
            }),
            on('pointermove', (event) => {
              if (!drag) return
              let progress = (drag.startX - event.clientX) / drag.width
              let canTurn = progress > 0 ? turned < last : turned > 0
              drag.progress = canTurn ? Math.min(1, Math.max(-1, progress)) : 0
              handle.update()
            }),
            on('pointerup', (event) => {
              if (!drag) return
              let { startX, progress } = drag
              drag = null
              if (Math.abs(event.clientX - startX) < CLICK_PIXELS) {
                turn(event.clientX >= spine.getBoundingClientRect().left ? 1 : -1, last)
              } else {
                turn(Math.abs(progress) > TURN_THRESHOLD ? Math.sign(progress) : 0, last)
              }
            }),
            on('pointercancel', () => {
              drag = null
              handle.update()
            }),
          ]}
        >
          <div
            class="book-spine"
            style={{
              '--span': leftSpan + rightSpan,
              '--tallest': Math.max(left?.height ?? 0, right?.height ?? 0, ghost?.height ?? 0),
              '--shift': (leftSpan - rightSpan) / 2,
              '--ruler': showScale ? '30px' : '0px',
            }}
            mix={ref((node) => {
              spine = node as HTMLElement
            })}
          >
            {ready && ghost && (
              <div
                class="a4-outline"
                aria-hidden="true"
                style={{ '--width': ghost.width, '--height': ghost.height, '--left': right ? 0 : -ghost.width }}
              >
                <span>A4</span>
              </div>
            )}
            {ready && showScale && (
              <>
                <Ruler axis="x" length={focus.width} left={focusLeft} top={focus.height / 2} />
                <Ruler
                  axis="y"
                  length={focus.height}
                  left={rulerSide === 'right' ? rightWidth : focusLeft}
                  top={-focus.height / 2}
                  side={rulerSide}
                />
              </>
            )}
            {ready &&
              sheets.map((sheet, index) => {
                // วาดเฉพาะแผ่นที่เห็นและแผ่นถัดไป ไฟล์หลายร้อยหน้าจึงไม่หน่วง
                if (index < turned - 2 || index > turned + 2) return null
                let isTurned = index < turned
                let angle = isTurned ? -180 : 0
                if (drag && drag.progress > 0 && index === turned) angle = drag.progress * -180
                if (drag && drag.progress < 0 && index === turned - 1) {
                  angle = -180 - drag.progress * 180
                }
                return (
                  <div
                    key={`${file.id}-${index}`}
                    class="sheet3d"
                    data-photo={isPhoto(sheet.paper) ? 'true' : undefined}
                    style={{
                      '--width': sizes[index].width,
                      '--height': sizes[index].height,
                      '--angle': `${angle}deg`,
                      '--depth': `${isTurned ? index - turned + 1 : turned - index}px`,
                    }}
                  >
                    <Face
                      file={file}
                      page={sheet.front}
                      side="front"
                      landscape={landscape[sheet.source]}
                      photos={sheet.photos}
                    />
                    <Face
                      file={file}
                      page={sheet.back}
                      side="back"
                      landscape={landscape[sheet.source]}
                    />
                  </div>
                )
              })}
          </div>
        </div>

        <div class="book-caption" role="status">
          {left && describeSide(sheets, turned - 1, 'back', left)}
          {right && describeSide(sheets, turned, 'front', right)}
        </div>
        <div class="book-controls">
          {last > 0 && (
            <>
              <button
                type="button"
                class="button"
                disabled={turned === 0}
                mix={on('click', () => turn(-1, last))}
              >
                พลิกกลับ
              </button>
              <button
                type="button"
                class="button"
                disabled={turned === last}
                mix={on('click', () => turn(1, last))}
              >
                พลิกแผ่น
              </button>
            </>
          )}
          <button
            type="button"
            class="button"
            aria-pressed={showScale ? 'true' : 'false'}
            mix={on('click', () => {
              showScale = !showScale
              handle.update()
            })}
          >
            {showScale ? 'ซ่อนไม้บรรทัด' : 'เทียบขนาดจริง'}
          </button>
        </div>
      </section>
    )
  }
}

function describeSide(
  sheets: Leaf[],
  index: number,
  side: 'front' | 'back',
  size: { width: number; height: number },
) {
  let sheet = sheets[index]
  return (
    <p key={side}>
      <b>
        แผ่นที่ {index + 1}/{sheets.length} {sheet.sides === 2 && (side === 'front' ? 'ด้านหน้า' : 'ด้านหลัง')}
      </b>
      <span>
        หน้า {sheet[side]} · {PAPER_LABELS[sheet.paper]}
        {!isPhoto(sheet.paper) && (sheet.color === 'bw' ? ' ขาวดำ' : ' สี')}
        {sheet.borderless !== undefined && ` ${describeBorder(sheet.borderless)}`}
        {(sheet.copies > 1 || !!sheet.photocopies) &&
          ` · ${isIdPhoto(sheet.paper) ? `${sheet.copies} รูป` : describeCopies(sheet.copies, sheet.photocopies)}`}
        {sheet.laminate && ' · เคลือบ'}
      </span>
      <span>
        {isIdPhoto(sheet.paper) && 'โฟโต้ 4R '}
        {formatCm(size.width)} x {formatCm(size.height)} ซม.
      </span>
      {isIdPhoto(sheet.paper) && (
        <>
          <span>
            แผ่นนี้ {sheet.photos} รูป รูปละ {idPhotoSize(sheet.paper)}
          </span>
          <small>ตัวอย่างการจัดเรียง ร้านจัดและตัดให้</small>
        </>
      )}
    </p>
  )
}

function Face(
  handle: Handle<{
    file: BookFile
    page: number | null
    side: 'front' | 'back'
    landscape: boolean
    photos?: number
  }>,
) {
  let failed = false

  let draw = ref(async (node, removed) => {
    let { file, page, landscape, photos = 0 } = handle.props
    try {
      let { paper } = file.pages[page! - 1]
      if (isIdPhoto(paper)) {
        await drawIdSheet(file.document, page!, node as HTMLCanvasElement, paper, photos, removed)
        return
      }
      // หน้าที่แนวไม่ตรงกับแผ่นต้องหมุน เพราะสองด้านคือกระดาษแผ่นเดียวกัน
      let rotate = (await file.document.isLandscape(page!)) !== landscape
      if (removed.aborted) return
      await file.document.draw(page!, node as HTMLCanvasElement, 1000, removed, rotate)
    } catch {
      if (removed.aborted) return
      failed = true
      handle.update()
    }
  })

  return () => {
    let { file, page, side } = handle.props
    let settings = page === null ? null : effectiveSettings(file.pages[page - 1])
    return (
      <div
        class={`face ${side}`}
        data-color={settings?.color}
        data-border={settings?.borderless === undefined ? undefined : settings.borderless ? 'none' : 'white'}
      >
        {page === null ? (
          <span class="blank">ไม่พิมพ์ด้านหลัง</span>
        ) : failed ? (
          <span class="blank">แสดงหน้านี้ไม่ได้</span>
        ) : (
          <canvas width={0} height={0} role="img" aria-label={`หน้า ${page}`} mix={draw} />
        )}
      </div>
    )
  }
}
