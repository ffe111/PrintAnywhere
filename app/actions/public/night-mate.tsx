import type { Handle } from 'remix/component'

export type Mood = 'awake' | 'worried' | 'printing' | 'happy' | 'asleep'

/** พี่กะดึก: เครื่องปริ้นที่เฝ้าร้านทั้งคืน สีหน้าบอกสถานการณ์ แต่ต้องมีข้อความกำกับเสมอ */
export function NightMate(handle: Handle<{ mood: Mood }>) {
  return () => {
    let { mood } = handle.props
    return (
      <svg class="mate-face" data-mood={mood} viewBox="0 0 120 100" aria-hidden="true">
        <rect x="28" y="4" width="64" height="16" rx="5" fill="#17181a" />
        <rect x="8" y="16" width="104" height="62" rx="15" fill="#fff" stroke="#17181a" stroke-width="5" />

        <MateFeatures mood={mood} />
      </svg>
    )
  }
}

/** ตา ปาก และกระดาษที่ออกจากเครื่อง ใช้วาดทับเครื่องถ่ายในภาพหน้าร้านด้วย */
export function MateFeatures(handle: Handle<{ mood: Mood }>) {
  let clipId = `${handle.id}-mouth`
  return () => {
    let { mood } = handle.props
    let stroke = { fill: 'none', stroke: '#17181a', 'stroke-linecap': 'round' } as const
    return (
      <>
        {mood === 'asleep' && (
          <>
            <path d="M30 43q9 8 18 0M72 43q9 8 18 0" stroke-width="5" {...stroke} />
            <text class="mate-snore" x="98" y="14" font-size="22" font-weight="700" fill="currentColor">
              z
            </text>
          </>
        )}
        {mood === 'happy' && (
          <path d="M30 45q10-14 20 0M70 45q10-14 20 0" stroke-width="5" {...stroke} />
        )}
        {(mood === 'awake' || mood === 'worried' || mood === 'printing') && (
          <g class="mate-eyes">
            <ellipse cx="40" cy="41" rx="8" ry="11" fill="#17181a" />
            <ellipse cx="80" cy="41" rx="8" ry="11" fill="#17181a" />
            <circle cx="43" cy="37" r="3" fill="#fff" />
            <circle cx="83" cy="37" r="3" fill="#fff" />
          </g>
        )}

        {mood === 'happy' && <path d="M50 51q10 9 20 0" stroke-width="4" {...stroke} />}
        {mood === 'worried' && (
          <>
            <path d="M29 28l16-6M91 28l-16-6" stroke-width="5" {...stroke} />
            <path d="M50 55q10-7 20 0" stroke-width="4" {...stroke} />
            <path class="mate-sweat" d="M103 24q7 9 0 13q-7-4 0-13" fill="#2e9fd8" />
          </>
        )}

        <clipPath id={clipId}>
          <rect x="30" y="66" width="60" height="34" />
        </clipPath>
        <g clip-path={`url(#${clipId})`}>
          <g class="mate-paper">
            <path d="M40 66h40v29H40z" fill="#fff" stroke="#17181a" stroke-width="4" />
            <path d="M47 78h26M47 86h16" stroke="#17181a" stroke-width="3" />
          </g>
        </g>
        <rect x="32" y="62" width="56" height="7" rx="3.5" fill="#17181a" />
      </>
    )
  }
}
