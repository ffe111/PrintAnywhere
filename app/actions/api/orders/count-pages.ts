import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs'

import { detectFileType } from '../../../shared/file-type.ts'

/** นับหน้าจากไฟล์จริง เพราะราคาคิดจากจำนวนหน้า คืน null ถ้าไฟล์ใช้ไม่ได้ */
export async function countPages(file: File): Promise<number | null> {
  let type = await detectFileType(file)
  if (type !== 'application/pdf') return type ? 1 : null

  let loading = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    verbosity: VerbosityLevel.ERRORS,
  })
  try {
    return (await loading.promise).numPages
  } catch {
    return null
  } finally {
    await loading.destroy()
  }
}
