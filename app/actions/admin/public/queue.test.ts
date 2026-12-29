import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import type { Order, OrderEvent, OrderStatus, Receive } from '../../../shared/order.ts'
import { isLate, isNews, mostLate, nextToDo, ordersIn, searchOrders, stageOf, waitedMinutes } from './queue.ts'

const NOW = Date.parse('2026-12-25T03:00:00+07:00')

function order(
  id: string,
  status: OrderStatus,
  events: [OrderEvent['type'], minutesAgo: number][],
  receive: Receive | null = { method: 'pickup' },
): Order {
  return {
    id,
    token: id,
    createdAt: new Date(NOW - 200 * 60_000).toISOString(),
    status,
    customer: { name: id, phone: '' },
    receive,
    discount: null,
    files: [],
    quote: { lines: [], minimumTopUp: 0, total: 0 },
    printed: [],
    receipt: null,
    events: events.map(([type, ago]) => ({ type, at: new Date(NOW - ago * 60_000).toISOString() })),
  }
}

describe('admin queue', () => {
  it('puts work the shop cannot continue under the customer', () => {
    assert.equal(stageOf(order('a', 'slip_rejected', [])), 'customer')
    assert.equal(stageOf(order('b', 'ready', [], null)), 'customer')
    assert.equal(stageOf(order('c', 'ready', [])), 'handover')
  })

  it('answers discount requests after paid work', () => {
    let asking: Order = {
      ...order('ask', 'awaiting_payment', [['ordered', 30], ['discount_requested', 5]], null),
      discount: 'requested',
    }
    assert.equal(stageOf(asking), 'discount')
    assert.equal(waitedMinutes(asking, NOW), 5)
    assert.equal(stageOf({ ...asking, discount: 'agreed' }), 'unpaid')
    let paid = order('paid', 'printing', [['slip_approved', 1]])
    assert.equal(nextToDo([asking, paid], NOW)?.id, 'paid')
    assert.equal(nextToDo([asking], NOW)?.id, 'ask')
  })

  it('asks the shop for a delivery fee until one is set', () => {
    let receive: Receive = { method: 'grab', booking: 'shop', name: 'a', phone: '1', address: 'b', payVia: 'shop' }
    let asking = order('fee', 'awaiting_payment', [['ordered', 30], ['receive_chosen', 4]], receive)
    assert.equal(stageOf(asking), 'discount')
    assert.equal(waitedMinutes(asking, NOW), 4)
    assert.equal(nextToDo([asking], NOW)?.id, 'fee')
    assert.equal(stageOf({ ...asking, quote: { ...asking.quote, delivery: 45 } }), 'unpaid')
    assert.equal(stageOf({ ...asking, receive: { ...receive, payVia: 'rider' } }), 'unpaid')
  })

  it('announces unpaid orders once and never offers them as work', () => {
    let unpaid = order('new', 'awaiting_payment', [['ordered', 60], ['receive_chosen', 59]])
    assert.equal(stageOf(unpaid), 'unpaid')
    assert.equal(nextToDo([unpaid], NOW), null)
    assert.equal(mostLate([unpaid], NOW), null)
    assert.ok(isNews(unpaid, undefined))
    // ร้านเพิ่งตอบเรื่องราคา ไม่ใช่ออเดอร์ใหม่
    assert.ok(!isNews(unpaid, { ...unpaid, discount: 'requested' }))
    assert.ok(isNews(order('new', 'slip_review', []), unpaid))
    assert.ok(!isNews(order('new', 'printing', []), order('new', 'slip_review', [])))
  })

  it('finds an order by number, name or phone', () => {
    let make = (id: string, name: string, phone: string): Order => ({
      ...order(id, 'printing', []),
      customer: { name, phone },
    })
    let orders = [make('PA-10561', 'มินตรา', '081-105-6000'), make('PA-1056', 'Thanakrit', '099-999-9999')]
    let find = (input: string) => searchOrders(orders, input).map(({ id }) => id)
    assert.deepEqual(find('1056'), ['PA-1056', 'PA-10561'])
    assert.deepEqual(find('pa-1056'), ['PA-1056', 'PA-10561'])
    assert.deepEqual(find('THANA'), ['PA-1056'])
    assert.deepEqual(find('099-999'), ['PA-1056'])
    assert.deepEqual(find('ไม่มี'), [])
  })

  it('counts waiting time from when the order entered its stage', () => {
    assert.equal(waitedMinutes(order('a', 'printing', [['slip_uploaded', 50], ['slip_approved', 12]]), NOW), 12)
    // ลูกค้าเพิ่งเลือกวิธีรับ ร้านจึงเพิ่งเริ่มส่งมอบได้
    assert.equal(waitedMinutes(order('b', 'ready', [['printed', 40], ['receive_chosen', 3]]), NOW), 3)
    // ย้อนกลับแล้วเวลารอเดิมยังอยู่
    assert.equal(
      waitedMinutes(order('c', 'slip_review', [['slip_uploaded', 20], ['slip_approved', 1], ['undone', 0]]), NOW),
      20,
    )
  })

  it('lists the longest wait first and riders on the way last', () => {
    let orders = [
      order('sent', 'delivering', [['rider_called', 90]]),
      order('new', 'ready', [['printed', 5]]),
      order('old', 'ready', [['printed', 40]]),
    ]
    assert.deepEqual(ordersIn('handover', orders, NOW).map(({ id }) => id), ['old', 'new', 'sent'])
    assert.equal(isLate(orders[0], NOW), false)
    assert.equal(mostLate(orders, NOW)?.id, 'old')
  })

  it('finishes the current stage before moving on', () => {
    let orders = [
      order('slip', 'slip_review', [['slip_uploaded', 1]]),
      order('print', 'printing', [['slip_approved', 1]]),
      order('sent', 'delivering', [['rider_called', 1]]),
    ]
    assert.equal(nextToDo(orders, NOW)?.id, 'slip')
    assert.equal(nextToDo(orders, NOW, 'print')?.id, 'print')
    assert.equal(nextToDo(orders.slice(2), NOW), null)
  })
})
