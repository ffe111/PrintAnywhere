import { on, type Handle } from 'remix/component'

import { soundEvents } from '../../public/sound.ts'
import { canNotify, currentMode, enableAlerts, type AlertMode } from './alerts.ts'

export function OrderAlert(handle: Handle) {
  let mode: AlertMode = 'off'
  let notifies = false

  function refresh() {
    mode = currentMode()
    notifies = canNotify() && Notification.permission !== 'denied'
    handle.update()
  }

  handle.queueTask(() => {
    refresh()
    soundEvents.addEventListener('change', refresh, { signal: handle.signal })
  })

  return () => (
    <section class="card order-alert" aria-labelledby="alert-title">
      <div role="status">
        <h2 id="alert-title">{mode === 'off' ? 'มีข่าวแล้วให้เรียกไหม' : 'มีข่าวแล้วจะเรียก'}</h2>
        <p>
          {mode === 'notification' || (mode === 'off' && notifies)
            ? 'เด้งเตือนบนเครื่องนี้เมื่องานเสร็จหรือส่งแล้ว ต้องเปิดหน้านี้ค้างไว้'
            : 'มีเสียงเตือนเมื่องานเสร็จหรือส่งแล้ว ต้องเปิดหน้านี้ค้างไว้'}
        </p>
      </div>
      {mode === 'off' && (
        <button
          type="button"
          class="button primary"
          mix={on('click', async () => {
            // ปุ่มหายไปตั้งแต่เสียงเปิด ก่อนลูกค้าตอบเรื่องขออนุญาต
            await enableAlerts()
            if (!handle.signal.aborted) refresh()
          })}
        >
          เปิดแจ้งเตือน
        </button>
      )}
    </section>
  )
}
