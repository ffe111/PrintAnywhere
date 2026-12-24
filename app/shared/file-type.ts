/** ดูชนิดไฟล์จากเนื้อไฟล์ เพราะชื่อและชนิดที่ส่งมาเชื่อถือไม่ได้ */
export async function detectFileType(
  file: Blob,
): Promise<'application/pdf' | 'image/jpeg' | 'image/png' | null> {
  let head = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  let startsWith = (...bytes: number[]) => bytes.every((byte, index) => head[index] === byte)
  if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (startsWith(0x89, 0x50, 0x4e, 0x47)) return 'image/png'
  // PDF บางไฟล์มีข้อมูลอื่นนำหน้า
  if (new TextDecoder('latin1').decode(head).includes('%PDF-')) return 'application/pdf'
  return null
}
