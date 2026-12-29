/**
 * คัดลอกข้อความ คืน false ถ้าเบราว์เซอร์ไม่ยอมทั้งสองวิธี
 * เบราว์เซอร์ในแอปและหน้า HTTP มักปิด Clipboard API จึงใช้ execCommand ก่อน
 * และต้องเรียกทันทีที่ผู้ใช้กด ถ้ารอ promise ก่อน Safari จะไม่ให้คัดลอก
 */
export async function copyText(text: string): Promise<boolean> {
  if (copyWithSelection(text)) return true
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function copyWithSelection(text: string): boolean {
  let focused = document.activeElement
  let field = document.createElement('textarea')
  field.value = text
  // readOnly กันแป้นพิมพ์มือถือเด้ง และ 16px กัน iPhone ซูมหน้า
  field.readOnly = true
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'
  // นอก dialog ที่เปิดอยู่จะโฟกัสไม่ได้
  let container = focused?.closest('dialog') ?? document.body
  container.append(field)
  try {
    field.focus({ preventScroll: true })
    field.setSelectionRange(0, text.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    field.remove()
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
  }
}
