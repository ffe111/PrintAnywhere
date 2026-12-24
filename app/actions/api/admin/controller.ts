import { createController } from 'remix/router'

import { store } from '../../../data/store.ts'
import { routes } from '../../../routes.ts'
import type { OrderStatus } from '../../../shared/order.ts'
import { RATE_KEYS, type PriceTable } from '../../../shared/pricing.ts'

// ยังไม่มีการตรวจสิทธิ์ ต้องเพิ่มก่อนใช้งานจริง
export default createController(routes.adminApi, {
  actions: {
    async orders() {
      return json(await store.listOrders())
    },

    async reviewSlip(context) {
      let body = await readJson(context.request)
      let approved = body?.approved
      let reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
      if (typeof approved !== 'boolean' || (!approved && !reason)) {
        return failure('ต้องระบุผลตรวจ และเหตุผลเมื่อสลิปไม่ผ่าน', 400)
      }

      let { orderId } = context.params
      if (!(await store.getOrder(orderId))) return failure('ไม่พบออเดอร์นี้', 404)
      let order = await store.reviewSlip(
        orderId,
        approved ? { approved: true } : { approved: false, reason },
      )
      return order ? json(order) : failure('สลิปนี้ถูกตรวจไปแล้ว', 409)
    },

    async advance(context) {
      let body = await readJson(context.request)
      if (typeof body?.from !== 'string') return failure('ต้องระบุสถานะปัจจุบัน', 400)

      let { orderId } = context.params
      if (!(await store.getOrder(orderId))) return failure('ไม่พบออเดอร์นี้', 404)
      let order = await store.advance(orderId, body.from as OrderStatus)
      return order ? json(order) : failure('สถานะออเดอร์เปลี่ยนไปแล้ว', 409)
    },

    async file(context) {
      let file = await store.readFile(context.params.orderId, context.params.fileId)
      return file ? sendFile(file, context.url.searchParams.has('download')) : notFound()
    },

    async slip(context) {
      let slip = await store.readSlip(context.params.orderId)
      return slip ? sendFile(slip, false) : notFound()
    },

    async savePrices(context) {
      let prices = parsePrices(await readJson(context.request))
      return prices ? json(await store.savePrices(prices)) : failure('ราคาต้องเป็นตัวเลขมากกว่า 0', 400)
    },
  },
})

function json(data: unknown) {
  return Response.json(data, { headers: { 'Cache-Control': 'no-store' } })
}

function failure(message: string, status: number) {
  return Response.json({ message }, { status })
}

function notFound() {
  return new Response('Not Found', { status: 404 })
}

function sendFile(file: File, download: boolean) {
  return new Response(file, {
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': file.type,
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    let body = await request.json()
    return body && typeof body === 'object' ? body : null
  } catch {
    return null
  }
}

function parsePrices(body: Record<string, unknown> | null): PriceTable | null {
  let isPrice = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0
  let input = body as Partial<PriceTable> | null
  let { rates, a4Bulk, nightMinimum } = input ?? {}

  if (!rates || !RATE_KEYS.every((key) => isPrice(rates[key]))) return null
  if (!isPrice(nightMinimum)) return null
  for (let tiers of [a4Bulk?.bw, a4Bulk?.color]) {
    if (!Array.isArray(tiers)) return null
    let valid = tiers.every(
      (tier, index) =>
        isPrice(tier?.price) &&
        Number.isInteger(tier.from) &&
        tier.from > (index === 0 ? 1 : tiers[index - 1].from),
    )
    if (!valid) return null
  }
  return { rates, a4Bulk: a4Bulk!, nightMinimum }
}
