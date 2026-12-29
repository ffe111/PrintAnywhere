import type { Handle } from 'remix/component'

/** ป้ายตัวเลขห่างกันเท่านี้ ขีดเล็กทุกครึ่งเซนติเมตร */
const LABEL_EVERY_MM = 50
/** เว้นที่ให้ป้ายความยาวรวมตรงปลาย */
const END_LABEL_MM = 50

/** ไม้บรรทัดวางชิดขอบกระดาษ ยาวเท่าด้านนั้นพอดี ตัวเลขเป็นขนาดจริง */
export function Ruler(
  handle: Handle<{
    axis: 'x' | 'y'
    /** มิลลิเมตร */
    length: number
    /** ตำแหน่งเทียบสันและกึ่งกลางแผ่น เป็นมิลลิเมตร */
    left: number
    top: number
    /** ไม้แนวตั้งอยู่ซ้ายหรือขวาของแผ่น */
    side?: 'left' | 'right'
  }>,
) {
  return () => {
    let { axis, length, left, top, side } = handle.props
    let labels: number[] = []
    for (let at = LABEL_EVERY_MM; at < length - END_LABEL_MM; at += LABEL_EVERY_MM) labels.push(at)
    return (
      <div
        class="ruler"
        data-axis={axis}
        data-side={side}
        aria-hidden="true"
        style={{ '--length': length, '--left': left, '--top': top }}
      >
        <span style={{ '--at': 0 }}>0</span>
        {labels.map((at) => (
          <span key={at} style={{ '--at': at }}>
            {at / 10}
          </span>
        ))}
        <b>{formatCm(length)} ซม.</b>
      </div>
    )
  }
}

export function formatCm(mm: number): string {
  return String(Math.round(mm) / 10)
}
