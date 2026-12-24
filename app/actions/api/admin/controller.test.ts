import * as assert from 'remix/assert'
import { beforeEach, describe, it } from 'remix/test'

import { mockStore } from '../../../data/store.ts'
import { router } from '../../../router.ts'
import { routes } from '../../../routes.ts'
import type { Order } from '../../../shared/order.ts'

function send(href: string, method: string, body: unknown) {
  return router.fetch(
    new Request(new URL(href, 'http://localhost'), { method, body: JSON.stringify(body) }),
  )
}

async function review(orderId: string, body: unknown) {
  let response = await send(routes.adminApi.reviewSlip.href({ orderId }), 'POST', body)
  return (await response.json()) as Order
}

function undo(orderId: string, eventAt: string) {
  return send(routes.adminApi.undo.href({ orderId }), 'POST', { eventAt })
}

describe('admin order API', () => {
  beforeEach(() => mockStore.reset())

  it('undoes the last shop action once', async () => {
    let approved = await review('PA-1047', { approved: true })
    let eventAt = approved.events.at(-1)!.at
    let response = await undo('PA-1047', eventAt)
    assert.equal(((await response.json()) as Order).status, 'slip_review')
    assert.equal((await undo('PA-1047', eventAt)).status, 409)
  })

  it('does not undo a rejection after the customer sent a new slip', async () => {
    let rejected = await review('PA-1047', { approved: false, reason: 'ภาพไม่ชัด' })
    let eventAt = rejected.events.at(-1)!.at
    await mockStore.simulateNewSlip('PA-1047')
    assert.equal((await undo('PA-1047', eventAt)).status, 409)
  })

  it('remembers printed jobs while the order is being printed', async () => {
    let href = routes.adminApi.printed.href({ orderId: 'PA-1044' })
    let response = await send(href, 'PUT', { job: 'f1:0', printed: true })
    assert.deepEqual(((await response.json()) as Order).printed, ['f1:0'])
    response = await send(href, 'PUT', { job: 'f1:0', printed: false })
    assert.deepEqual(((await response.json()) as Order).printed, [])
    assert.equal((await send(href, 'PUT', { job: 'f9:0', printed: true })).status, 400)

    href = routes.adminApi.printed.href({ orderId: 'PA-1047' })
    assert.equal((await send(href, 'PUT', { job: 'f1:0', printed: true })).status, 409)
  })
})
