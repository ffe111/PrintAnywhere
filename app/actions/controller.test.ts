import * as assert from 'remix/assert'
import { afterEach, describe, it } from 'remix/test'

import { router } from '../router.ts'
import { routes } from '../routes.ts'
import type { Order } from '../shared/order.ts'
import { DEFAULT_PRICES } from '../shared/pricing.ts'
import { SHOP } from '../shared/shop.ts'

const ORIGINAL_FETCH = globalThis.fetch
const ORIGINAL_BACKEND_URL = process.env.BACKEND_URL

const SAMPLE_ORDER: Order = {
  id: 'PA-1041',
  token: 'tok-123',
  createdAt: '2026-12-25T05:00:00.000Z',
  status: 'slip_review',
  customer: { name: 'ทดสอบ', phone: '080-000-0001' },
  receive: null,
  discount: null,
  files: [
    {
      id: 'f1',
      name: 'รายงาน.pdf',
      pages: 1,
      jobs: [{ pageRange: '1', pageCount: 1, paper: 'a4', color: 'bw', sides: 1, copies: 1 }],
    },
  ],
  quote: { lines: [{ rate: 'a4-bw-single', sheets: 1, unitPrice: 5, amount: 5 }], minimumTopUp: 0, total: 5 },
  events: [
    { at: '2026-12-25T05:00:00.000Z', type: 'ordered' },
    { at: '2026-12-25T05:01:00.000Z', type: 'slip_uploaded' },
  ],
  printed: [],
  receipt: null,
}

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH
  if (ORIGINAL_BACKEND_URL === undefined) delete process.env.BACKEND_URL
  else process.env.BACKEND_URL = ORIGINAL_BACKEND_URL
})

describe('root controller', () => {
  it('makes browsers check for new styles on every visit', async () => {
    let url = new URL('/customer.css', 'http://localhost')
    let response = await router.fetch(url)
    assert.equal(response.headers.get('Cache-Control'), 'no-cache')

    let headers = { 'If-None-Match': response.headers.get('ETag')! }
    assert.equal((await router.fetch(new Request(url, { headers }))).status, 304)
  })

  it('GET / tells search engines about the shop, at one address everywhere', async () => {
    process.env.BACKEND_URL = 'http://go.local'
    globalThis.fetch = async () => Response.json({ ok: true, result: DEFAULT_PRICES })

    let html = await (await router.fetch(new URL('/', 'http://localhost'))).text()
    assert.ok(html.includes(`<link rel="canonical" href="${SHOP.siteUrl}/"`))
    assert.ok(html.includes(`content="${SHOP.siteUrl}/og.jpg"`))
    let json = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)![1]
    let business = JSON.parse(json)
    assert.equal(business.url, `${SHOP.siteUrl}/`)
    assert.equal(business.telephone[0], '+66958482945')

    let text = async (path: string) =>
      (await router.fetch(new URL(path, 'http://localhost'))).text()
    assert.ok((await text('/robots.txt')).includes(`Sitemap: ${SHOP.siteUrl}/sitemap.xml`))
    assert.ok((await text('/sitemap.xml')).includes(`<loc>${SHOP.siteUrl}/</loc>`))
  })

  it('GET / returns the home page', async () => {
    process.env.BACKEND_URL = 'http://go.local'
    globalThis.fetch = async (input) => {
      if (String(input).endsWith('/price.get')) {
        return Response.json({ ok: true, result: DEFAULT_PRICES })
      }
      throw new Error(`unexpected fetch ${input}`)
    }

    let response = await router.fetch(new URL(routes.home.href(), 'http://localhost'))

    assert.equal(response.status, 200)
    assert.match(response.headers.get('Content-Type') ?? '', /text\/html/)
    assert.match(await response.text(), /<html[\s>]/)
  })

  it('GET / renders 503 HTML when backend is unset or unavailable', async () => {
    delete process.env.BACKEND_URL
    let unsetRes = await router.fetch(new URL(routes.home.href(), 'http://localhost'))
    assert.equal(unsetRes.status, 503)
    assert.equal(unsetRes.headers.get('Cache-Control'), 'no-store')
    assert.match(unsetRes.headers.get('Content-Type') ?? '', /text\/html/)

    process.env.BACKEND_URL = 'http://go.local'
    globalThis.fetch = async () => {
      throw new TypeError('fetch failed')
    }
    let downRes = await router.fetch(new URL(routes.home.href(), 'http://localhost'))
    assert.equal(downRes.status, 503)
    assert.equal(downRes.headers.get('Cache-Control'), 'no-store')
    assert.match(downRes.headers.get('Content-Type') ?? '', /text\/html/)
  })

  it('GET /orders/:token handles 200, 404, blank token, and 503 with privacy headers', async () => {
    process.env.BACKEND_URL = 'http://go.local'
    globalThis.fetch = async (input) => {
      let path = new URL(String(input)).pathname
      if (path === '/order.getByToken') return Response.json({ ok: true, result: SAMPLE_ORDER })
      if (path === '/price.get') return Response.json({ ok: true, result: DEFAULT_PRICES })
      throw new Error(`unexpected fetch ${path}`)
    }
    let okRes = await router.fetch(new URL(routes.order.href({ token: SAMPLE_ORDER.token }), 'http://localhost'))
    assert.equal(okRes.status, 200)
    assert.equal(okRes.headers.get('Cache-Control'), 'no-store')
    assert.equal(okRes.headers.get('Referrer-Policy'), 'no-referrer')
    assert.equal(okRes.headers.get('X-Robots-Tag'), 'noindex')
    assert.match(await okRes.text(), /PA-1041/)

    globalThis.fetch = async () =>
      Response.json({ ok: false, error: { code: 'NOT_FOUND', message: 'not found' } })
    let missingRes = await router.fetch(new URL(routes.order.href({ token: 'missing' }), 'http://localhost'))
    assert.equal(missingRes.status, 404)
    assert.match(missingRes.headers.get('Content-Type') ?? '', /text\/html/)

    let hitGo = false
    globalThis.fetch = async () => {
      hitGo = true
      throw new Error('should not hit Go')
    }
    let blankRes = await router.fetch(new URL('/orders/%20', 'http://localhost'))
    assert.equal(blankRes.status, 404)
    assert.equal(hitGo, false)
    assert.match(blankRes.headers.get('Content-Type') ?? '', /text\/html/)

    globalThis.fetch = async () =>
      Response.json({ ok: false, error: { code: 'UNAVAILABLE', message: 'หลังบ้านปิดชั่วคราว' } })
    let downRes = await router.fetch(new URL(routes.order.href({ token: SAMPLE_ORDER.token }), 'http://localhost'))
    assert.equal(downRes.status, 503)
    assert.equal(downRes.headers.get('Cache-Control'), 'no-store')
    assert.equal(downRes.headers.get('Referrer-Policy'), 'no-referrer')
    assert.equal(downRes.headers.get('X-Robots-Tag'), 'noindex')
    assert.match(await downRes.text(), /หลังบ้านปิดชั่วคราว/)
  })

  it('GET /orders/:token renders expired state without payment controls when files are purged', async () => {
    process.env.BACKEND_URL = 'http://go.local'
    let expiredOrder: Order = {
      ...SAMPLE_ORDER,
      status: 'awaiting_payment',
      events: [{ at: '2026-12-25T05:00:00.000Z', type: 'ordered' }],
      files: [{ ...SAMPLE_ORDER.files[0], purgedAt: '2026-12-27T05:00:00.000Z' }],
    }
    globalThis.fetch = async (input) => {
      let path = new URL(String(input)).pathname
      if (path === '/order.getByToken') return Response.json({ ok: true, result: expiredOrder })
      if (path === '/price.get') return Response.json({ ok: true, result: DEFAULT_PRICES })
      throw new Error(`unexpected fetch ${path}`)
    }

    let res = await router.fetch(new URL(routes.order.href({ token: expiredOrder.token }), 'http://localhost'))
    assert.equal(res.status, 200)
    let html = await res.text()
    assert.match(html, /ออเดอร์นี้หมดอายุแล้ว/)
    assert.doesNotMatch(html, /สแกน QR/)
    assert.doesNotMatch(html, /ส่งสลิป/)
  })
})
