// กติกาของย้อนกลับและรายการที่ปริ้นอยู่ฝั่ง Go (backend/api/api_test.go) ที่นี่ตรวจว่าส่งต่อถูก
import * as assert from 'remix/assert'
import { afterEach, beforeEach, describe, it } from 'remix/test'

import { adminSessionCookie } from '../../../data/admin-session.ts'
import { router } from '../../../router.ts'
import { routes } from '../../../routes.ts'

const ORIGINAL_FETCH = globalThis.fetch
const ORIGINAL_BACKEND_URL = process.env.BACKEND_URL

let calls: { path: string; authorization: string | null; body: unknown }[] = []
let reply: () => Response

async function send(href: string, method: string, body: unknown) {
  let cookie = (await adminSessionCookie.serialize('sess-1')).split(';')[0]
  return router.fetch(
    new Request(new URL(href, 'http://localhost'), {
      method,
      headers: { Cookie: cookie },
      body: JSON.stringify(body),
    }),
  )
}

beforeEach(() => {
  process.env.BACKEND_URL = 'http://go.local'
  calls = []
  reply = () => Response.json({ ok: true, result: { id: 'PA-1041' } })
  globalThis.fetch = async (input, init) => {
    calls.push({
      path: new URL(String(input)).pathname,
      authorization: new Headers(init?.headers).get('Authorization'),
      body: JSON.parse(String(init?.body)),
    })
    return reply()
  }
})

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH
  if (ORIGINAL_BACKEND_URL === undefined) delete process.env.BACKEND_URL
  else process.env.BACKEND_URL = ORIGINAL_BACKEND_URL
})

describe('admin order API', () => {
  it('forwards an undo and passes a conflict back', async () => {
    let href = routes.adminApi.undo.href({ orderId: 'PA-1041' })
    let eventAt = '2026-12-25T05:00:00.000Z'
    assert.equal((await send(href, 'POST', { eventAt })).status, 200)
    assert.deepEqual(calls[0], {
      path: '/order.undo',
      authorization: 'Bearer sess-1',
      body: { id: 'PA-1041', eventAt },
    })

    reply = () => Response.json({ ok: false, error: { code: 'CONFLICT', message: 'ย้อนไม่ได้แล้ว' } })
    assert.equal((await send(href, 'POST', { eventAt })).status, 409)
  })

  it('forwards a print tick', async () => {
    let href = routes.adminApi.printed.href({ orderId: 'PA-1041' })
    assert.equal((await send(href, 'PUT', { job: 'f1:0', printed: true })).status, 200)
    assert.equal(calls[0].path, '/order.setPrinted')
    assert.deepEqual(calls[0].body, { id: 'PA-1041', job: 'f1:0', printed: true })
  })

  it('forwards an agreed price, or a refusal', async () => {
    let href = routes.adminApi.setDiscount.href({ orderId: 'PA-1041' })
    assert.equal((await send(href, 'POST', { total: 28 })).status, 200)
    assert.equal((await send(href, 'POST', { total: null })).status, 200)
    assert.deepEqual(calls.map(({ path, body }) => [path, body]), [
      ['/order.setDiscount', { id: 'PA-1041', total: 28 }],
      ['/order.setDiscount', { id: 'PA-1041', total: null }],
    ])
    for (let total of [0, -1, '28', undefined]) {
      assert.equal((await send(href, 'POST', { total })).status, 400)
    }
    assert.equal(calls.length, 2)
  })

  it('rejects incomplete input without calling the backend', async () => {
    let undo = routes.adminApi.undo.href({ orderId: 'PA-1041' })
    let printed = routes.adminApi.printed.href({ orderId: 'PA-1041' })
    assert.equal((await send(undo, 'POST', {})).status, 400)
    assert.equal((await send(printed, 'PUT', { job: 'f1:0' })).status, 400)
    assert.equal(calls.length, 0)
  })
})
