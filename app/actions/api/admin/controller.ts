import { createController, type Middleware } from 'remix/router'

import { getAdminToken } from '../../../data/admin-session.ts'
import { backend } from '../../../data/backend.ts'
import { routes } from '../../../routes.ts'
import type { OrderStatus, ReceiptSettings } from '../../../shared/order.ts'
import type { PriceTable } from '../../../shared/pricing.ts'
import { failure, readJson, receiptPdf, respond } from '../responses.ts'

const requireAdminApi: Middleware = async (context, next) => {
  if (!(await getAdminToken(context.request))) {
    return failure('กรุณาเข้าสู่ระบบก่อนใช้งาน', 401)
  }
  return next()
}

export default createController(routes.adminApi, {
  middleware: [requireAdminApi],
  actions: {
    orders(context) {
      return respond(() => backend.listOrders(context.request.signal))
    },

    async setDiscount(context) {
      let body = await readJson(context.request)
      let total = body?.total
      if (total !== null && (typeof total !== 'number' || !(total > 0))) {
        return failure('ราคาที่ตกลงกันต้องมากกว่า 0 บาท', 400)
      }
      return respond(() =>
        backend.setDiscount(context.params.orderId, total, context.request.signal),
      )
    },

    async setDelivery(context) {
      let fee = (await readJson(context.request))?.fee
      if (typeof fee !== 'number' || !(fee > 0)) return failure('ค่าส่งต้องมากกว่า 0 บาท', 400)
      return respond(() =>
        backend.setDelivery(context.params.orderId, fee, context.request.signal),
      )
    },

    receiptPdf(context) {
      return respond(async () =>
        receiptPdf(await backend.getOrder(context.params.orderId, context.request.signal), 'inline'),
      )
    },

    cancelReceipt(context) {
      return respond(() =>
        backend.cancelReceipt(context.params.orderId, context.request.signal),
      )
    },

    async saveReceiptSettings(context) {
      let { taxId, bank, receiver } = (await readJson(context.request)) ?? {}
      if ([taxId, bank, receiver].some((value) => typeof value !== 'string')) {
        return failure('ข้อมูลใบเสร็จไม่ครบ', 400)
      }
      return respond(() =>
        backend.saveReceiptSettings(
          { taxId, bank, receiver } as ReceiptSettings,
          context.request.signal,
        ),
      )
    },

    async reviewSlip(context) {
      let body = await readJson(context.request)
      if (typeof body?.approved !== 'boolean') {
        return failure('ต้องระบุผลตรวจ และเหตุผลเมื่อสลิปไม่ผ่าน', 400)
      }
      let reason = typeof body.reason === 'string' ? body.reason.trim() : ''
      let review = body.approved ? { approved: true as const } : { approved: false as const, reason }
      return respond(() => backend.reviewSlip(context.params.orderId, review, context.request.signal))
    },

    async advance(context) {
      let body = await readJson(context.request)
      let from = typeof body?.from === 'string' ? body.from.trim() : ''
      if (!from) return failure('ต้องระบุสถานะปัจจุบันของออเดอร์', 400)
      return respond(() =>
        backend.advance(context.params.orderId, from as OrderStatus, context.request.signal),
      )
    },

    async undo(context) {
      let body = await readJson(context.request)
      let eventAt = body?.eventAt
      if (typeof eventAt !== 'string') return failure('ต้องระบุเหตุการณ์ที่จะย้อน', 400)
      return respond(() => backend.undo(context.params.orderId, eventAt, context.request.signal))
    },

    async printed(context) {
      let body = await readJson(context.request)
      let job = body?.job
      let printed = body?.printed
      if (typeof job !== 'string' || typeof printed !== 'boolean') {
        return failure('ไม่พบรายการพิมพ์นี้', 400)
      }
      return respond(() =>
        backend.markPrinted(context.params.orderId, job, printed, context.request.signal),
      )
    },

    file(context) {
      return respond(async () => {
        let res = await backend.streamFile(
          context.params.orderId,
          context.params.fileId,
          context.url.searchParams.has('download'),
          context.request.signal,
        )
        return res ?? new Response('Not Found', { status: 404 })
      })
    },

    slip(context) {
      return respond(async () => {
        let res = await backend.streamSlip(context.params.orderId, context.request.signal)
        return res ?? new Response('Not Found', { status: 404 })
      })
    },

    async savePrices(context) {
      let body = await readJson(context.request)
      if (!body) return failure('ราคาต้องเป็นตัวเลขมากกว่า 0', 400)
      return respond(() => backend.savePrices(body as unknown as PriceTable, context.request.signal))
    },
  },
})
