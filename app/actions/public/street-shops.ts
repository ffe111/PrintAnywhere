/** ร้านสมมติในซอย ใช้ทั้งตอนวาดภาพ (art/) และตอนเลื่อนประตูม้วนบนหน้าเว็บ หน่วยเดียวกับภาพ */
export const NEIGHBORS = [
  { x: -240, width: 196, name: 'ร้านวัสดุ', closes: 18 },
  { x: -40, width: 196, name: 'ข้าวมันไก่', closes: 19 },
  { x: 160, width: 184, name: 'ซ่อมรถ', closes: 18 },
  { x: 348, width: 204, name: 'ร้านยา', closes: 21 },
  { x: 556, width: 190, name: 'เครื่องเขียน', closes: 18 },
  { x: 750, width: 198, name: 'ร้านตัดผม', closes: 20 },
  { x: 952, width: 192, name: 'ถ่ายเอกสาร', closes: 17 },
  { x: 1148, width: 176, name: 'ข้าวแกง', closes: 19 },
  { x: 1328, width: 170, name: 'ร้านปริ้น', closes: 17.5 },
  { x: 1896, width: 194, name: 'ร้านกาแฟ', closes: 18 },
  { x: 2094, width: 186, name: 'ร้านหนังสือ', closes: 20 },
  { x: 2284, width: 200, name: 'ซักรีด', closes: 20 },
  { x: 2488, width: 190, name: 'ซ่อมมือถือ', closes: 19 },
  { x: 2682, width: 190, name: 'ร้านรูป', closes: 19 },
]

/** กรอบของภาพถนนทุกชั้น */
export const STREET_VIEW = '-260 -60 3140 866'
/** ช่องประตูของตึกแถวทุกห้อง */
export const DOOR = { top: 590, bottom: 700, inset: 13 }
