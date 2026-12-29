// ตัวอย่างแผ่นโฟโต้ 4R ที่เรียงรูปติดบัตร ร้านเป็นคนจัดและตัดจริง

import { ID_PHOTO_MM } from '../../shared/order.ts'
import type { IdPhoto } from '../../shared/pricing.ts'
import type { PrintDocument } from './print-document.ts'

const SHEET_MM = { width: 102, height: 152 }
/** ขอบกระดาษที่เว้นไว้อย่างน้อย และช่องไฟระหว่างรูปสำหรับตัด เป็นมิลลิเมตร */
const MARGIN = 3
const GAP = 2
/** พิกเซลต่อมิลลิเมตร */
const SCALE = 8

export function idPhotosPerSheet(size: IdPhoto): number {
  let { columns, rows } = grid(size)
  return columns * rows
}

function grid(size: IdPhoto) {
  let [width, height] = ID_PHOTO_MM[size]
  let fit = (paper: number, photo: number) =>
    Math.floor((paper - 2 * MARGIN + GAP) / (photo + GAP))
  let columns = fit(SHEET_MM.width, width)
  let rows = fit(SHEET_MM.height, height)
  return {
    width,
    height,
    columns,
    rows,
    // วางทั้งตารางไว้กลางแผ่น
    left: (SHEET_MM.width - columns * (width + GAP) + GAP) / 2,
    top: (SHEET_MM.height - rows * (height + GAP) + GAP) / 2,
  }
}

/** วาดหนึ่งแผ่นที่มี count รูป */
export async function drawIdSheet(
  document: PrintDocument,
  page: number,
  canvas: HTMLCanvasElement,
  size: IdPhoto,
  count: number,
  signal: AbortSignal,
): Promise<void> {
  let photo = canvas.ownerDocument.createElement('canvas')
  await document.draw(page, photo, 900, signal)
  if (signal.aborted) return

  let { width, height, columns, left, top } = grid(size)
  // ครอปให้เต็มกรอบ ชิดด้านบนมากกว่ากลางเพราะใบหน้ามักอยู่ส่วนบน
  let scale = Math.min(photo.width / width, photo.height / height)
  let crop = { width: width * scale, height: height * scale }
  let cropX = (photo.width - crop.width) / 2
  let cropY = (photo.height - crop.height) / 4

  canvas.width = SHEET_MM.width * SCALE
  canvas.height = SHEET_MM.height * SCALE
  let context = canvas.getContext('2d')!
  context.scale(SCALE, SCALE)
  context.fillStyle = '#fff'
  context.fillRect(0, 0, SHEET_MM.width, SHEET_MM.height)
  context.imageSmoothingQuality = 'high'
  context.lineWidth = 0.25
  context.strokeStyle = '#8b929c'
  context.setLineDash([1.5, 1])
  for (let index = 0; index < count; index++) {
    let x = left + (index % columns) * (width + GAP)
    let y = top + Math.floor(index / columns) * (height + GAP)
    context.drawImage(photo, cropX, cropY, crop.width, crop.height, x, y, width, height)
    context.strokeRect(x - GAP / 2, y - GAP / 2, width + GAP, height + GAP)
  }
}
