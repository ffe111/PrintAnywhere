import { ref, type Handle } from 'remix/component'

import { isIdPhoto } from '../../shared/pricing.ts'
import { effectiveSettings, type PageSettings } from '../../shared/sheets.ts'
import type { PrintDocument } from './print-document.ts'

/** หน้าเอกสารบนกระดาษที่เลือก วาดเฉพาะตอนอยู่ใกล้จอ และคืนหน่วยความจำเมื่อเลื่อนผ่านไป */
export function PagePreview(
  handle: Handle<{ document: PrintDocument; page: number; settings: PageSettings; size: number }>,
) {
  let landscape = false
  let state: 'waiting' | 'ready' | 'failed' = 'waiting'

  let drawWhenVisible = ref((node, removed) => {
    let canvas = node as HTMLCanvasElement
    let drawing: AbortController | null = null

    let observer = new IntersectionObserver(
      async ([entry]) => {
        if (!entry.isIntersecting) {
          drawing?.abort()
          drawing = null
          canvas.width = canvas.height = 0
          return
        }
        if (drawing) return
        let current = (drawing = new AbortController())
        let { document, page, size } = handle.props
        try {
          await document.draw(page, canvas, size, current.signal)
          if (current.signal.aborted) return
          landscape = canvas.width > canvas.height
          state = 'ready'
        } catch {
          if (current.signal.aborted) return
          state = 'failed'
        }
        handle.update()
      },
      { rootMargin: '400px' },
    )
    observer.observe(canvas)
    removed.addEventListener('abort', () => {
      drawing?.abort()
      observer.disconnect()
    })
  })

  return () => {
    let { paper, color, borderless } = effectiveSettings(handle.props.settings)
    return (
      <span
        class="paper"
        data-paper={paper}
        data-color={color}
        data-border={borderless === undefined ? undefined : borderless ? 'none' : 'white'}
        data-landscape={landscape && !isIdPhoto(paper) ? 'true' : undefined}
        data-state={state}
      >
        <canvas width={0} height={0} aria-hidden="true" mix={drawWhenVisible} />
        {state === 'failed' && <span>แสดงหน้านี้ไม่ได้</span>}
      </span>
    )
  }
}
