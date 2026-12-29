import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import type { Order } from '../../../shared/order.ts'
import { isNewsForCustomer } from './alerts.ts'

function order(status: Order['status'], discount: Order['discount'] = null): Order {
  return {
    id: 'PA-1',
    token: 't',
    createdAt: '2026-12-29T00:00:00Z',
    status,
    customer: { name: '', phone: '' },
    receive: null,
    discount,
    files: [],
    quote: { lines: [], minimumTopUp: 0, total: 0 },
    printed: [],
    receipt: null,
    events: [],
  }
}

describe('customer alerts', () => {
  it('calls the customer only for news from the shop', () => {
    assert.ok(isNewsForCustomer(order('printing'), order('ready')))
    assert.ok(isNewsForCustomer(order('ready'), order('delivering')))
    assert.ok(isNewsForCustomer(order('slip_review'), order('slip_rejected')))
    assert.ok(isNewsForCustomer(order('awaiting_payment', 'requested'), order('awaiting_payment', 'agreed')))
    assert.ok(!isNewsForCustomer(order('ready'), order('ready')))
    assert.ok(!isNewsForCustomer(order('slip_review'), order('printing')))
    let asking: Order = {
      ...order('awaiting_payment'),
      receive: { method: 'grab', booking: 'shop', name: 'a', phone: '1', address: 'b', payVia: 'shop' },
    }
    assert.ok(isNewsForCustomer(asking, { ...asking, quote: { ...asking.quote, delivery: 45 } }))
    // ลูกค้าเลิกรอส่วนลดเอง
    assert.ok(!isNewsForCustomer(order('awaiting_payment', 'requested'), order('awaiting_payment')))
  })
})
