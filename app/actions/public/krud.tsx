import type { Handle, RemixNode } from 'remix/component'

/** แถบ "ครืดดด" ที่ตัวหนังสือยาวตามกระดาษที่ไหลออกมา ใช้ทั้งแถบลากและแถบความคืบหน้า */
export function Krud(handle: Handle<{ percent: number; children?: RemixNode }>) {
  return () => {
    let { percent, children } = handle.props
    return (
      <div class="krud">
        <div class="krud-track" aria-hidden="true">
          <div class="krud-fill sfx" style={{ width: `${percent}%` }}>
            <span>ครืด{'ด'.repeat(Math.ceil(percent / 4) + 1)}</span>
          </div>
        </div>
        <div
          class="krud-paper"
          aria-hidden="true"
          style={{ left: `${Math.min(96.5, Math.max(3.5, percent))}%` }}
        />
        {children}
      </div>
    )
  }
}

export function KrudProgress(handle: Handle<{ percent: number; label: string }>) {
  return () => (
    <div
      role="progressbar"
      aria-label={handle.props.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={handle.props.percent}
      class="krud-progress"
    >
      <Krud percent={handle.props.percent} />
    </div>
  )
}
