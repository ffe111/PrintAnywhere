import { clientEntry, on, type Handle } from 'remix/component'

import { isSoundOn, toggleSound } from './sound.ts'

export const SoundToggle = clientEntry(import.meta.url, function SoundToggle(handle: Handle) {
  return () => (
    <button
      type="button"
      aria-pressed={isSoundOn() ? 'true' : 'false'}
      mix={on('click', () => {
        toggleSound()
        handle.update()
      })}
    >
      เสียง: {isSoundOn() ? 'เปิด' : 'ปิด'}
    </button>
  )
})
