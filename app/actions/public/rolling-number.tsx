import type { Handle } from 'remix/component'

import { formatBaht } from '../../shared/pricing.ts'

const ROLL_MS = 320

/** ตัวเลขที่วิ่งไปหาค่าใหม่แบบมิเตอร์ */
export function RollingNumber(handle: Handle<{ value: number }>) {
  let target = handle.props.value
  let shown = target
  let frame = 0
  handle.signal.addEventListener('abort', () => cancelAnimationFrame(frame))

  function rollTo(value: number) {
    let from = shown
    let startedAt = performance.now()
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(function step(now) {
      let progress = Math.min(1, (now - startedAt) / ROLL_MS)
      shown = progress === 1 ? value : Math.round(from + (value - from) * (1 - (1 - progress) ** 3))
      handle.update()
      if (progress < 1) frame = requestAnimationFrame(step)
    })
  }

  return () => {
    let { value } = handle.props
    if (value !== target) {
      target = value
      handle.queueTask(() => {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
          shown = value
          handle.update()
        } else {
          rollTo(value)
        }
      })
    }
    return (
      <>
        <span aria-hidden="true">{formatBaht(shown)}</span>
        <span class="visually-hidden">{formatBaht(value)}</span>
      </>
    )
  }
}
