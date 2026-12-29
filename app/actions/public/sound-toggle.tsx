import { clientEntry, on, type Handle } from 'remix/component'

import { isSoundOn, soundEvents, toggleSound } from './sound.ts'

export const SoundToggle = clientEntry(import.meta.url, function SoundToggle(handle: Handle) {
  handle.queueTask(() => {
    soundEvents.addEventListener('change', () => handle.update(), { signal: handle.signal })
  })

  return () => (
    <button
      type="button"
      aria-pressed={isSoundOn() ? 'true' : 'false'}
      mix={on('click', () => toggleSound())}
    >
      เสียง: {isSoundOn() ? 'เปิด' : 'ปิด'}
    </button>
  )
})
