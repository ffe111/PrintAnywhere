import { on, type Handle } from 'remix/component'

const HOLD_MS = 550

/** ปุ่มที่ต้องกดค้าง ใช้กับการยืนยันเรื่องเงิน กดค้างด้วยปุ่มลัดบนคีย์บอร์ดได้ */
export function HoldButton(
  handle: Handle<{ label: string; shortcut: string; disabled: boolean; onHold: () => void }>,
) {
  let progress = 0
  let holding = false
  let last = 0
  let heldByUser = false

  function step(now: number) {
    if (handle.signal.aborted) return
    let elapsed = Math.min(50, now - last)
    last = now
    progress = Math.min(1, Math.max(0, progress + (holding ? elapsed / HOLD_MS : -elapsed / 200)))
    if (progress === 1) {
      holding = false
      progress = 0
      handle.props.onHold()
    }
    handle.update()
    if (holding || progress > 0) requestAnimationFrame(step)
  }

  function start() {
    if (holding || handle.props.disabled) return
    holding = true
    heldByUser = true
    last = performance.now()
    requestAnimationFrame(step)
  }

  function stop() {
    holding = false
  }

  handle.queueTask(() => {
    let options = { signal: handle.signal }
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === handle.props.shortcut && !event.repeat && acceptsShortcut(event)) start()
      },
      options,
    )
    window.addEventListener(
      'keyup',
      (event) => {
        if (event.key === handle.props.shortcut) stop()
      },
      options,
    )
    window.addEventListener('blur', stop, options)
  })

  return () => (
    <button
      type="button"
      class="action hold"
      disabled={handle.props.disabled}
      style={{ '--held': progress }}
      mix={[
        on('pointerdown', (event) => {
          if (event.button === 0) start()
        }),
        on('pointerup', stop),
        on('pointerleave', stop),
        on('pointercancel', stop),
        on('keydown', (event) => {
          if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) start()
        }),
        on('keyup', stop),
        on('click', (event) => {
          // โปรแกรมอ่านหน้าจอสั่งคลิกโดยไม่มีการกดค้าง จึงยืนยันให้เลย
          if (event.detail === 0 && !heldByUser && !handle.props.disabled) handle.props.onHold()
          heldByUser = false
        }),
      ]}
    >
      <span>
        {handle.props.label} <kbd>{handle.props.shortcut}</kbd>
      </span>
    </button>
  )
}

/** ปุ่มลัดไม่ทำงานระหว่างพิมพ์ หรือเมื่อมีหน้าต่างเปิดทับ */
export function acceptsShortcut(event: KeyboardEvent): boolean {
  let target = event.target as HTMLElement
  let typing = target.closest?.('textarea, input:not([type="checkbox"])')
  return (
    !typing &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !document.querySelector('dialog[open]')
  )
}
