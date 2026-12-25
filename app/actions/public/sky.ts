const BANGKOK_TIME = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Bangkok',
})

/** นาทีนับจากเที่ยงคืนตามเวลาไทย */
export function bangkokMinutes(date: Date): number {
  let [hours, minutes] = BANGKOK_TIME.format(date).split(':').map(Number)
  return hours * 60 + minutes
}

export function formatClock(minutes: number): string {
  let whole = Math.floor(minutes) % 1440
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}

/** ท้องฟ้าของเวลานั้น คืนเป็นตัวแปร CSS และบอกว่าพื้นสว่างพอสำหรับตัวหนังสือสีดำหรือไม่ */
export function skyAt(minutes: number) {
  let hour = (minutes % 1440) / 60
  let night = hour > 12 ? clamp((hour - 17.9) / 1.7) : clamp((6.4 - hour) / 1.2)
  let dusk = Math.max(clamp(1 - Math.abs(hour - 18.2) / 1.3), clamp(1 - Math.abs(hour - 5.9) / 0.9))
  let sunUp = hour >= 6 && hour < 18.4
  let travel = sunUp ? (hour - 6) / 12.4 : ((hour + 5.6) % 24) / 11.6
  return {
    bright: night < 0.15 && dusk < 0.45,
    sunUp,
    travel,
    // ปัดเศษไว้ ทั้งฉากจะได้ไม่ต้องคำนวณสไตล์ใหม่ทุกเฟรม
    style: { '--night': night.toFixed(2), '--dusk': dusk.toFixed(2) },
  }
}

function clamp(value: number) {
  return Math.min(1, Math.max(0, value))
}
