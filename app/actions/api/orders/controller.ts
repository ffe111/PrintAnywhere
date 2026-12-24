import {
  FormDataParseError,
  MaxFilesExceededError,
  MaxFileSizeExceededError,
  MaxPartsExceededError,
  MaxTotalSizeExceededError,
  parseFormData,
} from 'remix/form-data-parser'
import { createController } from 'remix/router'

import { store } from '../../../data/store.ts'
import { routes } from '../../../routes.ts'
import { detectFileType } from '../../../shared/file-type.ts'
import {
  MAX_COPIES,
  MAX_FILE_MB,
  MAX_FILES,
  MAX_ORDER_MB,
  MAX_SLIP_MB,
  PAPER_LABELS,
  type Receive,
} from '../../../shared/order.ts'
import { quote } from '../../../shared/pricing.ts'
import { toJobs, type PageSettings } from '../../../shared/sheets.ts'
import { failure, json, readJson } from '../responses.ts'
import { countPages } from './count-pages.ts'

const MB = 1024 * 1024

export default createController(routes.orderApi, {
  actions: {
    async create(context) {
      let form = await readForm(context.request, MAX_FILES, MAX_FILE_MB, MAX_ORDER_MB)
      if (form instanceof Response) return form

      let name = String(form.get('name') ?? '').trim()
      let phone = formatPhone(String(form.get('phone') ?? ''))
      if (!name || name.length > 100) return failure('กรอกชื่อของคุณ', 400)
      if (!phone) return failure('กรอกเบอร์โทรให้ครบ 9-10 หลัก', 400)

      let uploads = form.getAll('files').filter((value) => value instanceof File)
      let settings = parseSettings(form.get('settings'))
      if (uploads.length === 0 || settings?.length !== uploads.length) {
        return failure('ข้อมูลไฟล์ไม่ครบ ลองสั่งใหม่อีกครั้ง', 400)
      }

      let files = []
      for (let [index, file] of uploads.entries()) {
        let pages = await countPages(file)
        if (pages === null) return failure(`เปิดไฟล์ ${file.name} ไม่ได้`, 400)
        if (pages !== settings[index].length) {
          return failure(`จำนวนหน้าของ ${file.name} ไม่ตรงกับที่ตั้งค่าไว้`, 400)
        }
        let type = (await detectFileType(file))!
        files.push({
          file: new File([file], file.name, { type }),
          pages,
          jobs: toJobs(settings[index]),
        })
      }

      // คิดราคาใหม่จากไฟล์จริงและราคาปัจจุบัน ไม่ใช้ยอดที่ส่งมาจากหน้าเว็บ
      let createdAt = new Date()
      let jobs = files.flatMap((file) => file.jobs)
      let order = await store.createOrder({
        customer: { name, phone },
        files,
        quote: quote(jobs, await store.getPrices(), createdAt),
        createdAt,
      })
      return json({ token: order.token }, 201)
    },

    async show(context) {
      let order = await store.getOrderByToken(context.params.token)
      return order ? json(order) : failure('ไม่พบออเดอร์นี้', 404)
    },

    async slip(context) {
      let { token } = context.params
      if (!(await store.getOrderByToken(token))) return failure('ไม่พบออเดอร์นี้', 404)

      let form = await readForm(context.request, 1, MAX_SLIP_MB, MAX_SLIP_MB)
      if (form instanceof Response) return form
      let slip = form.get('slip')
      let type = slip instanceof File ? await detectFileType(slip) : null
      if (!(slip instanceof File) || !type || type === 'application/pdf') {
        return failure('สลิปต้องเป็นรูป JPG หรือ PNG', 400)
      }

      let order = await store.submitSlip(token, new File([slip], 'slip', { type }))
      return order ? json(order) : failure('ออเดอร์นี้ส่งสลิปไปแล้ว', 409)
    },

    async receive(context) {
      let { token } = context.params
      if (!(await store.getOrderByToken(token))) return failure('ไม่พบออเดอร์นี้', 404)
      let receive = parseReceive(await readJson(context.request))
      if (typeof receive === 'string') return failure(receive, 400)

      let order = await store.chooseReceive(token, receive)
      return order ? json(order) : failure('เปลี่ยนวิธีรับไม่ได้แล้ว ติดต่อร้านทาง LINE', 409)
    },
  },
})

async function readForm(request: Request, maxFiles: number, maxFileMb: number, maxTotalMb: number) {
  try {
    return await parseFormData(request, {
      maxFiles,
      maxFileSize: maxFileMb * MB,
      maxTotalSize: (maxTotalMb + 5) * MB,
      maxParts: maxFiles + 10,
    })
  } catch (error) {
    if (error instanceof MaxFileSizeExceededError) {
      return failure(`ไฟล์ต้องไม่เกิน ${maxFileMb} MB`, 413)
    }
    if (error instanceof MaxTotalSizeExceededError) {
      return failure(`ไฟล์รวมกันต้องไม่เกิน ${maxTotalMb} MB`, 413)
    }
    if (error instanceof MaxFilesExceededError || error instanceof MaxPartsExceededError) {
      return failure(`ส่งได้ไม่เกิน ${maxFiles} ไฟล์`, 413)
    }
    if (error instanceof FormDataParseError) return failure('รับข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง', 400)
    throw error
  }
}

function formatPhone(input: string): string | null {
  let digits = input.replace(/[\s-]/g, '').replace(/^\+66/, '0')
  if (/^0\d{9}$/.test(digits)) return digits.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3')
  if (/^0\d{8}$/.test(digits)) return digits.replace(/(\d{2})(\d{3})(\d{4})/, '$1-$2-$3')
  return null
}

function parseSettings(input: unknown): PageSettings[][] | null {
  let files: unknown
  try {
    files = JSON.parse(String(input))
  } catch {
    return null
  }
  if (!Array.isArray(files)) return null

  let parsed: PageSettings[][] = []
  for (let pages of files) {
    if (!Array.isArray(pages) || pages.length === 0) return null
    let file: PageSettings[] = []
    for (let page of pages) {
      let { paper, color, sides, copies } = page ?? {}
      let valid =
        typeof paper === 'string' &&
        Object.hasOwn(PAPER_LABELS, paper) &&
        (color === 'bw' || color === 'color') &&
        (sides === 1 || sides === 2) &&
        Number.isInteger(copies) &&
        copies >= 1 &&
        copies <= MAX_COPIES
      if (!valid) return null
      file.push({ paper: paper as PageSettings['paper'], color, sides, copies })
    }
    parsed.push(file)
  }
  return parsed
}

/** คืนข้อความเมื่อข้อมูลไม่ครบ */
function parseReceive(body: Record<string, unknown> | null): Receive | string {
  if (body?.method === 'pickup') return { method: 'pickup' }
  if (body?.method !== 'lineman' && body?.method !== 'grab') return 'เลือกวิธีรับเอกสาร'

  if (body.booking === 'customer') return { method: body.method, booking: 'customer' }
  if (body.booking !== 'shop') return 'เลือกว่าจะเรียกไรเดอร์เองหรือให้ร้านเรียก'

  let text = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 500) : '')
  let name = text(body.name)
  let phone = formatPhone(text(body.phone))
  let address = text(body.address)
  if (!name) return 'กรอกชื่อผู้รับ'
  if (!phone) return 'กรอกเบอร์โทรผู้รับให้ครบ 9-10 หลัก'
  if (!address) return 'กรอกที่อยู่สำหรับจัดส่ง'
  return {
    method: body.method,
    booking: 'shop',
    name,
    phone,
    address,
    riderNote: text(body.riderNote),
  }
}
