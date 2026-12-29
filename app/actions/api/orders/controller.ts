import {
  FormDataParseError,
  MaxFilesExceededError,
  MaxFileSizeExceededError,
  MaxHeaderSizeExceededError,
  MaxPartsExceededError,
  MaxTotalSizeExceededError,
  MultipartParseError,
  parseFormData,
} from 'remix/form-data-parser'
import { createController } from 'remix/router'

import { backend } from '../../../data/backend.ts'
import { getPayment, renderPaymentQr } from '../../../data/payment.ts'
import { routes } from '../../../routes.ts'
import { detectFileType } from '../../../shared/file-type.ts'
import {
  canPay,
  MAX_COPIES,
  MAX_FILE_MB,
  MAX_FILES,
  MAX_ORDER_MB,
  MAX_SLIP_MB,
  PAPER_LABELS,
  type Receive,
} from '../../../shared/order.ts'
import { isIdPhoto, isIdPhotoCount, type Paper } from '../../../shared/pricing.ts'
import type { PageSettings } from '../../../shared/sheets.ts'
import { failure, readJson, receiptPdf, respond } from '../responses.ts'
import { countPages } from './count-pages.ts'

const MB = 1024 * 1024

export default createController(routes.orderApi, {
  actions: {
    async create(context) {
      let form = await readForm(context.request, MAX_FILES, MAX_FILE_MB, MAX_ORDER_MB)
      if (form instanceof Response) return form

      let rawName = form.get('name')
      let rawPhone = form.get('phone')
      let name = typeof rawName === 'string' ? rawName.trim() : ''
      let phone = typeof rawPhone === 'string' ? rawPhone.trim() : ''
      if (!name) return failure('กรอกชื่อของคุณ', 400)
      if (!phone) return failure('กรอกเบอร์โทรให้ครบ 9-10 หลัก', 400)

      let uploads = form.getAll('files').filter((value) => value instanceof File)
      if (uploads.reduce((sum, file) => sum + file.size, 0) > MAX_ORDER_MB * MB) {
        return failure(`ไฟล์รวมกันต้องไม่เกิน ${MAX_ORDER_MB} MB`, 413)
      }
      let settings = parseSettings(form.get('settings'))
      if (uploads.length === 0 || settings?.length !== uploads.length) {
        return failure('ข้อมูลไฟล์ไม่ครบ ลองสั่งใหม่อีกครั้ง', 400)
      }

      let staple = parseStaple(form.get('staple'), uploads.length)
      if (!staple) return failure('ข้อมูลไฟล์ไม่ครบ ลองสั่งใหม่อีกครั้ง', 400)

      for (let [index, file] of uploads.entries()) {
        let pages = await countPages(file)
        if (pages === null) return failure(`เปิดไฟล์ ${file.name} ไม่ได้`, 400)
        if (pages !== settings[index].length) {
          return failure(`จำนวนหน้าของ ${file.name} ไม่ตรงกับที่ตั้งค่าไว้`, 400)
        }
      }

      return respond(
        () =>
          backend.createOrder({
            name,
            phone,
            files: uploads,
            settings,
            staple,
            askDiscount: form.get('askDiscount') === 'true',
            signal: context.request.signal,
          }),
        201,
      )
    },

    show(context) {
      return respond(async () => {
        let order = await backend.getOrderByToken(context.params.token, context.request.signal)
        return order ?? failure('ไม่พบออเดอร์นี้', 404)
      })
    },

    /** ยอดมาจากออเดอร์ในฐานข้อมูลเสมอ */
    paymentQr(context) {
      return respond(async () => {
        let order = await backend.getOrderByToken(context.params.token, context.request.signal)
        if (!order || !getPayment()) return failure('ไม่พบ QR จ่ายเงิน', 404)
        if (!canPay(order)) return failure('ออเดอร์นี้ยังไม่ถึงขั้นจ่ายเงิน หรือจ่ายไปแล้ว', 409)
        return new Response(new Uint8Array(await renderPaymentQr(order.quote.total)), {
          headers: { 'Cache-Control': 'no-store', 'Content-Type': 'image/png' },
        })
      })
    },

    async slip(context) {
      let form = await readForm(context.request, 1, MAX_SLIP_MB, MAX_SLIP_MB)
      if (form instanceof Response) return form

      let slip = form.get('slip')
      let type = slip instanceof File ? await detectFileType(slip) : null
      if (!(slip instanceof File) || !type || type === 'application/pdf') {
        return failure('สลิปต้องเป็นรูป JPG หรือ PNG', 400)
      }

      let seenTotal = form.get('total')
      return respond(() =>
        backend.submitSlip(
          context.params.token,
          slip,
          typeof seenTotal === 'string' ? seenTotal : null,
          context.request.signal,
        ),
      )
    },

    async discount(context) {
      let body = await readJson(context.request)
      let requested = body?.requested
      if (typeof requested !== 'boolean') return failure('ต้องระบุว่าขอหรือยกเลิกส่วนลด', 400)
      return respond(() =>
        backend.requestDiscount(context.params.token, requested, context.request.signal),
      )
    },

    async issueReceipt(context) {
      let body = await readJson(context.request)
      let { name, address, withDelivery } = body ?? {}
      if (typeof name !== 'string' || typeof address !== 'string') {
        return failure('กรอกชื่อและที่อยู่ในใบเสร็จ', 400)
      }
      return respond(() =>
        backend.issueReceipt(
          context.params.token,
          { name, address, withDelivery: withDelivery === true },
          context.request.signal,
        ),
      )
    },

    receiptPdf(context) {
      return respond(async () =>
        receiptPdf(
          await backend.getOrderByToken(context.params.token, context.request.signal),
          'attachment',
        ),
      )
    },

    async receive(context) {
      let body = await readJson(context.request)
      if (!body) return failure('เลือกวิธีรับเอกสาร', 400)
      return respond(() =>
        backend.chooseReceive(context.params.token, body as unknown as Receive, context.request.signal),
      )
    },
  },
})

async function readForm(request: Request, maxFiles: number, maxFileMb: number, maxTotalMb: number) {
  try {
    return await parseFormData(request, {
      maxFiles,
      maxFileSize: maxFileMb * MB,
      maxTotalSize: (maxTotalMb + 1) * MB,
      maxParts: maxFiles + 10,
    })
  } catch (error) {
    if (error instanceof MaxFileSizeExceededError) return failure(`ไฟล์ต้องไม่เกิน ${maxFileMb} MB`, 413)
    if (error instanceof MaxTotalSizeExceededError) return failure(`ไฟล์รวมกันต้องไม่เกิน ${maxTotalMb} MB`, 413)
    if (error instanceof MaxFilesExceededError || error instanceof MaxPartsExceededError) {
      return failure(`ส่งได้ไม่เกิน ${maxFiles} ไฟล์`, 413)
    }
    if (error instanceof MaxHeaderSizeExceededError) {
      return failure('ข้อมูลส่วนหัวของไฟล์ใหญ่เกินกำหนด', 413)
    }
    if (error instanceof FormDataParseError || error instanceof MultipartParseError) {
      return failure('รับข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง', 400)
    }
    throw error
  }
}

/** ค่าเดียวต่อไฟล์ เรียงตามลำดับไฟล์ ไม่ส่งมาคือไม่เย็บ */
function parseStaple(input: FormDataEntryValue | null, files: number): boolean[] | null {
  if (input === null) return Array(files).fill(false)
  try {
    let flags: unknown = JSON.parse(String(input))
    return Array.isArray(flags) &&
      flags.length === files &&
      flags.every((flag) => typeof flag === 'boolean')
      ? flags
      : null
  } catch {
    return null
  }
}

function parseSettings(input: FormDataEntryValue | null): PageSettings[][] | null {
  if (typeof input !== 'string') return null
  let files: unknown
  try {
    files = JSON.parse(input)
  } catch {
    return null
  }
  if (!Array.isArray(files)) return null

  let parsed: PageSettings[][] = []
  for (let pages of files) {
    if (!Array.isArray(pages) || pages.length === 0) return null
    let file: PageSettings[] = []
    for (let page of pages) {
      let { paper, color, sides, copies, borderless, photocopies, laminate } = page ?? {}
      let valid =
        typeof paper === 'string' &&
        Object.hasOwn(PAPER_LABELS, paper) &&
        (color === 'bw' || color === 'color') &&
        (sides === 1 || sides === 2) &&
        Number.isInteger(copies) &&
        copies >= 1 &&
        copies <= MAX_COPIES &&
        (!isIdPhoto(paper as Paper) || isIdPhotoCount(copies)) &&
        (laminate === undefined || typeof laminate === 'boolean') &&
        (borderless === undefined || typeof borderless === 'boolean') &&
        (photocopies === undefined ||
          (Number.isInteger(photocopies) && photocopies >= 0 && photocopies <= MAX_COPIES))
      if (!valid) return null
      file.push({ paper: paper as PageSettings['paper'], color, sides, copies, borderless, photocopies, laminate })
    }
    parsed.push(file)
  }
  return parsed
}
