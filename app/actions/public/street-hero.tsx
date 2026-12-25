import { clientEntry, on, type Handle } from 'remix/component'

import { OrderButton } from './order-button.tsx'
import { bangkokMinutes, formatClock, skyAt } from './sky.ts'
import { Backdrop, Neighbors, Rider, ShopFront } from './street-art.tsx'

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
      let { bright, sunUp, travel, style } = skyAt(minutes)
      let headline = HEADLINES.find((candidate) => hour < candidate.until)!

      return (
        <section
          id={`${handle.id}-street`}
          class={bright ? 'hero scene bright' : 'hero scene'}
          style={style}
          aria-labelledby="hero-title"
        >
          <Backdrop sunUp={sunUp} travel={travel}>
            <Neighbors hour={hour} />
          </Backdrop>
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

          <div class="stage" aria-hidden="true">
            <ShopFront mood="printing" />
            <img src="/street/front.svg" alt="" />
            <span class="sfx snore">z</span>
            <span class="sfx snore">z</span>
            <i class="parcel" />
            <Rider app="lineman" />
            <Rider app="grab" />
          </div>
          <div class="grain" />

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
