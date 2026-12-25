import * as hb from 'harfbuzzjs'

const FONT = 'https://raw.githubusercontent.com/google/fonts/main/ofl/kanit/Kanit-Bold.ttf'

let response = await fetch(FONT)
if (!response.ok) throw new Error(`โหลดฟอนต์ Kanit ไม่ได้ (${response.status})`)
let font = new hb.Font(new hb.Face(new hb.Blob(await response.arrayBuffer())))

/** เส้นรอบตัวหนังสือที่วางสระและวรรณยุกต์ถูกตำแหน่ง หน่วย 1000 ต่อขนาดตัวอักษร แกน y ชี้ขึ้น */
export function lettering(text) {
  let buffer = new hb.Buffer()
  buffer.addText(text)
  buffer.guessSegmentProperties()
  hb.shape(font, buffer)
  let positions = buffer.getGlyphPositions()
  let path = ''
  let width = 0
  for (let [index, { codepoint }] of buffer.getGlyphInfos().entries()) {
    let { xAdvance, xOffset, yOffset } = positions[index]
    path += shift(font.glyphToPath(codepoint), width + xOffset, yOffset)
    width += xAdvance
  }
  return { path, width }
}

function shift(path, dx, dy) {
  let axis = 0
  return path.replace(/([A-Z])|(-?[\d.]+)/g, (part, command) => {
    if (command) {
      axis = 0
      return part
    }
    return String(Math.round(Number(part) + (axis++ % 2 ? dy : dx)))
  })
}
