import { clientEntry, on, type Handle } from 'remix/component'

import { isOrderStarted, openOrder, orderEvents } from './order-launcher.ts'
import { playStamp } from './sound.ts'

const STAMP_MS = 420

export const OrderButton = clientEntry(
  import.meta.url,
  function OrderButton(handle: Handle<{ stamp?: boolean }>) {
    let stamping = false

    handle.queueTask(() => {
      orderEvents.addEventListener('change', () => handle.update(), { signal: handle.signal })
    })

    return () => (
      <span class="order-launch">
        <button
          type="button"
          class="go"
          mix={on('click', async (_event, signal) => {
            playStamp()
            let still = matchMedia('(prefers-reduced-motion: reduce)').matches
            if (handle.props.stamp && !still) {
              stamping = true
              handle.update()
              await new Promise((resolve) => setTimeout(resolve, STAMP_MS))
              if (signal.aborted) return
              stamping = false
              handle.update()
            }
            openOrder()
          })}
        >
          {isOrderStarted() ? 'กลับไปสั่งปริ้นต่อ' : 'สั่งปริ้นเลย'}
        </button>
        {stamping && (
          <span class="sfx stamp" aria-hidden="true">
            ปึ้ง!
          </span>
        )}
      </span>
    )
  },
)
