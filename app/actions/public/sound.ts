// เสียงประกอบ ปิดไว้จนกว่าลูกค้าจะเปิดเอง เพราะเว็บนี้ถูกใช้ตอนกลางคืน

let audio: AudioContext | null = null

/** ส่ง 'change' เมื่อเปิดหรือปิดเสียง ปุ่มเสียงมีได้หลายที่ในหน้าเดียว */
export const soundEvents = new EventTarget()

export function isSoundOn() {
  return audio !== null
}

export function toggleSound() {
  if (audio) {
    void audio.close()
    audio = null
  } else {
    audio = new AudioContext()
    playStamp()
  }
  soundEvents.dispatchEvent(new Event('change'))
}

/** ครืด: กระดาษไหลออกจากเครื่อง ยิ่ง intensity (0-1) มาก เสียงยิ่งสูง */
export function playFeed(intensity: number) {
  if (audio) playNoise(audio, 0.07, 900 + intensity * 750, 0.25)
}

/** ปึ้ง: ตราประทับ */
export function playStamp() {
  if (!audio) return
  playTone(audio, 170, 48, 0, 0.22, 0.7)
  playNoise(audio, 0.06, 1800, 0.3)
}

/** ก๊อกๆ: มีงานเข้า */
export function playKnock() {
  if (!audio) return
  for (let delay of [0, 0.17]) playTone(audio, 330, 110, delay, 0.1, 0.8)
}

/** ติ๊งต่อง: มีข่าวเรื่องออเดอร์ของลูกค้า */
export function playChime() {
  if (!audio) return
  playTone(audio, 880, 860, 0, 0.35, 0.6)
  playTone(audio, 660, 640, 0.28, 0.6, 0.6)
}

/** แชะ: ติ๊กหนึ่งรายการ */
export function playTick() {
  if (audio) playTone(audio, 1200, 600, 0, 0.05, 0.3)
}

function playTone(
  context: AudioContext,
  from: number,
  to: number,
  delay: number,
  seconds: number,
  loudness: number,
) {
  let start = context.currentTime + delay
  let tone = context.createOscillator()
  let volume = context.createGain()
  tone.frequency.setValueAtTime(from, start)
  tone.frequency.exponentialRampToValueAtTime(to, start + seconds)
  volume.gain.setValueAtTime(loudness, start)
  volume.gain.exponentialRampToValueAtTime(0.001, start + seconds)
  tone.connect(volume).connect(context.destination)
  tone.start(start)
  tone.stop(start + seconds)
}

function playNoise(context: AudioContext, seconds: number, frequency: number, loudness: number) {
  let length = Math.floor(context.sampleRate * seconds)
  let buffer = context.createBuffer(1, length, context.sampleRate)
  let samples = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / length)

  let source = context.createBufferSource()
  let filter = context.createBiquadFilter()
  let volume = context.createGain()
  source.buffer = buffer
  filter.type = 'bandpass'
  filter.frequency.value = frequency
  volume.gain.value = loudness
  source.connect(filter).connect(volume).connect(context.destination)
  source.start()
}
