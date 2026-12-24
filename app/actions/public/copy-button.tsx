import { on, type Handle } from 'remix/component'

export function CopyButton(handle: Handle<{ text: string | (() => string); label: string }>) {
  let result = ''
  return () => (
    <button
      type="button"
      class="copy"
      aria-label={result || `คัดลอก${handle.props.label}`}
      mix={on('click', async (_event, signal) => {
        try {
          let { text } = handle.props
          await navigator.clipboard.writeText(typeof text === 'function' ? text() : text)
          result = 'คัดลอกแล้ว'
        } catch {
          result = 'คัดลอกไม่ได้'
        }
        if (signal.aborted) return
        handle.update()
        await new Promise((resolve) => setTimeout(resolve, 1500))
        if (signal.aborted) return
        result = ''
        handle.update()
      })}
    >
      {result || 'คัดลอก'}
    </button>
  )
}
