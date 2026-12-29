import { on, type Handle } from 'remix/component'

import { copyText } from './copy-text.ts'

export function CopyButton(handle: Handle<{ text: string | (() => string); label: string }>) {
  let result = ''
  return () => (
    <button
      type="button"
      class="copy"
      aria-label={result || `คัดลอก${handle.props.label}`}
      mix={on('click', async (_event, signal) => {
        let { text } = handle.props
        let copied = await copyText(typeof text === 'function' ? text() : text)
        result = copied ? 'คัดลอกแล้ว' : 'คัดลอกไม่ได้'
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
