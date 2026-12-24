import * as assert from 'remix/assert'
import { readFile } from 'node:fs/promises'
import { beforeEach, describe, it } from 'remix/test'

import { mockStore } from '../../../data/store.ts'
import { router } from '../../../router.ts'
import { routes } from '../../../routes.ts'
import type { Order } from '../../../shared/order.ts'
import type { PageSettings } from '../../../shared/sheets.ts'

const PAGE: PageSettings = { paper: 'a4', color: 'color', sides: 1, copies: 5 }

function send(href: string, method: string, body: BodyInit, headers?: HeadersInit) {
  return router.fetch(new Request(new URL(href, 'http://localhost'), { method, body, headers }))
}

async function photo(name = 'photo.jpg') {
  let bytes = await readFile(new URL('../../../data/sample-photo.jpg', import.meta.url))
  return new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' })
}

/** ไฟล์ PDF จากออเดอร์ตัวอย่าง มี 7 หน้า */
async function pdf() {
  return (await mockStore.readFile('PA-1045', 'f1'))!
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
  let response = await send(routes.orderApi.create.href(), 'POST', orderForm([await photo()], [[PAGE]]))
  assert.equal(response.status, 201)
  return (await response.json()) as { token: string }
}

async function submitSlip(token: string, slip?: File) {
  let form = new FormData()
  form.set('slip', slip ?? (await photo('slip.jpg')))
  return send(routes.orderApi.slip.href({ token }), 'POST', form)
}

function chooseReceive(token: string, body: unknown) {
  return send(routes.orderApi.receive.href({ token }), 'PUT', JSON.stringify(body))
}

describe('customer order API', () => {
  beforeEach(() => mockStore.reset())

  it('keeps an unpaid order away from the shop until a slip arrives', async () => {
    let { token } = await placeOrder()
    let order = (await mockStore.getOrderByToken(token))!
    assert.equal(order.status, 'awaiting_payment')
    assert.equal(order.customer.phone, '080-000-0009')
    assert.ok(order.quote.total >= 50)
    assert.ok(!(await mockStore.listOrders()).some((other) => other.id === order.id))

    assert.equal((await submitSlip(token)).status, 200)
    assert.equal((await mockStore.listOrders())[0].id, order.id)
    assert.equal((await submitSlip(token)).status, 409)
  })

  it('counts PDF pages itself instead of trusting the browser', async () => {
    let create = (pages: number) =>
      pdf().then((file) =>
        send(routes.orderApi.create.href(), 'POST', orderForm([file], [Array(pages).fill(PAGE)])),
      )
    assert.equal((await create(1)).status, 400)
    assert.equal((await create(7)).status, 201)
  })

  it('rejects unusable input', async () => {
    let file = await photo()
    let fake = new File(['<script>'], 'a.jpg', { type: 'image/jpeg' })
    for (let form of [
      orderForm([], []),
      orderForm([fake], [[PAGE]]),
      orderForm([file], [[{ ...PAGE, copies: 0 }]]),
      orderForm([file], [[{ ...PAGE, paper: 'toString' }]]),
      orderForm([file], 'nope'),
      orderForm([file], [[PAGE]], { name: ' ', phone: '0800000009' }),
      orderForm([file], [[PAGE]], { name: 'ทดสอบ', phone: '12345' }),
    ]) {
      assert.equal((await send(routes.orderApi.create.href(), 'POST', form)).status, 400)
    }
    let { token } = await placeOrder()
    assert.equal((await submitSlip(token, fake)).status, 400)
    assert.equal((await submitSlip('unknown')).status, 404)
  })

  it('accepts a receive method only after payment', async () => {
    let { token } = await placeOrder()
    assert.equal((await chooseReceive(token, { method: 'pickup' })).status, 409)
    await submitSlip(token)
    assert.equal((await chooseReceive(token, { method: 'pickup' })).status, 200)
  })

  it('needs full recipient details only when the shop books the rider', async () => {
    let { token } = await placeOrder()
    await submitSlip(token)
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

  it('finishes at the shop when the customer books the rider', async () => {
    for (let [booking, expected] of [
      ['customer', 'done'],
      ['shop', 'delivering'],
    ]) {
      let { token } = await placeOrder()
      await submitSlip(token)
      let { id } = (await mockStore.getOrderByToken(token))!
      let details = { name: 'ผู้รับ', phone: '0812345678', address: 'บ้าน' }
      await chooseReceive(token, { method: 'grab', booking, ...details })
      await mockStore.reviewSlip(id, { approved: true })
      await mockStore.advance(id, 'printing')
      assert.equal((await mockStore.advance(id, 'ready'))?.status, expected)
    }
  })

  it('does not hand over a printed order before the customer chooses', async () => {
    let { token } = await placeOrder()
    await submitSlip(token)
    let { id } = (await mockStore.getOrderByToken(token))!
    await mockStore.reviewSlip(id, { approved: true })
    await mockStore.advance(id, 'printing')
    assert.equal(await mockStore.advance(id, 'ready'), null)
    await chooseReceive(token, { method: 'pickup' })
    assert.equal((await mockStore.advance(id, 'ready'))?.status, 'done')
    assert.equal((await chooseReceive(token, { method: 'pickup' })).status, 409)
  })
})
