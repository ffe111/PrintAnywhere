import type { Handle, RemixNode } from 'remix/component'

export function Sky(handle: Handle<{ sunUp: boolean }>) {
  return () => (
    <div class="sky" aria-hidden="true">
      <div class="sky-dusk" />
      <div class="sky-night" />
      <div class="stars" />
      <div class={handle.props.sunUp ? 'orb' : 'orb moon'} />
    </div>
  )
}

/** หน้าร้านของเรา ไฟเปิดเสมอ ใส่ children เพื่อเปลี่ยนสิ่งที่อยู่ในร้าน */
export function ShopFront(handle: Handle<{ printing: boolean; children?: RemixNode }>) {
  let clipId = `${handle.id}-slot`
  return () => {
    let { printing, children } = handle.props
    return (
      <div class="our-shop" data-printing={printing ? 'true' : undefined} aria-hidden="true">
        <div class="our-sign">
          <span>
            ด่วนจี๋ <em>24</em> ชม.
          </span>
        </div>
        <div class="awning" />
        <div class="our-window">
          {children ?? (
          <svg viewBox="0 0 176 132">
            <rect x="36" y="10" width="104" height="20" rx="5" fill="#17181a" />
            <rect x="18" y="30" width="140" height="56" rx="9" fill="#fff" stroke="#17181a" stroke-width="5" />
            <rect x="112" y="42" width="32" height="13" rx="3" fill="#2e9fd8" />
            <circle cx="34" cy="48" r="4" fill="#1f9d61" />
            <clipPath id={clipId}>
              <rect x="36" y="74" width="104" height="58" />
            </clipPath>
            <g clip-path={`url(#${clipId})`}>
              <g class="our-paper">
                <rect x="52" y="64" width="72" height="60" fill="#fff" stroke="#17181a" stroke-width="4" />
                <path d="M62 92h52M62 102h52M62 112h32" stroke="#17181a" stroke-width="4" />
              </g>
            </g>
            <rect x="42" y="69" width="92" height="8" rx="4" fill="#17181a" />
          </svg>
          )}
        </div>
        {printing && <div class="sfx printing-sound">ครืดด</div>}
      </div>
    )
  }
}

export function Rider() {
  return () => (
    <svg class="rider" viewBox="0 0 112 84" aria-hidden="true">
      <g fill="#e7e9ef" stroke="#17181a" stroke-width="5">
        <circle cx="24" cy="68" r="12" />
        <circle cx="90" cy="68" r="12" />
      </g>
      <path d="M20 58h42l12-26h10l8 30H70l-6 8H36z" fill="#c4262e" stroke="#17181a" stroke-width="4" />
      <rect x="4" y="22" width="34" height="32" rx="4" fill="#ffd60a" stroke="#17181a" stroke-width="4" />
      <path d="M12 33h18M12 41h12" stroke="#17181a" stroke-width="3" />
      <path d="M44 56V34q0-9 10-9l6 12 16 2" fill="none" stroke="#2b52a0" stroke-width="11" stroke-linecap="round" />
      <circle cx="57" cy="14" r="11" fill="#fff" stroke="#17181a" stroke-width="4" />
      <path d="M58 13h12" stroke="#17181a" stroke-width="5" />
    </svg>
  )
}
