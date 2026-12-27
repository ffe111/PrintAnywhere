import type { Handle, RemixNode } from 'remix/component'

import type { RiderApp } from '../../shared/order.ts'
import { MateFeatures, type Mood } from './night-mate.tsx'
import { DOOR, NEIGHBORS, STREET_VIEW } from './street-shops.ts'
import { formatClock } from './sky.ts'

/** ท้องฟ้า ทุกอย่างใน children ถูกย้อมตามเวลาไปด้วย สิ่งที่ไฟเปิดอยู่ให้วางไว้นอกตัวนี้ */
export function Backdrop(handle: Handle<{ sunUp: boolean; travel: number; children?: RemixNode }>) {
  return () => (
    <>
      <div class="backdrop" aria-hidden="true">
        <div class="stars" />
        {handle.props.children}
        <div class="tint" />
      </div>
      <div
        class={handle.props.sunUp ? 'orb' : 'orb moon'}
        style={{ '--travel': handle.props.travel }}
        aria-hidden="true"
      />
    </>
  )
}

/** ตึกแถวรอบข้าง ประตูม้วนปิดตามเวลาของแต่ละร้าน และเปิดแปดโมงเช้า */
export function Neighbors(handle: Handle<{ hour: number }>) {
  let height = DOOR.bottom - DOOR.top
  return () => {
    let { hour } = handle.props
    return (
      <div class="stage">
        <img src="/street/back.svg" alt="" fetchPriority="high" />
        <svg viewBox={STREET_VIEW}>
          <defs>
            <pattern id="slats" width="20" height="7.5" patternUnits="userSpaceOnUse">
              <path d="M0 0h20v7.5H0z" fill="#a7abb0" />
              <path d="M0 6.5h20" stroke="#6b7078" stroke-width="1.8" />
            </pattern>
          </defs>
          {NEIGHBORS.map(({ x, width, name, closes }, index) => {
            let doorWidth = width - DOOR.inset * 2
            return (
              <svg key={name} x={x + DOOR.inset} y={DOOR.top} width={doorWidth} height={height}>
                <g class={hour >= closes || hour < 8 ? 'shutter shut' : 'shutter'}>
                  <rect width={doorWidth} height={height} fill="url(#slats)" />
                  <path d={`M0 ${height - 7}h${doorWidth}`} stroke="#17181a" stroke-width="14" />
                  <g transform={`translate(${doorWidth / 2} 52) rotate(${index % 2 ? 3 : -4})`}>
                    <rect
                      x="-48"
                      y="-16"
                      width="96"
                      height="31"
                      fill="#fbf6e6"
                      stroke="#17181a"
                      stroke-width="2.5"
                    />
                    <text y="7" font-size="19" font-weight="600" text-anchor="middle">
                      ปิด {formatClock(closes * 60)}
                    </text>
                  </g>
                </g>
              </svg>
            )
          })}
        </svg>
        <img src="/street/kerb.svg" alt="" fetchPriority="high" />
      </div>
    )
  }
}

/** ตึกร้านเรา ไฟเปิดเสมอ เครื่องถ่ายเอกสารคือพี่กะดึก */
export function ShopFront(handle: Handle<{ mood: Mood }>) {
  return () => {
    let { mood } = handle.props
    return (
      <div class="our-shop" aria-hidden="true">
        <img class="glow" src="/street/glow.svg" alt="" />
        <img src="/street/shop.svg" alt="" />
        <i class="fan" />
        <svg viewBox="1480 120 432 590">
          <g class="mate-face" data-mood={mood} transform="translate(1706 563)">
            <MateFeatures mood={mood} />
          </g>
        </svg>
        {mood === 'printing' && <div class="sfx printing-sound">ครืดด</div>}
      </div>
    )
  }
}

export function Rider(handle: Handle<{ app: RiderApp }>) {
  return () => (
    <div class="rider" data-app={handle.props.app} aria-hidden="true">
      <div>
        <i class="beam" />
        <i class="wind" />
        <i class="wheel" />
        <i class="wheel" />
        <img src={`/street/rider-${handle.props.app}.svg`} alt="" width={180} height={158} />
      </div>
    </div>
  )
}
