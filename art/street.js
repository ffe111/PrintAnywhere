/* ซอยตึกแถวไทย วาดเป็นงานพิมพ์: สีแบน เส้นหมึก เม็ดสกรีน และสีเหลื่อมเส้นเล็กน้อย
   แก้แล้วรัน npm run art:build เพื่อสร้าง public/street ใหม่ */
import { RIDER_LOGOS, LINEMAN_MARK } from '../app/actions/public/rider-logos.ts'
import { NEIGHBORS, STREET_VIEW } from '../app/actions/public/street-shops.ts'
import { lettering } from './lettering.js'

const INK = '#17181a',
  GROUND = 700,
  W = 2600
let seed = 7
const rnd = (a = 1, b = 0) => {
  seed = (seed * 16807) % 2147483647
  return b + (a - b) * (seed / 2147483647)
}
const pick = (a) => a[Math.floor(rnd(a.length))]
const f = (n) => Math.round(n * 10) / 10
/* ตัวหนังสือแปลงเป็นเส้น เพราะไฟล์ภาพ SVG โหลดฟอนต์ของหน้าเว็บไม่ได้ x คือกึ่งกลางคำ */
function word(text, x, y, size, fill) {
  const { path, width } = lettering(text),
    k = size / 1000
  return `<path transform="translate(${f(x - (width * k) / 2)} ${f(y)}) scale(${k} ${-k})" d="${path}" fill="${fill}" stroke="none"/>`
}
/* วัตถุหนึ่งชิ้น: สีพิมพ์เหลื่อมเส้นหมึกเล็กน้อยเหมือนงานซิลค์สกรีน */
class Art {
  constructor(sw = 3, shift = 2) {
    this.fill = ''
    this.line = ''
    this.sw = sw
    this.shift = shift
  }
  add(tag, attr, fill, stroke = INK, sw = this.sw) {
    const a = Object.entries(attr)
      .map(([k, v]) => `${k}="${typeof v === 'number' ? f(v) : v}"`)
      .join(' ')
    if (fill) this.fill += `<${tag} ${a} fill="${fill}"/>`
    if (stroke)
      this.line += `<${tag} ${a}${stroke === INK ? '' : ` stroke="${stroke}"`}${sw === this.sw ? '' : ` stroke-width="${sw}"`}/>`
    return this
  }
  r(x, y, w, h, fill, stroke, sw, rx = 0) {
    return this.add('rect', { x, y, width: w, height: h, rx }, fill, stroke, sw)
  }
  p(d, fill, stroke, sw) {
    return this.add('path', { d }, fill, stroke, sw)
  }
  c(cx, cy, r, fill, stroke, sw) {
    return this.add('circle', { cx, cy, r }, fill, stroke, sw)
  }
  e(cx, cy, rx, ry, fill, stroke, sw) {
    return this.add('ellipse', { cx, cy, rx, ry }, fill, stroke, sw)
  }
  t(x, y, s, size, fill) {
    this.line += word(s, x, y, size, fill)
    return this
  }
  raw(s) {
    this.line += s
    return this
  }
  out() {
    return `<g><g transform="translate(${this.shift} ${this.shift})">${this.fill}</g><g fill="none" stroke="${INK}" stroke-width="${this.sw}" stroke-linejoin="round" stroke-linecap="round">${this.line}</g></g>`
  }
}
const shade = (hex, k) =>
  '#' +
  [1, 3, 5]
    .map((i) =>
      Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')

/* ---- หน้าต่างชั้นบน ---- */
function grille(a, x, y, w, h) {
  for (let i = 1; i < w / 13; i++) a.p(`M${f(x + i * 13)} ${y}v${h}`, null, INK, 1.5)
  a.p(`M${x} ${f(y + h * 0.33)}h${w}M${x} ${f(y + h * 0.66)}h${w}`, null, INK, 1.5)
}
function windowA(a, x, y, w, h, wall) {
  const g = '#5f7488'
  a.r(x, y, w, h, g)
  for (let i = 1; i < 3; i++) a.p(`M${f(x + (w * i) / 3)} ${y}v${h}`, null)
  a.p(`M${x + 5} ${y + h * 0.55}l${w * 0.18} ${-h * 0.4}`, null, '#9fb4c4', 3)
  grille(a, x, y, w, h)
  a.p(`M${x - 9} ${y - 3}h${w + 18}l-7 -13h${-(w + 4)}z`, shade(wall, 0.8))
}
function windowB(a, x, y, w, h) {
  a.r(x, y, w, h, '#d9c7a0')
  a.p(`M${x} ${y}h${w * 0.3}q-6 ${h * 0.5} 2 ${h}H${x}z`, '#b98f73', INK, 2).p(
    `M${x + w} ${y}h${-w * 0.24}q6 ${h * 0.5} -2 ${h}h${w * 0.24}z`,
    '#b98f73',
    INK,
    2,
  )
  a.p(`M${f(x + w / 2)} ${y}v${h}`, null)
  return a
}
function blocks(a, x, y, w, h) {
  a.r(x, y, w, h, '#8d8575')
  const s = h / 4
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < Math.floor(w / s); c++) {
      const cx = x + (c + 0.5) * (w / Math.floor(w / s)),
        cy = y + (r + 0.5) * s
      a.p(
        `M${f(cx)} ${f(cy - s * 0.32)}l${f(s * 0.32)} ${f(s * 0.32)}l${f(-s * 0.32)} ${f(s * 0.32)}l${f(-s * 0.32)} ${f(-s * 0.32)}z`,
        INK,
        null,
      )
    }
}
function ac(a, x, y) {
  a.r(x, y, 46, 30, '#e3dfd2', INK, 2.5, 3)
    .c(x + 17, y + 15, 10.5, '#a9a697', INK, 2)
    .p(
      `M${x + 17} ${y + 6}v18M${x + 8} ${y + 15}h18M${x + 34} ${y + 7}h7M${x + 34} ${y + 13}h7M${x + 34} ${y + 19}h7`,
      null,
      INK,
      1.6,
    )
    .p(`M${x + 5} ${y + 30}v7M${x + 41} ${y + 30}v7M${x + 46} ${y + 22}q12 4 8 26v28`, null, INK, 2)
}
function balcony(a, x, y, w, h) {
  a.r(x + w * 0.2, y, w * 0.6, h - 6, '#4d5a68').p(`M${x + w * 0.5} ${y}v${h - 6}`, null)
  a.p(`M${x + 4} ${y + 10}q${w / 2} 9 ${w - 8} 0`, null, INK, 1.6)
  let cx = x + 12
  const cl = ['#e9e2cf', '#c8564b', '#6f93a8', '#e0b84d', '#e9e2cf']
  for (let i = 0; cx < x + w - 22; i++) {
    const ww = rnd(20, 13),
      hh = rnd(34, 24)
    a.p(
      `M${f(cx)} ${y + 14}h${f(ww)}l${rnd(2, -1).toFixed(1)} ${f(hh)}h${f(-ww)}z`,
      cl[i % 5],
      INK,
      1.8,
    )
    cx += ww + rnd(9, 4)
  }
  a.r(x - 4, y + h - 32, w + 8, 5, '#cfc6b0', INK, 2.5)
  for (let i = 0; i <= w / 11; i++) a.p(`M${f(x + i * 11)} ${y + h - 27}v24`, null, INK, 1.8)
  a.r(x - 6, y + h - 4, w + 12, 7, '#cfc6b0', INK, 2.5)
}
/* ---- ตึกแถวหนึ่งห้อง ---- */
function inside(a, kind, x, y, w, h) {
  const b = GROUND,
    m = x + w / 2
  if (kind === 'food') {
    a.r(x, y, w, 30, '#dce9e4', INK, 2.4)
    for (let i = 0; i < 5; i++)
      a.p(`M${x + 16 + i * 22} ${y}v7q-9 12 0 20q9 -8 0 -20`, i % 2 ? '#d98f4a' : '#efd9a8', INK, 2)
    a.r(x + 6, b - 44, w * 0.48, 44, '#c9d4d6')
      .r(x + 2, b - 51, w * 0.48 + 8, 8, '#eef2f0')
      .e(x + 34, b - 58, 17, 9, '#a9b2b8', INK, 2.6)
    a.p(
      `M${x + w - 60} ${b - 32}h50M${x + w - 52} ${b - 32}v32M${x + w - 18} ${b - 32}v32`,
      null,
      INK,
      4,
    ).r(x + w - 44, b - 42, 12, 10, '#d2232b', INK, 2)
  }
  if (kind === 'bike') {
    for (let i = 0; i < 4; i++)
      a.c(x + 26 + i * 36, y + 24, 14, '#4b4f57', INK, 2.6).c(
        x + 26 + i * 36,
        y + 24,
        6,
        '#f0dfb4',
        INK,
        2,
      )
    a.r(x + w - 52, b - 48, 44, 48, '#c8564b').p(
      `M${x + w - 52} ${b - 34}h44M${x + w - 52} ${b - 20}h44`,
      null,
      INK,
      2.4,
    )
    a.p(`M${x + 14} ${b}l22 -30l22 30M${x + 22} ${b - 32}h64`, null, INK, 4)
  }
  if (kind === 'barber') {
    a.r(x + 12, y + 10, 48, 46, '#cfe3e8')
      .r(x + w - 60, y + 10, 48, 46, '#cfe3e8')
      .p(`M${x + 20} ${y + 46}l16 -26M${x + w - 52} ${y + 46}l16 -26`, null, '#fff', 4)
    for (const c of [x + 36, x + w - 36])
      a.p(`M${c - 17} ${b - 54}h30v26h-30z`, '#c8564b').p(
        `M${c - 21} ${b - 30}h40v10h-40zM${c - 1} ${b - 20}v16M${c - 15} ${b - 3}h30`,
        '#8f3d36',
        INK,
        3,
      )
    a.r(m - 7, y + 4, 14, 40, '#fff', INK, 2.4, 6).p(
      `M${m - 7} ${y + 18}l14 -9M${m - 7} ${y + 31}l14 -9`,
      null,
      '#d2232b',
      4,
    )
  }
  if (kind === 'cafe') {
    a.r(x + 8, y + 8, 66, 40, '#3a4a42', INK, 2.8).p(
      `M${x + 16} ${y + 20}h34M${x + 16} ${y + 29}h44M${x + 16} ${y + 38}h26`,
      null,
      '#e8e0c8',
      2.4,
    )
    a.r(x + w - 86, b - 50, 86, 50, '#8d5f38')
      .r(x + w - 91, b - 57, 91, 9, '#c99a63')
      .r(x + w - 66, b - 86, 40, 29, '#c9ccd1', INK, 2.8, 4)
      .p(`M${x + w - 46} ${b - 70}v9M${x + w - 60} ${b - 77}h22`, null, INK, 2.4)
    a.p(`M${x + 40} ${y}v0M${m + 14} ${y}v14`, null).p(
      `M${m} ${y + 26}q14 -20 28 0z`,
      '#e0b84d',
      INK,
      2.4,
    )
  }
  if (kind === 'wash') {
    for (let i = 0; i < 3; i++) {
      const c = x + 6 + i * ((w - 8) / 3)
      a.r(c, b - 62, (w - 26) / 3, 62, '#eef2f0')
        .c(c + (w - 26) / 6, b - 28, 14, '#7ea2ae', INK, 2.8)
        .p(`M${c + 6} ${b - 52}h12`, null, INK, 2.4)
    }
    a.p(`M${x + 4} ${y + 8}h${w - 8}`, null, INK, 2.4)
    for (let i = 0; i < 5; i++)
      a.p(
        `M${x + 16 + i * 26} ${y + 8}v5l-10 6v22h20v-22z`,
        pick(['#c8564b', '#6f93a8', '#efe8d5', '#e0b84d']),
        INK,
        1.8,
      )
  }
  if (kind === 'drug') {
    a.r(m - 17, y + 4, 34, 34, '#fff', INK, 2.8).p(
      `M${m - 4} ${y + 10}h8v8h8v8h-8v8h-8v-8h-8v-8h8z`,
      '#2d8a56',
      null,
    )
  }
}
function house({
  x,
  w,
  floors,
  color,
  name,
  ups = [],
  kind = 'shelf',
  sign = '#2f3a56',
  signText = '#f3eddc',
  roof,
}) {
  const gh = 164,
    fh = 112,
    top = GROUND - gh - (floors - 1) * fh - 20,
    a = new Art(3)
  a.r(x, top, w, GROUND - top, color)
  a.r(x - 3, top - 10, w + 6, 14, shade(color, 0.86))
  if (roof === 'tank')
    a.p(`M${x + w * 0.6} ${top - 10}v-14h44v14`, '#777264')
      .r(x + w * 0.6 - 4, top - 62, 52, 40, '#8fa7b5', INK, 3, 8)
      .p(`M${x + w * 0.6 - 4} ${top - 48}h52M${x + w * 0.6 - 4} ${top - 36}h52`, null, INK, 1.6)
  if (roof === 'aerial')
    a.p(
      `M${x + w * 0.3} ${top - 10}v-62M${x + w * 0.3 - 20} ${top - 66}h40M${x + w * 0.3 - 15} ${top - 56}h30M${x + w * 0.3 - 10} ${top - 46}h20`,
      null,
      INK,
      2.4,
    )
  if (roof === 'tin')
    a.p(`M${x - 8} ${top - 8}l12 -34h${w - 8}l12 34z`, '#9c6b57').p(
      Array.from(
        { length: Math.floor(w / 16) },
        (_, i) => `M${f(x + 10 + i * 16)} ${top - 40}l${f(-4 + (i * 8) / (w / 16))} 31`,
      ).join(''),
      null,
      INK,
      1.5,
    )
  a.p(
    `M${x + 10} ${top + 6}V${GROUND - gh}M${x + w - 10} ${top + 6}V${GROUND - gh}`,
    null,
    shade(color, 0.7),
    2,
  )
  for (let i = 0; i < floors - 1; i++) {
    const y = top + 16 + i * fh,
      k = ups[i % ups.length],
      iw = w - 52
    a.r(x - 2, y + fh - 13, w + 4, 8, shade(color, 0.88), INK, 2.5)
    if (k === 'A') windowA(a, x + 26, y + 18, iw, 62, color)
    if (k === 'B') windowB(a, x + 30, y + 14, iw - 8, 66)
    if (k === 'C') balcony(a, x + 18, y + 6, w - 36, 88)
    if (k === 'D') blocks(a, x + 24, y + 16, iw + 4, 62)
    if (k === 'E') {
      windowA(a, x + 22, y + 18, iw * 0.55, 60, color)
      ac(a, x + w - 66, y + 40)
    }
    a.p(
      `M${f(x + w * rnd(0.9, 0.7))} ${y + 82}l3 ${f(rnd(22, 9))}M${f(x + w * rnd(0.3, 0.12))} ${y + 82}l-1 ${f(rnd(20, 8))}`,
      null,
      shade(color, 0.66),
      2.5,
    )
  }
  const gy = GROUND - gh
  a.r(x + 4, gy - 4, w - 8, 38, sign).t(x + w / 2, gy + 23, name, 21, signText)
  a.p(`M${x + 2} ${gy + 34}h${w - 4}l9 17H${x - 7}z`, shade(sign, 1.5), INK, 2.6).p(
    Array.from(
      { length: Math.floor(w / 22) },
      (_, i) => `M${f(x + 14 + i * 22)} ${gy + 35}l${f(-4 + (i * 10) / (w / 22))} 15`,
    ).join(''),
    null,
    INK,
    1.5,
  )
  // ในร้านตอนเปิด
  const ox = x + 13,
    oy = gy + 54,
    ow = w - 26,
    oh = GROUND - oy
  a.r(ox, oy, ow, oh, '#f0dfb4')
  inside(a, kind, ox, oy, ow, oh)
  if (kind === 'shelf')
    for (let s = 0; s < 3; s++) {
      a.p(`M${ox} ${oy + 26 + s * 27}h${ow}`, null, INK, 2.4)
      for (let i = 0, bx = ox + 5; bx < ox + ow - 14; i++) {
        const bw = rnd(17, 7),
          bh = rnd(21, 12)
        a.r(
          bx,
          oy + 25 + s * 27 - bh,
          bw,
          bh,
          pick(['#c8564b', '#6f93a8', '#e0b84d', '#7d9a78', '#efe8d5', '#b98f73']),
          INK,
          1.6,
        )
        bx += bw + rnd(4, 0)
      }
    }
  return a.out()
}

/* ---- ร้านเรา ---- */
const SX = 1500,
  SW = 392
function ourUpper() {
  const a = new Art(4, 3),
    x = SX,
    w = SW,
    top = 214,
    wall = '#f3c81c'
  a.r(x, top, w, GROUND - top, wall).r(x - 6, top - 14, w + 12, 18, '#d9ad0c')
  a.p(`M${x + w - 104} ${top - 14}v-15h60v15`, '#777264')
    .r(x + w - 110, top - 84, 72, 56, '#8fa7b5', INK, 3.5, 10)
    .p(`M${x + w - 110} ${top - 65}h72M${x + w - 110} ${top - 47}h72`, null, INK, 2)
  for (const y of [top + 18, top + 126]) {
    a.r(x - 3, y + 92, w + 6, 9, '#d9ad0c', INK, 3)
    windowA(a, x + 34, y + 14, 136, 64, wall)
  }
  ac(a, x + 196, top + 58)
  ac(a, x + 196, top + 166)
  return a
}
function shopFront() {
  const x = SX,
    w = SW,
    gy = 446,
    a = ourUpper()
  // ชั้นสามยังมีคนตื่น
  a.r(x + 262, 214 + 30, 98, 68, '#ffe89a')
    .p(`M${x + 311} 244v68`, null)
    .p(`M${x + 280} 312v-22q0 -14 13 -14t13 14v22`, '#5b4636', INK, 2.6)
    .c(x + 293, 268, 10, '#e8b48c', INK, 2.6)
    .p(`M${x + 283} 265q2 -13 13 -11q10 1 8 13`, INK, INK, 2)
  windowB(a, x + 262, 214 + 138, 98, 68)
  // กล่องไฟ
  a.r(x - 10, gy - 18, w + 20, 72, INK, INK, 5, 4)
  a.raw(
    `<rect x="${x - 2}" y="${gy - 10}" width="${w + 4}" height="56" fill="#ffd60a" stroke="none"/><rect x="${x + 262}" y="${gy - 5}" width="122" height="46" rx="6" fill="#d2232b" stroke="none"/>${word('ถ่ายเอกสารด่วนจี๋', x + 134, gy + 30, 33, INK)}${word('24 ชม.', x + 323, gy + 29, 32, '#fff')}`,
  )
  const oy = gy + 56,
    oh = GROUND - oy,
    ox = x + 16,
    ow = w - 32,
    b = new Art(3.5, 2)
  // ในร้าน
  b.r(ox, oy, ow, oh, '#fff6d2')
  b.p(`M${ox} ${oy + 18}h${ow}`, null, '#d8c58a', 2)
  for (const lx of [ox + 36, ox + 206]) b.r(lx, oy + 7, 118, 8, '#fff', INK, 2.4, 4)
  // ชั้นกระดาษรีม
  for (let r = 0; r < 3; r++) {
    const y = oy + 66 + r * 36
    b.p(`M${ox + 4} ${y}h96`, null, INK, 3)
    for (let i = 0; i < 3; i++) {
      const c = pick(['#d2232b', '#2f7fb8', '#2d8a56', '#f0a51e'])
      b.r(ox + 9 + i * 30, y - 24, 27, 23, '#fffdf3', INK, 2).r(
        ox + 9 + i * 30,
        y - 17,
        27,
        9,
        c,
        null,
      )
    }
  }
  // ป้ายราคาบนผนัง
  b.r(ox + 112, oy + 46, 62, 74, '#fffdf3', INK, 2.6)
  b.t(ox + 143, oy + 64, 'ปริ้น A4', 13, INK)
    .t(ox + 143, oy + 89, '5.-', 26, '#d2232b')
    .p(`M${ox + 122} ${oy + 99}h42M${ox + 122} ${oy + 107}h30`, null, '#8b8570', 2.4)
  // พัดลมติดผนัง
  b.c(ox + ow - 34, oy + 58, 22, '#dfe8ea', INK, 3)
    .c(ox + ow - 34, oy + 58, 5, INK, null)
    .p(`M${ox + ow - 34} ${oy + 80}v10`, null, INK, 4)
  let out = a.out() + b.out()
  // เครื่องถ่าย = พี่กะดึก หน้าตาวาดทับบนเว็บด้วย MateFeatures
  const m = new Art(4, 2),
    mx = ox + 186,
    my = oy + 74
  m.p(`M${mx + 10} ${my - 14}h112l8 14h-128z`, '#3a3d44')
    .r(mx, my, 136, 66, '#fffdf5', INK, 4.5, 12)
    .r(mx + 8, my + 66, 120, GROUND - my - 72, '#d8d4c4', INK, 4)
    .p(`M${mx + 8} ${my + 96}h120M${mx + 56} ${my + 82}h24M${mx + 56} ${my + 110}h24`, null, INK, 3)
  m.r(mx + 104, my + 9, 22, 13, '#3aa0d8', INK, 2.4, 2).c(
    mx + 15,
    my + 14,
    3.6,
    '#2d8a56',
    INK,
    1.5,
  )
  out += m.out()
  // เคาน์เตอร์ กองงานเสร็จแล้ว
  const k = new Art(4, 2)
  k.r(ox + 4, GROUND - 62, 150, 62, '#c98a4b').r(ox - 3, GROUND - 72, 164, 13, '#e9b26d', INK, 4, 3)
  for (let i = 0; i < 4; i++)
    k.r(ox + 18 + (i % 2) * 2, GROUND - 80 - i * 7, 46, 7, '#fffdf3', INK, 2)
  k.p(`M${ox + 92} ${GROUND - 72}v-21h30v21`, '#8fd0c5', INK, 3)
    .p(`M${ox + 107} ${GROUND - 93}l7 -20`, null, '#d2232b', 4)
    .p(`M${ox + 20} ${GROUND - 46}h118v32h-118z`, '#b87a3f', INK, 2.4)
  out += k.out()
  // เสาและขอบหน้าร้าน
  const e = new Art(5, 2)
  e.r(x - 2, gy + 54, 18, GROUND - gy - 54, '#d9ad0c')
    .r(x + w - 16, gy + 54, 18, GROUND - gy - 54, '#d9ad0c')
    .r(x + 3, gy + 56, w - 6, 13, '#8d9298', INK, 3.5)
  out += e.out()
  // กันสาดผ้าใบลาย
  let aw = ''
  const n = 14,
    sw = (w + 34) / n
  for (let i = 0; i < n; i++) {
    const ax = x - 17 + i * sw
    aw += `<path d="M${f(x - 4 + (i * (w + 8)) / n)} ${gy + 54}h${f((w + 8) / n)}L${f(ax + sw)} ${gy + 88}q${f(-sw / 2)} 13 ${f(-sw)} 0z" fill="${i % 2 ? '#fffdf3' : '#d2232b'}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`
  }
  out += aw
  return out
}

function roundSign() {
  const x = SX
  // ป้ายยื่นกลม ทรงเดียวกับโลโก้
  const s = new Art(4, 3)
  s.p(`M${x} 356h-26M${x} 392h-26`, null, INK, 5).c(x - 66, 374, 47, '#17181a', INK, 4)
  s.raw(
    `<circle cx="${x - 66}" cy="374" r="41" fill="#ffd60a" stroke="none"/><circle cx="${x - 66}" cy="374" r="35" fill="#fffdf3" stroke-width="3"/>`,
  )
    .t(x - 66, 377, '24', 28, '#d2232b')
    .t(x - 66, 395, 'ชั่วโมง', 16, INK)
  return s.out()
}
/* ---- ของริมทาง ---- */
function bike(x, y, flip, col) {
  const a = new Art(3.4, 2)
  a.c(18, -15, 14, '#5b5f66')
    .c(18, -15, 5, '#c9ccd1', INK, 2)
    .c(98, -15, 14, '#5b5f66')
    .c(98, -15, 5, '#c9ccd1', INK, 2)
  a.p('M18 -16q4 -22 26 -22h20l14 -14h9l11 37h-14l-11 -16h-16q-8 14 -24 15z', col)
    .p('M12 -44q20 -9 44 -3l-3 10H16z', '#3a3d44')
    .p('M84 -52l-7 -18h-11M80 -62h12', null, INK, 3.6)
    .c(93, -56, 5.5, '#ffe89a', INK, 2.4)
    .p('M44 -14l-9 13', null, INK, 3)
    .p('M66 -30h9', null, '#fff', 2.6)
  return `<g transform="translate(${x} ${y}) scale(${flip ? -1 : 1} 1)">${a.out()}</g>`
}
function pole([x, t]) {
  const a = new Art(3.5, 2)
  a.p(`M${x - 10} ${GROUND + 20}L${x - 6} ${t}h12l4 ${GROUND + 20 - t}z`, '#a49c8b').p(
    `M${x - 52} ${t + 32}h104M${x - 40} ${t + 64}h80`,
    null,
    INK,
    7,
  )
  for (const d of [-46, -24, 24, 46]) a.r(x + d - 4, t + 16, 8, 16, '#8d5a44', INK, 2, 2)
  if (t < 200)
    a.r(x + 9, t + 86, 40, 58, '#7c8890', INK, 3.4, 4).p(
      `M${x + 17} ${t + 86}v-20M${x + 40} ${t + 86}v-20M${x + 12} ${t + 102}h34M${x + 12} ${t + 116}h34M${x + 12} ${t + 130}h34`,
      null,
      INK,
      2.2,
    )
  a.p(`M${x - 8} 498h-36v-27h36`, '#fbf6e6', INK, 2.6)
  a.t(x - 27, 491, 'ซ.40', 15, '#1f5fa8')
  a.p(`M${x - 9} 600h18v56h-18z`, '#e0b84d', INK, 2.4).p(
    `M${x - 8} 614l16 -9M${x - 8} 631l16 -9M${x - 8} 648l16 -9`,
    null,
    INK,
    2.6,
  )
  return a.out()
}
function wires(ps) {
  let d = '',
    t = ''
  const ys = [16, 16, 64, 70, 77]
  ps.slice(0, -1).forEach(([x, a], i) => {
    const [n, b] = ps[i + 1],
      g = n - x
    ys.forEach((y, j) => {
      const sag = (j < 2 ? 20 : 34) + rnd(16, -4),
        y0 = a + y,
        y1 = b + y
      const p = `M${x} ${y0}Q${f(x + g * rnd(0.54, 0.46))} ${f((y0 + y1) / 2 + sag * 2)} ${n} ${f(y1 + rnd(5, -3))}`
      j > 1 ? (t += p) : (d += p)
    })
    t += `M${x + 36} ${a + 84}c22 6 28 50 6 54s-28 -40 -4 -48s38 34 14 50`
  })
  return `<path d="${d}" fill="none" stroke="${INK}" stroke-width="2.2"/><path d="${t}" fill="none" stroke="${INK}" stroke-width="3.6"/>`
}
function plant(x, c = '#2d8a56') {
  const a = new Art(2.8, 2)
  a.p(`M${x - 13} ${GROUND - 24}h26l-4 24h-18z`, '#c8694a').p(
    `M${x} ${GROUND - 24}q-24 -10 -20 -34q16 4 20 24q-6 -28 6 -42q14 18 2 42q6 -18 22 -20q2 22 -30 30`,
    c,
  )
  return a.out()
}
function stools(x) {
  const a = new Art(2.8, 2)
  for (let i = 0; i < 3; i++) {
    const y = GROUND - i * 9
    a.p(`M${x - 15} ${y}l5 -30h22l5 30h-7l-3 -22h-12l-3 22z`, '#d2232b').r(
      x - 13,
      y - 36,
      28,
      7,
      '#e0463c',
      INK,
      2.8,
      2,
    )
  }
  return a.out()
}
function dog(x) {
  const a = new Art(3, 2)
  a.p(`M${x} ${GROUND + 12}q-6 -26 24 -28q22 -2 40 2q20 -6 24 10q2 14 -12 16z`, '#c99a63')
    .p(`M${x + 64} ${GROUND - 12}l4 -11l9 8`, '#8d5f38')
    .p(`M${x + 70} ${GROUND}q4 3 8 0`, null, INK, 2.4)
    .c(x + 87, GROUND + 2, 2.6, INK, null)
    .p(`M${x + 3} ${GROUND + 4}q-15 -2 -13 -15`, null, INK, 4)
    .p(`M${x + 24} ${GROUND - 14}q10 8 6 18`, '#8d5f38', INK, 1.8)
  return a.out()
}
function student(x) {
  const a = new Art(3.2, 2),
    y = GROUND
  a.p(`M${x - 15} ${y + 8}l4 -34h26l4 34h-7l-3 -26h-14l-3 26z`, '#2f7fb8').r(
    x - 14,
    y - 31,
    32,
    7,
    '#3f94d0',
    INK,
    3,
    2,
  )
  a.p(`M${x - 24} ${y - 78}q-14 2 -14 20v24q0 8 10 8h10v-52z`, '#d2232b').p(
    `M${x - 14} ${y - 80}q18 -8 27 4l5 40q-18 9 -34 4z`,
    '#fffdf3',
  )
  a.p(`M${x - 10} ${y - 36}q-3 14 8 13l27 -1l2 30h11l-1 -41q-2 -7 -14 -7z`, '#26345c').p(
    `M${x + 27} ${y + 7}h17q3 -9 -7 -9h-9z`,
    INK,
  )
  a.p(`M${x + 4} ${y - 68}l19 15l15 -9`, null, INK, 9).p(
    `M${x + 4} ${y - 68}l19 15l15 -9`,
    null,
    '#e8b48c',
    4.5,
  )
  a.r(x + 34, y - 76, 8, 17, '#cfeaff', INK, 2.6, 1.5)
    .c(x + 4, y - 97, 15, '#e8b48c')
    .p(`M${x - 12} ${y - 94}q-3 -23 17 -22q17 1 14 15q-8 -5 -17 -4q-2 6 -5 5q-5 -1 -9 6z`, INK)
    .c(x + 12, y - 96, 1.9, INK, null)
    .p(`M${x + 10} ${y - 88}q4 2 6 -1`, null, INK, 2)
  return a.out()
}
function board(x) {
  const a = new Art(3.6, 2),
    y = GROUND + 14
  a.p(`M${x} ${y}l9 -84h52l9 84h-9l-2 -13h-48l-2 13z`, '#c98a4b').p(
    `M${x + 13} ${y - 78}h44l6 58h-56z`,
    '#fff6d2',
    INK,
    3,
  )
  a.t(x + 35, y - 56, 'ปริ้น', 18, INK).t(x + 35, y - 33, 'ได้เลย', 17, '#d2232b')
  return a.out()
}
function bin(x) {
  const a = new Art(3, 2)
  a.p(`M${x} ${GROUND}l-4 -42h40l-4 42z`, '#2d8a56')
    .r(x - 7, GROUND - 50, 46, 9, '#3aa36a', INK, 3, 3)
    .p(`M${x + 9} ${GROUND - 34}v26M${x + 23} ${GROUND - 34}v26`, null, INK, 2)
  return a.out()
}
function cat(x, y) {
  const a = new Art(2.8, 2)
  a.p(`M${x} ${y}q-4 -22 12 -26l-2 -12l8 6h8l8 -6l-1 14q8 8 6 24z`, '#3a3d44').p(
    `M${x + 38} ${y - 2}q18 2 15 -20`,
    null,
    INK,
    5,
  )
  return (
    a.out() +
    `<g fill="#ffd60a"><ellipse cx="${x + 15}" cy="${y - 22}" rx="2" ry="3"/><ellipse cx="${x + 26}" cy="${y - 22}" rx="2" ry="3"/></g>`
  )
}

/* ---- ไรเดอร์ วาดหันขวา พื้นอยู่ที่ y=0 ล้อเป็นภาพแยกเพื่อให้หมุนบนเว็บได้
   Grab วิ่งไปทางซ้ายโดยพลิกทั้งภาพ โลโก้จึงวาดกลับด้านไว้ก่อน ---- */
const LINE_GREEN = '#0ec963',
  GRAB_GREEN = '#00b14f'
function logo({ viewBox, path }, cx, cy, width, mirrored) {
  const [, , w, h] = viewBox.split(' ').map(Number),
    k = width / w
  return `<path transform="translate(${cx} ${cy}) scale(${mirrored ? -k : k} ${k}) translate(${f(-w / 2)} ${f(-h / 2)})" d="${path}" fill="#fff" fill-rule="evenodd" stroke="none"/>`
}
function rider({ main, sleeve, hem, cuff, trim, bikeCol, helmet, base, mark }) {
  const a = new Art(3.8, 2)
  a.p('M14 -14h34l5 -7', null, INK, 7).p('M14 -14h34l5 -7', null, '#b9bdc4', 3)
  // ตัวรถ
  a.p(
    'M12 -40q2 -11 16 -12h46q9 0 13 9l7 13h15l9 -46h13l5 34q2 10 -4 16l-13 -3l-5 12H53q-6 -16 -22 -16t-19 5z',
    bikeCol,
  )
  a.p('M22 -54q26 -7 60 -2l5 7H18z', '#2b2d33')
    .p('M112 -76l-9 -12h-14M118 -78l7 -11', null, INK, 4.5)
    .p('M118 -76h13v13h-10z', '#ffe89a', INK, 2.8)
  a.p('M131 -40l4 20', null, INK, 5)
    .p('M42 -27h40', null, '#fff', 3.5)
    .r(3, -46, 10, 8, '#d2232b', INK, 2.4, 2)
  // กล่องส่งของ
  a.r(-10, -124, 66, 68, main, INK, 4, 5)
    .r(-8, -68, 62, 10, base, INK, 2)
    .p('M-8 -113h62', null, trim, 3)
    .p('M8 -124v-7h30v7', null, INK, 3.4)
  // ขา
  a.p('M58 -60q24 -8 40 2q7 5 3 14l-9 27h13q5 0 5 7h-29q-2 -3 0 -7l6 -23l-31 2z', '#34527f').p(
    'M80 -12h28q3 9 -2 10H80z',
    INK,
  )
  // เสื้อแจ็กเก็ตและแขน
  a.p('M56 -58q-5 -34 9 -50q14 -8 25 2q8 20 3 50q-18 6 -37 -2z', main)
    .p('M56 -80q20 6 39 0q1 12 -2 24q-18 6 -37 -2q-2 -12 0 -22z', hem, INK, 2.4)
    .p('M56 -82q20 6 38 0', null, trim, 3)
  a.p('M80 -98q9 17 15 21l18 -5', null, INK, 16)
    .p('M80 -98q9 17 15 21l14 -4', null, sleeve, 9.5)
    .p('M106 -80l5 -1.5', null, cuff, 9.5)
    .c(114, -83, 6, '#e8b48c', INK, 2.8)
  // หัวและหมวก
  a.p('M78 -112q-2 9 3 13q9 3 14 -4l-1 -10z', '#e8b48c').c(85, -124, 18, '#e8b48c', INK, 3)
  a.p('M65 -121q-1 -25 21 -25q21 0 21 23l-7 1l-14 -1q-2 11 -5 14q-14 0 -16 -12z', helmet)
    .p('M88 -126q15 -2 20 2q0 13 -5 16q-10 -1 -15 -4z', '#a9d3dd', INK, 3)
    .p('M71 -139q6 -5 14 -5', null, trim, 4)
  return a.out() + mark
}
const RIDER_VIEW = '-16 -154 180 158'
const lineman = () =>
  rider({
    main: LINE_GREEN,
    sleeve: LINE_GREEN,
    hem: '#e4e8e8',
    cuff: '#26345c',
    trim: '#f4f6f6',
    bikeCol: '#f4f1e6',
    helmet: LINE_GREEN,
    base: '#26345c',
    mark: logo(LINEMAN_MARK, 23, -90, 33),
  })
const grab = () =>
  rider({
    main: GRAB_GREEN,
    sleeve: '#0b5c33',
    hem: '#0b5c33',
    cuff: '#0b5c33',
    trim: '#e4e8e8',
    bikeCol: '#d2463c',
    helmet: '#2b2d33',
    base: '#0b5c33',
    mark: logo(RIDER_LOGOS.grab, 23, -91, 54, true),
  })
function wheel() {
  return new Art(4, 0)
    .c(0, 0, 17, '#33363c')
    .c(0, 0, 8, '#c9ccd1', INK, 2.4)
    .p('M0 -13v26M-13 0h26', null, '#8b8f97', 2.4)
    .out()
}
function envelope() {
  return new Art(3, 1.5)
    .r(2, 2, 40, 29, '#fffdf3')
    .p('M3 3l19 15l19 -15', null)
    .r(28, 19, 9, 7, '#d2232b', INK, 1.6)
    .out()
}
function fan() {
  return `<path d="M0 0q-14 -4 -9 -17q10 0 9 17q13 -7 17 6q-8 8 -17 -6q-4 14 -17 9q-1 -11 17 -9" fill="#7ea2ae" stroke="${INK}" stroke-width="1.8"/>`
}
function moon() {
  return `<defs><pattern id="d" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#f6efd2"/><circle cx="4" cy="4" r="1.9" fill="#d8c98f"/></pattern></defs><path d="M46 3a39 39 0 1 0 35 50A33 33 0 0 1 46 3z" fill="url(#d)" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`
}

/* ---- เม็ดสกรีน: แสงจากร้านเรา จุดใหญ่ใกล้ร้าน เล็กลงตามระยะ ---- */
function glow() {
  let d = ''
  const cx = SX + SW / 2,
    s = 13
  for (let j = 0; j < 34; j++)
    for (let i = 0; i < 78; i++) {
      const x = cx - 506 + i * s + ((j % 2) * s) / 2,
        y = GROUND - j * s + 4,
        dx = Math.max(0, Math.abs(x - cx) - SW / 2),
        dy = Math.max(0, 520 - y) * 1.5,
        k = 1 - Math.hypot(dx, dy) / 290,
        r = k > 0 ? k * k * 7.2 : 0
      if (r > 0.8 && dx > 0)
        d += `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`
    }
  return `<path d="${d}" fill="#ffd60a"/>`
}
function spill() {
  let d = ''
  const cx = SX + SW / 2
  for (let j = 0; j < 8; j++)
    for (let i = 0; i < 96; i++) {
      const y = GROUND + 6 + j * 11,
        x = cx - 700 + i * 14.6 + (j % 2) * 7.3,
        half = SW / 2 + j * 34,
        k = 1 - Math.max(0, Math.abs(x - cx) - half * 0.75) / 190,
        r = k * (5.8 - j * 0.35)
      if (r > 0.9)
        d += `M${f(x - r * 1.5)} ${f(y)}a${f(r * 1.5)} ${f(r)} 0 1 0 ${f(3 * r)} 0a${f(r * 1.5)} ${f(r)} 0 1 0 ${f(-3 * r)} 0`
    }
  return `<path d="${d}" fill="#ffd60a"/>`
}
function skyline() {
  let d = 'M0 700'
  let x = 0
  while (x < W) {
    const w = rnd(120, 46),
      h = x > 700 && x < 1330 ? rnd(96, 40) : rnd(260, 110) + (x > 1800 ? 110 : 0)
    d += `V${f(620 - h)}h${f(w * 0.4)}v${f(-rnd(26, 0))}h${f(w * 0.3)}v${f(rnd(20, 0))}h${f(w * 0.3)}`
    x += w
  }
  return `<path fill="#8fb9c9" d="${d}V700z"/>`
}
function farLights() {
  let s = ''
  for (let i = 0; i < 70; i++) {
    const x = rnd(W - 20, 20),
      y = rnd(600, x > 1800 ? 330 : x < 700 ? 430 : 590)
    s += `<rect x="${f(x)}" y="${f(y)}" width="6" height="8"/>`
  }
  return `<g fill="#ffe7b0">${s}</g>`
}

/* หน้าตาตึกแถว เรียงตาม NEIGHBORS */
const LOOKS = [
  { floors: 3, color: '#b5c6d3', ups: ['E', 'A'], sign: '#31405f' },
  { floors: 2, color: '#d8c9a3', ups: ['A'], roof: 'tin', sign: '#9d3d33', kind: 'food' },
  { floors: 2, color: '#a9bfae', ups: ['D'], roof: 'aerial', sign: '#2f5d62', kind: 'bike' },
  { floors: 2, color: '#e3b9a4', ups: ['C'], roof: 'aerial', sign: '#2d6b50', kind: 'drug' },
  { floors: 2, color: '#b9c4cf', ups: ['E'], sign: '#2f4a7d' },
  { floors: 1, color: '#d9cfb4', roof: 'tin', sign: '#7a3b52', kind: 'barber' },
  { floors: 1, color: '#a8c3bd', roof: 'aerial', sign: '#3b3f52' },
  { floors: 1, color: '#dcc0c0', roof: 'tin', sign: '#a8552f', kind: 'food' },
  { floors: 2, color: '#cdbf9b', ups: ['C'], sign: '#34506b' },
  {
    floors: 4,
    color: '#b5c6d3',
    ups: ['E', 'B', 'D'],
    roof: 'tank',
    sign: '#3d5a45',
    kind: 'cafe',
  },
  { floors: 3, color: '#e0c4a0', ups: ['A', 'C'], roof: 'aerial', sign: '#6e4a2f' },
  { floors: 3, color: '#b4c7ae', ups: ['B', 'A'], sign: '#2f5d78', kind: 'wash' },
  { floors: 2, color: '#d3b7a6', ups: ['C'], roof: 'tin', sign: '#5a3f6b' },
  { floors: 3, color: '#c3c9b0', ups: ['D', 'E'], sign: '#31405f' },
]
const POLES = [
  [-90, 372],
  [690, 372],
  [1322, 318],
  [2190, 170],
  [2860, 190],
]

const svg = (viewBox, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`

/** ชื่อไฟล์กับเนื้อหาของภาพทุกชั้น */
export function drawStreet() {
  seed = 7
  return {
    'back.svg': svg(
      STREET_VIEW,
      skyline() +
        farLights() +
        NEIGHBORS.map(({ x, width, name }, i) => house({ x, w: width, name, ...LOOKS[i] })).join(
          '',
        ),
    ),
    'kerb.svg': svg(
      STREET_VIEW,
      `<rect x="-260" y="${GROUND}" width="${W + 560}" height="26" fill="#b7af9d" stroke="${INK}" stroke-width="3"/><path d="${Array.from({ length: 52 }, (_, i) => `M${i * 62 - 240} ${GROUND}l-9 26`).join('')}" stroke="${INK}" stroke-width="1.8"/><rect x="-260" y="${GROUND + 26}" width="${W + 560}" height="84" fill="#6a6b70"/><path d="M-260 ${GROUND + 62}h${W + 560}" stroke="#d8d2c0" stroke-width="5" stroke-dasharray="70 54"/>
  ${plant(330)}${stools(744)}${bike(560, GROUND + 16, false, '#2f7fb8')}${bike(820, GROUND + 16, false, '#c8564b')}${bin(1136)}${plant(1330, '#3f7d5a')}${bike(2140, GROUND + 16, true, '#2d8a56')}${plant(2292)}${plant(2466, '#3f7d5a')}${stools(2086)}${cat(1000, GROUND - 164 - 29)}
  ${POLES.map(pole).join('')}`,
    ),
    'glow.svg': svg('976 240 1440 566', glow() + spill()),
    'shop.svg': svg('1480 120 432 590', shopFront()),
    'front.svg': svg(
      STREET_VIEW,
      wires(POLES) + roundSign() + board(SX - 92) + student(SX + SW + 46) + dog(SX - 262),
    ),
    'rider-lineman.svg': svg(RIDER_VIEW, lineman()),
    'rider-grab.svg': svg(RIDER_VIEW, grab()),
    'wheel.svg': svg('-20 -20 40 40', wheel()),
    'envelope.svg': svg('0 0 46 35', envelope()),
    'fan.svg': svg('-20 -20 40 40', fan()),
    'moon.svg': svg('0 0 84 84', moon()),
  }
}
