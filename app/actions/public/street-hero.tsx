import { clientEntry, on, type Handle } from 'remix/component'

import { OrderButton } from './order-button.tsx'
import { bangkokMinutes, formatClock, skyAt } from './sky.ts'
import { Rider, ShopFront, Sky } from './street-art.tsx'

const DAY = 1440
/** แถบเวลาเริ่มหกโมงเช้า เพื่อให้ช่วงกลางคืนต่อเนื่องกัน */
const START = 360
const FRAME_MS = 33
const RESUME_MS = 4000

const HEADLINES: { until: number; text: string }[] = [
  { until: 5, text: 'ต้องใช้เช้านี้ ส่งไฟล์มาได้เลย' },
  { until: 8, text: 'ปริ้นให้ทันก่อนเข้าเรียน ก่อนเข้างาน' },
  { until: 17, text: 'ไม่ต้องรีบก่อนร้านปิด เพราะเราไม่ปิด' },
  { until: 20, text: 'ร้านอื่นเริ่มปิดแล้ว เรายังเปิด' },
  { until: 24, text: 'เขาปิดกันหมดแล้ว เรายังปริ้นอยู่' },
]

/** ร้านสมมติรอบข้าง เปิดแปดโมงเช้า */
const NEIGHBORS = [
  { name: 'ซ่อมมือถือ', closes: 20, height: 196, color: '#6d7f86' },
  { name: 'ร้านหนังสือ', closes: 19, height: 232, color: '#8a6f78' },
  { name: 'เครื่องเขียน', closes: 18, height: 204, color: '#6b7596' },
  { name: 'ถ่ายเอกสาร', closes: 17, height: 224, color: '#7d8b7a' },
  { name: 'ร้านปริ้น', closes: 17.5, height: 212, color: '#86788f' },
  { name: 'ร้านรูป', closes: 19, height: 238, color: '#6f8391' },
  { name: 'ของขวัญ', closes: 20, height: 200, color: '#8d7a66' },
  { name: 'ร้านกาแฟ', closes: 18, height: 226, color: '#738073' },
]

/** ถนนที่เวลาเดินวนเองทั้งวัน จับเลื่อนเองได้ แล้วจะเดินต่อเมื่อปล่อยไว้สักครู่ */
export const StreetHero = clientEntry(
  import.meta.url,
  function StreetHero(handle: Handle<{ now: string }>) {
    let realTime = bangkokMinutes(new Date(handle.props.now))
    let minutes = realTime
    let playing = true
    let heldUntil = 0
    let onScreen = true
    let section: HTMLElement | null = null

    handle.queueTask(() => {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        playing = false
        handle.update()
      }
      section = document.getElementById(`${handle.id}-street`)
      let observer = new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting
      })
      if (section) observer.observe(section)

      let last = performance.now()
      let frame = requestAnimationFrame(function step(now) {
        frame = requestAnimationFrame(step)
        if (now - last < FRAME_MS) return
        // แท็บที่ถูกพักไว้ไม่ควรกระโดดข้ามเวลา
        let seconds = Math.min(0.1, (now - last) / 1000)
        last = now
        if (!playing || !onScreen || now < heldUntil) return
        // มี modal บังอยู่ ไม่ต้องวาดฉากข้างหลัง
        if (document.querySelector('dialog[open]')) return
        let hour = minutes / 60
        // กลางวันเหมือนกันหมด จึงผ่านเร็วกว่าช่วงที่ร้านทยอยปิด
        minutes = (minutes + seconds * (hour >= 9 && hour < 16 ? 70 : 28)) % DAY
        realTime = bangkokMinutes(new Date())
        handle.update()
      })
      handle.signal.addEventListener('abort', () => {
        cancelAnimationFrame(frame)
        observer.disconnect()
      })
    })

    return () => {
      let hour = minutes / 60
      let { bright, sunUp, style } = skyAt(minutes)
      let headline = HEADLINES.find((candidate) => hour < candidate.until)!
      let shops = NEIGHBORS.map(({ name, closes, height, color }) => (
        <div
          key={name}
          class={hour >= closes || hour < 8 ? 'shop closed' : 'shop'}
          style={{ '--height': `${height}px`, '--wall': color }}
        >
          <div class="shop-sign">{name}</div>
          <div class="shop-door">
            <div class="shutter">
              <span>ปิด {formatClock(closes * 60)}</span>
            </div>
          </div>
        </div>
      ))

      return (
        <section
          id={`${handle.id}-street`}
          class={bright ? 'hero scene bright' : 'hero scene'}
          style={style}
          aria-labelledby="hero-title"
        >
          <Sky sunUp={sunUp} />
          <div class="hero-copy">
            <div class="clock" aria-hidden="true">
              <span>{formatClock(minutes)}</span>
              <b>เปิดอยู่</b>
            </div>
            <h1 id="hero-title">
              <span class="visually-hidden">สั่งปริ้นเอกสารออนไลน์ เปิด 24 ชม.</span>
              {HEADLINES.map(({ text }) => (
                <span
                  key={text}
                  class={text === headline.text ? 'headline shown' : 'headline'}
                  aria-hidden="true"
                >
                  {text}
                </span>
              ))}
            </h1>
            <p>ส่งไฟล์ จ่ายเงิน แล้วมารับเองหรือให้ไรเดอร์ไปส่ง</p>
            <div class="hero-actions" id="hero-actions">
              <OrderButton />
              <a href="#calculator">เช็คราคาก่อน</a>
            </div>
          </div>

          <div class="street" aria-hidden="true">
            {shops.slice(0, 4)}
            <ShopFront printing />
            {shops.slice(4)}
          </div>
          <Rider />

          <div class="road">
            <div>
              <span>ตอนนี้ {formatClock(realTime)} น. เราเปิดอยู่</span>
              <button
                type="button"
                mix={on('click', () => {
                  playing = !playing
                  heldUntil = 0
                  handle.update()
                })}
              >
                {playing ? 'หยุดเวลา' : 'ให้เวลาเดิน'}
              </button>
            </div>
            <input
              type="range"
              aria-label="เลื่อนเวลาบนถนน"
              aria-valuetext={`${formatClock(minutes)} น.`}
              min={START}
              max={START + DAY - 1}
              value={String(Math.floor(minutes < START ? minutes + DAY : minutes))}
              mix={[
                on('pointerdown', () => {
                  heldUntil = Infinity
                }),
                on('pointerup', () => {
                  heldUntil = performance.now() + RESUME_MS
                }),
                on('pointercancel', () => {
                  heldUntil = performance.now() + RESUME_MS
                }),
                on('input', (event) => {
                  minutes = Number(event.currentTarget.value) % DAY
                  if (heldUntil !== Infinity) heldUntil = performance.now() + RESUME_MS
                  handle.update()
                }),
              ]}
            />
          </div>
        </section>
      )
    }
  },
)
