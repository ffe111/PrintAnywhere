import * as assert from 'remix/assert'
import { afterEach, beforeEach, describe, it } from 'remix/test'

import { adminSessionCookie } from '../../../data/admin-session.ts'
import { router } from '../../../router.ts'
import { routes } from '../../../routes.ts'
import { canChooseReceive, canSubmitSlip, describeReceive, nextStatus, type Order, type Receive, workSteps } from '../../../shared/order.ts'
import { DEFAULT_PRICES, quote } from '../../../shared/pricing.ts'
import { toJobs, type PageSettings } from '../../../shared/sheets.ts'

const PAGE: PageSettings = { paper: 'a4', color: 'color', sides: 1, copies: 5 }
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
const ORIGINAL_FETCH = globalThis.fetch
const ORIGINAL_BACKEND_URL = process.env.BACKEND_URL

function formatPhone(input: string): string | null {
  let digits = input.replace(/[\s-]/g, '').replace(/^\+66/, '0')
  if (/^0\d{9}$/.test(digits)) return digits.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3')
  if (/^0\d{8}$/.test(digits)) return digits.replace(/(\d{2})(\d{3})(\d{4})/, '$1-$2-$3')
  return null
}

function makePdf(pageCount: number, name = 'sample.pdf') {
  let objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pageCount} /Kids [${Array.from({ length: pageCount }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (let page = 1; page <= pageCount; page++) {
    let text = `BT /F1 24 Tf 72 740 Td (Page ${page}) Tj ET`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${3 + page * 2} 0 R >>`,
      `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    )
  }
  let pdf = '%PDF-1.4\n'
  let offsets = objects.map((body, index) => {
    let offset = pdf.length
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  let xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new File([pdf], name, { type: 'application/pdf' })
}

function createFakeGoBackend() {
  let orders: Order[] = []
  let seq = 1041

  let install = () => {
    process.env.BACKEND_URL = 'http://go.local'
    globalThis.fetch = async (input, init) => {
      let path = new URL(String(input)).pathname
      let json = (data: unknown) => Response.json({ ok: true, result: data })
      let fail = (code: string, message: string, status = 200) =>
        Response.json(
          {
            ok: false,
            error: code === 'VALIDATION' ? { code, message, items: [message] } : { code, message },
          },
          { status },
        )
      let requireAuth = () =>
        new Headers(init?.headers).get('Authorization')?.startsWith('Bearer ') ? null : fail('UNAUTHORIZED', 'unauthorized')

      if (path === '/price.get') return json(DEFAULT_PRICES)
      if (path === '/order.create') {
        let form = init?.body as FormData
        let name = String(form.get('name') ?? '').trim()
        let phone = formatPhone(String(form.get('phone') ?? ''))
        if (!name || name.length > 100) return fail('VALIDATION', 'กรอกชื่อของคุณ', 400)
        if (!phone) return fail('VALIDATION', 'กรอกเบอร์โทรให้ครบ 9-10 หลัก', 400)
        let settings = JSON.parse(String(form.get('settings') ?? '[]')) as PageSettings[][]
        let files = form.getAll('files').filter((v) => v instanceof File)
        let now = new Date()
        let mapped = files.map((file, i) => ({
          id: `f${i + 1}`,
          name: file.name,
          pages: settings[i].length,
          jobs: toJobs(settings[i]),
          staple: (JSON.parse(String(form.get('staple'))) as boolean[])[i],
        }))
        let order: Order = {
          id: `PA-${seq++}`,
          token: crypto.randomUUID(),
          createdAt: now.toISOString(),
          status: 'awaiting_payment',
          customer: { name, phone },
          receive: null,
          discount: form.get('askDiscount') === 'true' ? 'requested' : null,
          files: mapped,
          quote: quote(mapped.flatMap((f) => f.jobs), DEFAULT_PRICES, now),
          events: [{ at: now.toISOString(), type: 'ordered' }],
          printed: [],
          receipt: null,
        }
        orders.unshift(order)
        return json({ token: order.token })
      }
      if (path === '/order.getByToken') {
        let { token } = JSON.parse(String(init?.body)) as { token: string }
        let found = orders.find((o) => o.token === token)
        return found ? json(found) : fail('NOT_FOUND', 'ไม่พบออเดอร์นี้')
      }
      if (path === '/order.submitSlip') {
        let form = init?.body as FormData
        if (!(form.get('slip') instanceof File)) return fail('VALIDATION', 'สลิปต้องเป็นรูป JPG หรือ PNG', 400)
        let token = String(form.get('token') ?? '')
        let order = orders.find((o) => o.token === token)
        if (!order) return fail('NOT_FOUND', 'ไม่พบออเดอร์นี้')
        let seenTotal = form.get('total')
        if (seenTotal && Number(seenTotal) !== order.quote.total) return fail('CONFLICT', 'ร้านปรับราคาให้แล้ว')
        if (!canSubmitSlip(order.status)) return fail('CONFLICT', 'ออเดอร์นี้ส่งสลิปไปแล้ว')
        if (!order.receive) return fail('CONFLICT', 'เลือกวิธีรับเอกสารก่อนจ่ายเงิน')
        if (order.status === 'awaiting_payment') {
          orders = [order, ...orders.filter((other) => other !== order)]
        }
        order.status = 'slip_review'
        order.events.push({ at: new Date().toISOString(), type: 'slip_uploaded' })
        return json(order)
      }
      if (path === '/order.requestDiscount') {
        let { token, requested } = JSON.parse(String(init?.body)) as { token: string; requested: boolean }
        let order = orders.find((o) => o.token === token)
        if (!order) return fail('NOT_FOUND', 'ไม่พบออเดอร์นี้')
        order.discount = requested ? 'requested' : null
        return json(order)
      }
      if (path === '/order.chooseReceive') {
        let { token, receive: raw } = JSON.parse(String(init?.body)) as { token: string; receive: Record<string, unknown> }
        let normalized: Receive
        if (raw?.method === 'pickup') {
          normalized = { method: 'pickup' }
        } else if (raw?.method !== 'lineman' && raw?.method !== 'grab') {
          return fail('VALIDATION', 'เลือกวิธีรับเอกสาร', 400)
        } else if (raw.booking === 'customer') {
          normalized = { method: raw.method, booking: 'customer' }
        } else if (raw.booking !== 'shop') {
          return fail('VALIDATION', 'เลือกว่าจะเรียกไรเดอร์เองหรือให้ร้านเรียก', 400)
        } else {
          let name = typeof raw.name === 'string' ? raw.name.trim() : ''
          let phone = formatPhone(typeof raw.phone === 'string' ? raw.phone : '')
          let address = typeof raw.address === 'string' ? raw.address.trim() : ''
          let riderNote = typeof raw.riderNote === 'string' ? raw.riderNote.trim() : ''
          if (!name || !phone || !address) return fail('VALIDATION', 'ข้อมูลผู้รับไม่ครบ', 400)
          normalized = riderNote
            ? { method: raw.method, booking: 'shop', name, phone, address, riderNote }
            : { method: raw.method, booking: 'shop', name, phone, address }
        }
        let order = orders.find((o) => o.token === token)
        if (!order) return fail('NOT_FOUND', 'ไม่พบออเดอร์นี้')
        if (!canChooseReceive(order.status)) return fail('CONFLICT', 'เปลี่ยนวิธีรับไม่ได้แล้ว')
        order.receive = normalized
        order.events.push({ at: new Date().toISOString(), type: 'receive_chosen', note: describeReceive(normalized) })
        return json(order)
      }
      if (path === '/order.list') {
        let denied = requireAuth()
        if (denied) return denied
        let paid = orders.filter((o) => o.status !== 'awaiting_payment')
        return json({ items: paid, page: 1, perPage: 100, next: false })
      }
      if (path === '/order.reviewSlip') {
        let denied = requireAuth()
        if (denied) return denied
        let { id, approved, reason } = JSON.parse(String(init?.body)) as {
          id: string
          approved: boolean
          reason?: string
        }
        let order = orders.find((o) => o.id === id)
        if (!order) return fail('NOT_FOUND', 'ไม่พบออเดอร์นี้')
        if (order.status !== 'slip_review') return fail('CONFLICT', 'ตรวจสลิปไปแล้ว')
        if (!approved && !reason?.trim()) return fail('VALIDATION', 'ระบุเหตุผล', 400)
        order.status = approved ? 'printing' : 'slip_rejected'
        return json(order)
      }
      if (path === '/order.advance') {
        let denied = requireAuth()
        if (denied) return denied
        let { id, from } = JSON.parse(String(init?.body)) as { id: string; from: Order['status'] }
        let order = orders.find((o) => o.id === id)
        if (!order) return fail('NOT_FOUND', 'ไม่พบออเดอร์นี้')
        let next = nextStatus(order)
        if (order.status !== from || !next) return fail('CONFLICT', 'เปลี่ยนสถานะไม่ได้')
        order.status = next
        return json(order)
      }
      throw new Error(`unexpected Go call ${path}`)
    }
  }

  return {
    install,
    getByToken: (token: string) => orders.find((o) => o.token === token) ?? null,
    listPaid: () => orders.filter((o) => o.status !== 'awaiting_payment'),
  }
}

function send(href: string, method: string, body: BodyInit, headers?: HeadersInit) {
  return router.fetch(new Request(new URL(href, 'http://localhost'), { method, body, headers }))
}

function photo(name = 'photo.jpg') {
  return new File([JPEG_BYTES], name, { type: 'image/jpeg' })
}

function orderForm(files: File[], settings: unknown, contact = { name: 'ทดสอบ', phone: '0800000009' }) {
  let form = new FormData()
  form.set('name', contact.name)
  form.set('phone', contact.phone)
  form.set('settings', JSON.stringify(settings))
  for (let file of files) form.append('files', file)
  return form
}

async function placeOrder() {
  let response = await send(routes.orderApi.create.href(), 'POST', orderForm([photo()], [[PAGE]]))
  assert.equal(response.status, 201)
  return (await response.json()) as { token: string }
}

async function submitSlip(token: string, slip?: File) {
  let form = new FormData()
  form.set('slip', slip ?? photo('slip.jpg'))
  return send(routes.orderApi.slip.href({ token }), 'POST', form)
}

async function adminCookie() {
  return (await adminSessionCookie.serialize('admin-tok')).split(';')[0]
}

async function adminPost(href: string, body: unknown) {
  return send(href, 'POST', JSON.stringify(body), {
    Cookie: await adminCookie(),
    'Content-Type': 'application/json',
  })
}

/** เลือกรับที่ร้านแล้วจ่าย */
async function pay(token: string) {
  assert.equal((await chooseReceive(token, { method: 'pickup' })).status, 200)
  assert.equal((await submitSlip(token)).status, 200)
}

function chooseReceive(token: string, body: unknown) {
  return send(routes.orderApi.receive.href({ token }), 'PUT', JSON.stringify(body))
}

/** QR พร้อมเพย์สมมติ เบอร์ 000-000-0000 */
const TEST_QR = '00020101021129370016A0000006770101110113006600000000053037645802TH630456EA'

describe('customer order API', () => {
  let backend: ReturnType<typeof createFakeGoBackend>

  beforeEach(() => {
    backend = createFakeGoBackend()
    backend.install()
  })

  afterEach(() => {
    globalThis.fetch = ORIGINAL_FETCH
    if (ORIGINAL_BACKEND_URL === undefined) delete process.env.BACKEND_URL
    else process.env.BACKEND_URL = ORIGINAL_BACKEND_URL
  })

  it('takes a slip only after the customer chooses how to receive the order', async () => {
    let { token } = await placeOrder()
    let order = backend.getByToken(token)!
    assert.equal(order.status, 'awaiting_payment')
    assert.equal(order.customer.phone, '080-000-0009')
    assert.ok(order.quote.total >= 50)
    assert.ok(!backend.listPaid().some((other) => other.id === order.id))

    assert.equal((await submitSlip(token)).status, 409)
    await pay(token)
    assert.equal(backend.listPaid()[0].id, order.id)
    assert.equal((await submitSlip(token)).status, 409)
  })

  it('asks for a discount while ordering, or later, and can stop waiting', async () => {
    let form = orderForm([photo()], [[PAGE]])
    form.set('askDiscount', 'true')
    let { token } = (await (await send(routes.orderApi.create.href(), 'POST', form)).json()) as { token: string }
    assert.equal(backend.getByToken(token)!.discount, 'requested')

    let href = routes.orderApi.discount.href({ token })
    assert.equal((await send(href, 'PUT', JSON.stringify({ requested: false }))).status, 200)
    assert.equal(backend.getByToken(token)!.discount, null)
    assert.equal((await send(href, 'PUT', JSON.stringify({}))).status, 400)
  })

  it('refuses a slip when the customer has not seen the current total', async () => {
    let { token } = await placeOrder()
    let form = new FormData()
    form.set('slip', photo('slip.jpg'))
    form.set('total', '1')
    assert.equal((await send(routes.orderApi.slip.href({ token }), 'POST', form)).status, 409)
  })

  it('counts PDF pages itself instead of trusting the browser', async () => {
    let create = (pages: number) =>
      send(routes.orderApi.create.href(), 'POST', orderForm([makePdf(7)], [Array(pages).fill(PAGE)]))
    assert.equal((await create(1)).status, 400)
    assert.equal((await create(7)).status, 201)
  })

  it('passes the staple choice of each file to the shop', async () => {
    let create = (staple?: string) => {
      let form = orderForm([photo('a.jpg'), photo('b.jpg')], [[PAGE], [PAGE]])
      if (staple) form.set('staple', staple)
      return send(routes.orderApi.create.href(), 'POST', form)
    }
    let stapled = async (response: Response) =>
      backend.getByToken(((await response.json()) as { token: string }).token)!.files.map((file) => file.staple)
    assert.deepEqual(await stapled(await create('[false,true]')), [false, true])
    assert.deepEqual(await stapled(await create()), [false, false])
    for (let bad of ['[true]', '["yes",true]', 'nope']) assert.equal((await create(bad)).status, 400)
  })

  it('keeps photocopies apart from printed sets', async () => {
    let form = orderForm([photo()], [[{ ...PAGE, color: 'bw', copies: 1, photocopies: 4 }]])
    let { token } = (await (await send(routes.orderApi.create.href(), 'POST', form)).json()) as { token: string }
    let { files, quote } = backend.getByToken(token)!
    assert.equal(files[0].jobs[0].photocopies, 4)
    assert.deepEqual(workSteps(files[0]).map(({ key, sheets }) => [key, sheets]), [['f1:0', 1], ['f1:0:copy', 4]])
    assert.deepEqual(quote.lines.map(({ rate, amount }) => [rate, amount]), [
      ['a4-bw-single', 5],
      ['copy-a4-bw-single', 8],
    ])
  })

  it('rejects unusable input', async () => {
    let file = photo()
    let fake = new File(['<script>'], 'a.jpg', { type: 'image/jpeg' })
    for (let form of [
      orderForm([], []),
      orderForm([fake], [[PAGE]]),
      orderForm([file], [[{ ...PAGE, copies: 0 }]]),
      orderForm([file], [[{ ...PAGE, paper: 'id-1', copies: 7 }]]),
      orderForm([file], [[{ ...PAGE, laminate: 'yes' }]]),
      orderForm([file], [[{ ...PAGE, photocopies: -1 }]]),
      orderForm([file], [[{ ...PAGE, photocopies: 1.5 }]]),
      orderForm([file], [[{ ...PAGE, paper: 'toString' }]]),
      orderForm([file], 'nope'),
      orderForm([file], [[PAGE]], { name: ' ', phone: '0800000009' }),
      orderForm([file], [[PAGE]], { name: 'ทดสอบ', phone: '12345' }),
    ]) {
      assert.equal((await send(routes.orderApi.create.href(), 'POST', form)).status, 400)
    }

    let fileInName = orderForm([file], [[PAGE]])
    fileInName.set('name', photo('evil.jpg'))
    let prevFetch = globalThis.fetch
    let hitCreate = false
    globalThis.fetch = async (input, init) => {
      if (new URL(String(input)).pathname === '/order.create') hitCreate = true
      return prevFetch(input, init)
    }
    try {
      assert.equal((await send(routes.orderApi.create.href(), 'POST', fileInName)).status, 400)
      assert.equal(hitCreate, false)
    } finally {
      globalThis.fetch = prevFetch
    }

    let { token } = await placeOrder()
    assert.equal((await submitSlip(token, fake)).status, 400)
    assert.equal((await submitSlip('unknown')).status, 404)
  })

  it('lets the customer change the receive method after paying', async () => {
    let { token } = await placeOrder()
    await pay(token)
    assert.equal((await chooseReceive(token, { method: 'grab', booking: 'customer' })).status, 200)
  })

  it('serves a payment QR for the current total, only while the order can be paid', async () => {
    let get = (token: string) =>
      router.fetch(new URL(routes.orderApi.paymentQr.href({ token }), 'http://localhost'))
    let { token } = await placeOrder()
    let { PAYMENT_QR } = process.env
    try {
      delete process.env.PAYMENT_QR
      assert.equal((await get(token)).status, 404)
      process.env.PAYMENT_QR = TEST_QR
      assert.equal((await get('unknown')).status, 404)
      assert.equal((await get(token)).status, 409)
      await chooseReceive(token, { method: 'pickup' })
      let response = await get(token)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('Content-Type'), 'image/png')
      assert.equal(response.headers.get('Cache-Control'), 'no-store')
      backend.getByToken(token)!.discount = 'requested'
      assert.equal((await get(token)).status, 409)
      backend.getByToken(token)!.discount = null
      await submitSlip(token)
      assert.equal((await get(token)).status, 409)
    } finally {
      if (PAYMENT_QR === undefined) delete process.env.PAYMENT_QR
      else process.env.PAYMENT_QR = PAYMENT_QR
    }
  })

  it('needs full recipient details only when the shop books the rider', async () => {
    let { token } = await placeOrder()
    let details = { method: 'grab', booking: 'shop', name: 'ผู้รับ', phone: '0812345678', address: 'บ้าน' }
    for (let missing of [{ booking: '' }, { name: ' ' }, { phone: '12' }, { address: '' }]) {
      assert.equal((await chooseReceive(token, { ...details, ...missing })).status, 400)
    }

    let response = await chooseReceive(token, { ...details, riderNote: 'วางในตะกร้าหน้าตึก' })
    assert.deepEqual(((await response.json()) as Order).receive, {
      ...details,
      phone: '081-234-5678',
      riderNote: 'วางในตะกร้าหน้าตึก',
    })

    response = await chooseReceive(token, { method: 'lineman', booking: 'customer', address: 'x' })
    assert.deepEqual(((await response.json()) as Order).receive, {
      method: 'lineman',
      booking: 'customer',
    })
  })

  it('returns 200 on GET /api/orders/:token and 404 on unknown or blank tokens without hitting Go', async () => {
    let { token } = await placeOrder()
    let foundRes = await router.fetch(new URL(routes.orderApi.show.href({ token }), 'http://localhost'))
    assert.equal(foundRes.status, 200)
    assert.equal(((await foundRes.json()) as Order).token, token)

    let missingRes = await router.fetch(new URL(routes.orderApi.show.href({ token: 'unknown' }), 'http://localhost'))
    assert.equal(missingRes.status, 404)

    let hitGo = false
    let prevFetch = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      hitGo = true
      return prevFetch(input, init)
    }
    try {
      let blankRes = await router.fetch(new URL('/api/orders/%20', 'http://localhost'))
      assert.equal(blankRes.status, 404)
      assert.equal(hitGo, false)
    } finally {
      globalThis.fetch = prevFetch
    }
  })

  it('rejects oversized multipart part headers with 413 instead of 500', async () => {
    let boundary = '----pa-boundary'
    let bigName = 'a'.repeat(8500)
    let body =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="name"; filename="${bigName}"\r\n` +
      `Content-Type: text/plain\r\n\r\nhello\r\n--${boundary}--\r\n`
    let res = await send(routes.orderApi.create.href(), 'POST', body, {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
    })
    assert.equal(res.status, 413)
    assert.match(res.headers.get('Content-Type') ?? '', /application\/json/)
  })

  it('finishes at the shop when the customer books the rider', async () => {
    for (let [booking, expected] of [
      ['customer', 'done'],
      ['shop', 'delivering'],
    ]) {
      let { token } = await placeOrder()
      await pay(token)
      let { id } = backend.getByToken(token)!
      let details = { name: 'ผู้รับ', phone: '0812345678', address: 'บ้าน' }
      await chooseReceive(token, { method: 'grab', booking, ...details })

      let reviewRes = await adminPost(routes.adminApi.reviewSlip.href({ orderId: id }), { approved: true })
      assert.equal(reviewRes.status, 200)
      assert.equal(((await reviewRes.json()) as Order).status, 'printing')

      let readyRes = await adminPost(routes.adminApi.advance.href({ orderId: id }), { from: 'printing' })
      assert.equal(readyRes.status, 200)
      assert.equal(((await readyRes.json()) as Order).status, 'ready')

      let doneRes = await adminPost(routes.adminApi.advance.href({ orderId: id }), { from: 'ready' })
      assert.equal(doneRes.status, 200)
      assert.equal(((await doneRes.json()) as Order).status, expected)
    }
  })

  it('does not hand over a printed order before the customer chooses', async () => {
    let { token } = await placeOrder()
    await pay(token)
    // ออเดอร์ที่จ่ายก่อนมีกติกานี้ อาจยังไม่ได้เลือกวิธีรับ
    let paid = backend.getByToken(token)!
    paid.receive = null
    let { id } = paid

    assert.equal((await adminPost(routes.adminApi.reviewSlip.href({ orderId: id }), { approved: true })).status, 200)
    assert.equal((await adminPost(routes.adminApi.advance.href({ orderId: id }), { from: 'printing' })).status, 200)
    assert.equal((await adminPost(routes.adminApi.advance.href({ orderId: id }), { from: 'ready' })).status, 409)

    await chooseReceive(token, { method: 'pickup' })
    let doneRes = await adminPost(routes.adminApi.advance.href({ orderId: id }), { from: 'ready' })
    assert.equal(doneRes.status, 200)
    assert.equal(((await doneRes.json()) as Order).status, 'done')
    assert.equal((await chooseReceive(token, { method: 'pickup' })).status, 409)
  })
})
