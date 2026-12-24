// เปิดไฟล์ PDF และรูปในเบราว์เซอร์ เพื่อนับหน้าและวาดพรีวิว ไฟล์ยังไม่ถูกส่งไปเซิร์ฟเวอร์

import type * as PdfJs from 'pdfjs-dist'

import { MAX_FILE_MB } from '../../shared/order.ts'

export interface PrintDocument {
  pageCount: number
  /** วาดหน้าลงแคนวาสโดยด้านยาวสุดไม่เกิน size พิกเซล */
  draw(page: number, canvas: HTMLCanvasElement, size: number, signal: AbortSignal): Promise<void>
  close(): void
}

/** ข้อความแสดงให้ลูกค้าอ่านได้โดยตรง */
export class UnreadableFile extends Error {}

export async function openDocument(file: File): Promise<PrintDocument> {
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    throw new UnreadableFile(`ไฟล์ใหญ่เกิน ${MAX_FILE_MB} MB`)
  }
  // ดูจากเนื้อไฟล์ เพราะนามสกุลอาจไม่ตรงกับของจริง
  let head = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  if (new TextDecoder('latin1').decode(head).includes('%PDF-')) return openPdf(file)

  let isJpeg = head[0] === 0xff && head[1] === 0xd8
  let isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47
  if (isJpeg || isPng) return openImage(file)

  throw new UnreadableFile(
    /\.(docx?|pptx?|xlsx?)$/i.test(file.name)
      ? 'ยังไม่รองรับไฟล์ Office ให้บันทึกเป็น PDF ก่อน'
      : 'รองรับเฉพาะ PDF, JPG และ PNG',
  )
}

let pdfJs: Promise<typeof PdfJs> | undefined

function loadPdfJs() {
  pdfJs ??= (async () => {
    // URL เต็มทำให้ asset server ไม่พยายามรวมไฟล์นี้ เบราว์เซอร์จึงโหลดเมื่อจำเป็นเท่านั้น
    let href = new URL('/pdfjs-dist/build/pdf.min.mjs', location.href).href
    let library: typeof PdfJs = await import(href)
    library.GlobalWorkerOptions.workerSrc = '/pdfjs-dist/build/pdf.worker.min.mjs'
    return library
  })()
  pdfJs.catch(() => {
    pdfJs = undefined
  })
  return pdfJs
}

async function openPdf(file: File): Promise<PrintDocument> {
  let library: typeof PdfJs
  try {
    library = await loadPdfJs()
  } catch {
    throw new UnreadableFile('โหลดตัวอ่าน PDF ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่')
  }

  let loading = library.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: '/pdfjs-dist/cmaps/',
    standardFontDataUrl: '/pdfjs-dist/standard_fonts/',
    wasmUrl: '/pdfjs-dist/wasm/',
    iccUrl: '/pdfjs-dist/iccs/',
    disableWorkerRendering: true,
  } as Parameters<typeof library.getDocument>[0])
  let pdf: PdfJs.PDFDocumentProxy
  try {
    pdf = await loading.promise
  } catch (error) {
    void loading.destroy()
    throw new UnreadableFile(
      (error as Error).name === 'PasswordException'
        ? 'ไฟล์นี้ติดรหัสผ่าน ให้ปลดรหัสก่อน'
        : 'เปิดไฟล์นี้ไม่ได้ ไฟล์อาจเสียหาย',
    )
  }

  return {
    pageCount: pdf.numPages,
    async draw(pageNumber, canvas, size, signal) {
      let page = await pdf.getPage(pageNumber)
      if (signal.aborted) return
      let natural = page.getViewport({ scale: 1 })
      let viewport = page.getViewport({ scale: size / Math.max(natural.width, natural.height) })
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      let task = page.render({ canvas, viewport })
      signal.addEventListener('abort', () => task.cancel(), { once: true })
      await task.promise
    },
    close() {
      void loading.destroy()
    },
  }
}

async function openImage(file: File): Promise<PrintDocument> {
  try {
    let image = await createImageBitmap(file)
    image.close()
  } catch {
    throw new UnreadableFile('เปิดรูปนี้ไม่ได้ ไฟล์อาจเสียหาย')
  }
  return {
    pageCount: 1,
    async draw(_page, canvas, size, signal) {
      let image = await createImageBitmap(file)
      if (!signal.aborted) {
        let scale = Math.min(1, size / Math.max(image.width, image.height))
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        let context = canvas.getContext('2d')!
        context.imageSmoothingQuality = 'high'
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
      }
      image.close()
    },
    close() {},
  }
}
