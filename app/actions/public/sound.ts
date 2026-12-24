// เสียงประกอบ ปิดไว้จนกว่าลูกค้าจะเปิดเอง เพราะเว็บนี้ถูกใช้ตอนกลางคืน

let audio: AudioContext | null = null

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
}

/** ครืด: กระดาษไหลออกจากเครื่อง ยิ่ง intensity (0-1) มาก เสียงยิ่งสูง */
export function playFeed(intensity: number) {
  if (audio) playNoise(audio, 0.07, 900 + intensity * 750, 0.25)
}

/** ปึ้ง: ตราประทับ */
export function playStamp() {
  if (!audio) return
  let start = audio.currentTime
  let thump = audio.createOscillator()
  let volume = audio.createGain()
  thump.frequency.setValueAtTime(170, start)
  thump.frequency.exponentialRampToValueAtTime(48, start + 0.16)
  volume.gain.setValueAtTime(0.7, start)
  volume.gain.exponentialRampToValueAtTime(0.001, start + 0.24)
  thump.connect(volume).connect(audio.destination)
  thump.start(start)
  thump.stop(start + 0.25)
  playNoise(audio, 0.06, 1800, 0.3)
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
