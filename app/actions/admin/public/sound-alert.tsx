import { clientEntry, on, type Handle } from 'remix/component'

import { isSoundOn, toggleSound, turnOnSound } from '../../public/sound.ts'

const STORAGE_KEY = 'admin-sound'

/** เสียงเรียกเมื่องานเข้า จำค่าที่ตั้งไว้ และเตือนให้เห็นชัดเมื่อเสียงปิดอยู่ */
export const SoundAlert = clientEntry(import.meta.url, function SoundAlert(handle: Handle) {
  handle.queueTask(() => {
    if (isSoundOn() || localStorage.getItem(STORAGE_KEY) !== 'on') return
    // เบราว์เซอร์ให้เปิดเสียงได้หลังผู้ใช้กดอะไรสักอย่างเท่านั้น จึงเปิดคืนที่การกดครั้งแรก
    let resumed = new AbortController()
    handle.signal.addEventListener('abort', () => resumed.abort())
    for (let type of ['click', 'keydown']) {
      window.addEventListener(
        type,
        (event) => {
          resumed.abort()
          // กดที่ปุ่มเสียงเอง ปล่อยให้ปุ่มจัดการ
          if ((event.target as Element).closest?.('.sound-alert')) return
          turnOnSound()
          handle.update()
        },
        { capture: true, signal: resumed.signal },
      )
    }
  })

  return () => (
    <button
      type="button"
      class="sound-alert"
      aria-pressed={isSoundOn() ? 'true' : 'false'}
      mix={on('click', () => {
        toggleSound()
        localStorage.setItem(STORAGE_KEY, isSoundOn() ? 'on' : 'off')
        handle.update()
      })}
    >
      {isSoundOn() ? (
        <>
          เสียงเปิด<span>อยู่</span>
        </>
      ) : (
        <>
          เปิดเสียง<span>เตือน</span>
        </>
      )}
    </button>
  )
})
