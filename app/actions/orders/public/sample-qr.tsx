// ภาพคล้าย QR สำหรับ mock-up สแกนไม่ได้โดยตั้งใจ เพื่อไม่ให้มีเงินโอนเข้าจริง
// เปลี่ยนเป็น QR พร้อมเพย์ที่ระบุยอดเมื่อต่อหลังบ้านจริง

const SIZE = 25
const CELLS = Array.from({ length: SIZE * SIZE }, (_, index) => {
  let x = index % SIZE
  let y = Math.floor(index / SIZE)
  let inCorner = (x < 8 && y < 8) || (x > SIZE - 9 && y < 8) || (x < 8 && y > SIZE - 9)
  return !inCorner && (x * 7 + y * 13 + x * y * 3) % 5 < 2 ? `M${x} ${y}h1v1h-1z` : ''
}).join('')

export function SampleQr() {
  return () => (
    <svg class="qr" viewBox="-2 -2 29 29" role="img" aria-label="QR ตัวอย่าง สแกนจ่ายไม่ได้">
      <rect x="-2" y="-2" width="29" height="29" fill="#fff" />
      <path d={CELLS} fill="#17181a" />
      {[
        [0, 0],
        [18, 0],
        [0, 18],
      ].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect x={x + 0.5} y={y + 0.5} width="6" height="6" fill="none" stroke="#17181a" />
          <rect x={x + 2} y={y + 2} width="3" height="3" fill="#17181a" />
        </g>
      ))}
      <rect x="1.5" y="9" width="22" height="7" rx="1" fill="#c4262e" />
      <text x="12.5" y="13.8" fill="#fff" font-size="3.5" font-weight="600" text-anchor="middle">
        QR ตัวอย่าง
      </text>
    </svg>
  )
}
