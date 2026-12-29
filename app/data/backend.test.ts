import * as assert from 'remix/assert'
import { afterEach, beforeEach, describe, it } from 'remix/test'

import { router } from '../router.ts'
import { routes } from '../routes.ts'
import type { Order } from '../shared/order.ts'
import { DEFAULT_PRICES } from '../shared/pricing.ts'
import type { PageSettings } from '../shared/sheets.ts'
import { adminSessionCookie, clearAdminCookie, getAdminToken, serializeAdminCookie } from './admin-session.ts'
import { BackendError, backend, callGo, mapGoErrorStatus, resolveClientIp, runWithClientIp } from './backend.ts'

const ORIGINAL_FETCH = globalThis.fetch
const ORIGINAL_BACKEND_URL = process.env.BACKEND_URL
const ORIGINAL_NODE_ENV = process.env.NODE_ENV
const ORIGINAL_COOKIE_SECURE = process.env.COOKIE_SECURE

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

async function sessionCookie(token: string) {
  return (await adminSessionCookie.serialize(token)).split(';')[0]
}

beforeEach(() => {
  process.env.BACKEND_URL = 'http://go.local'
})

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH
  if (ORIGINAL_BACKEND_URL === undefined) delete process.env.BACKEND_URL
  else process.env.BACKEND_URL = ORIGINAL_BACKEND_URL
  if (ORIGINAL_NODE_ENV === undefined) delete process.env.NODE_ENV
  else process.env.NODE_ENV = ORIGINAL_NODE_ENV
  if (ORIGINAL_COOKIE_SECURE === undefined) delete process.env.COOKIE_SECURE
  else process.env.COOKIE_SECURE = ORIGINAL_COOKIE_SECURE
})

describe('backend client contract', () => {
  it('maps Go error codes to HTTP statuses', () => {
    assert.equal(mapGoErrorStatus('VALIDATION'), 400)
    assert.equal(mapGoErrorStatus('INVALID_REQUEST'), 400)
    assert.equal(mapGoErrorStatus('UNAUTHORIZED'), 401)
    assert.equal(mapGoErrorStatus('INVALID_CREDENTIALS'), 401)
    assert.equal(mapGoErrorStatus('NOT_FOUND'), 404)
    assert.equal(mapGoErrorStatus('CONFLICT'), 409)
    assert.equal(mapGoErrorStatus('FILE_TOO_LARGE'), 413)
    assert.equal(mapGoErrorStatus('TOO_MANY_REQUESTS'), 429)
    assert.equal(mapGoErrorStatus('UNAVAILABLE'), 503)
    assert.equal(mapGoErrorStatus('UNKNOWN_CODE'), 500)
  })

  it('throws BackendError on HTTP 200 ok:false typed error and HTTP 400 VALIDATION', async () => {
    globalThis.fetch = async () =>
      Response.json({ ok: false, error: { code: 'CONFLICT', message: 'สถานะเปลี่ยนแล้ว' } })
    await assert.rejects(
      () => callGo('/order.advance', { method: 'POST' }),
      (error: unknown) =>
        error instanceof BackendError &&
        error.code === 'CONFLICT' &&
        error.status === 409 &&
        error.message === 'สถานะเปลี่ยนแล้ว',
    )

    globalThis.fetch = async () =>
      Response.json(
        { ok: false, error: { code: 'VALIDATION', message: 'validation error', items: ['a', 'b'] } },
        { status: 400 },
      )
    await assert.rejects(
      () => callGo('/order.list', { method: 'POST' }),
      (error: unknown) =>
        error instanceof BackendError &&
        error.code === 'VALIDATION' &&
        error.status === 400 &&
        error.message === 'a, b',
    )
  })

  it('creates an order in one round-trip with settings JSON in multipart form', async () => {
    let calls: string[] = []
    let seenName: unknown = null
    let seenPhone: unknown = null
    let seenFiles: File[] = []
    let seenSettings: unknown = null
    globalThis.fetch = async (input, init) => {
      calls.push(new URL(String(input)).pathname)
      let form = init?.body as FormData
      seenName = form.get('name')
      seenPhone = form.get('phone')
      seenFiles = form.getAll('files').filter((value) => value instanceof File)
      seenSettings = JSON.parse(String(form.get('settings')))
      return Response.json({ ok: true, result: { token: SAMPLE_ORDER.token } })
    }

    let settings: PageSettings[][] = [[{ paper: 'a4', color: 'bw', sides: 1, copies: 2 }]]
    let result = await backend.createOrder({
      name: 'ทดสอบ',
      phone: '080-000-0001',
      files: [new File(['%PDF-1.4'], 'doc.pdf', { type: 'application/pdf' })],
      settings,
      staple: [true],
      askDiscount: false,
    })

    assert.deepEqual(calls, ['/order.create'])
    assert.equal(seenName, 'ทดสอบ')
    assert.equal(seenPhone, '080-000-0001')
    assert.equal(seenFiles.length, 1)
    assert.equal(seenFiles[0].name, 'doc.pdf')
    assert.deepEqual(seenSettings, settings)
    assert.equal(result.token, SAMPLE_ORDER.token)
  })

  it('preserves HTTP status on non-envelope JSON error responses in callGo and streamFile', async () => {
    globalThis.fetch = async () =>
      Response.json({ error: 'bad gateway' }, { status: 502 })

    await assert.rejects(
      () => callGo('/price.get'),
      (error: unknown) => error instanceof BackendError && error.status === 502,
    )

    let goodCookie = await sessionCookie('good-tok')
    let streamRes = await router.fetch(
      new Request(new URL(routes.adminApi.file.href({ orderId: 'PA-1041', fileId: 'f1' }), 'http://localhost'), {
        headers: { Cookie: goodCookie },
      }),
    )
    assert.equal(streamRes.status, 502)
  })

  it('paginates listOrders across pages, deduplicates IDs, and stops on empty page', async () => {
    let seenPages: number[] = []
    let secondOrder: Order = { ...SAMPLE_ORDER, id: 'PA-1042', token: 'tok-456' }
    globalThis.fetch = async (_input, init) => {
      let { paginate } = JSON.parse(String(init?.body)) as { paginate: { page: number; perPage: number } }
      seenPages.push(paginate.page)
      if (paginate.page === 1) {
        return Response.json({ ok: true, result: { items: [SAMPLE_ORDER], page: 1, perPage: 100, next: true } })
      }
      if (paginate.page === 2) {
        return Response.json({
          ok: true,
          result: { items: [SAMPLE_ORDER, secondOrder], page: 2, perPage: 100, next: true },
        })
      }
      return Response.json({ ok: true, result: { items: [], page: 3, perPage: 100, next: true } })
    }

    let goodCookie = await sessionCookie('good-tok')
    let res = await router.fetch(
      new Request(new URL(routes.adminApi.orders.href(), 'http://localhost'), {
        headers: { Cookie: goodCookie },
      }),
    )
    assert.equal(res.status, 200)
    let orders = (await res.json()) as Order[]
    assert.deepEqual(seenPages, [1, 2, 3])
    assert.deepEqual(
      orders.map((order) => order.id),
      ['PA-1041', 'PA-1042'],
    )
  })

  it('forwards AbortSignal and preserves custom abort errors', async () => {
    let controller = new AbortController()
    let seenSignal: AbortSignal | null | undefined
    globalThis.fetch = async (_input, init) => {
      seenSignal = init?.signal
      return Response.json({ ok: true, result: DEFAULT_PRICES })
    }

    await backend.getPrices(controller.signal)
    assert.equal(seenSignal, controller.signal)

    let reason = new Error('client cancelled')
    controller.abort(reason)
    globalThis.fetch = async () => {
      throw reason
    }
    await assert.rejects(
      () => backend.getPrices(controller.signal),
      (error: unknown) => error === reason,
    )
  })

  it('fails loudly when BACKEND_URL is unset', async () => {
    delete process.env.BACKEND_URL
    await assert.rejects(
      () => backend.getPrices(),
      (error: unknown) => error instanceof BackendError && error.code === 'UNAVAILABLE' && error.status === 503,
    )
  })
})

describe('admin auth, streaming, error propagation, and COP', () => {
  it('blocks cross-origin unsafe requests via cop middleware', async () => {
    let formRes = await router.fetch(
      new Request(new URL(routes.admin.submitLogin.href(), 'http://localhost'), {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'username=admin&password=secret',
      }),
    )
    assert.equal(formRes.status, 403)
    assert.match(formRes.headers.get('Content-Type') ?? '', /text\/plain/)
    assert.equal(await formRes.text(), 'ไม่อนุญาตให้เรียกข้ามโดเมน')

    let apiRes = await router.fetch(
      new Request(new URL(routes.adminApi.reviewSlip.href({ orderId: 'PA-1041' }), 'http://localhost'), {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ approved: true }),
      }),
    )
    assert.equal(apiRes.status, 403)
    assert.deepEqual(await apiRes.json(), { message: 'ไม่อนุญาตให้เรียกข้ามโดเมน' })
  })

  it('rejects crafted non-ASCII or CRLF session cookies without throwing 500', async () => {
    for (let raw of ['bad\ntoken', 'สวัสดี']) {
      let crafted = await sessionCookie(raw)
      let req = new Request('http://localhost/admin', { headers: { Cookie: crafted } })
      assert.equal(await getAdminToken(req), null)

      let pageRes = await router.fetch(req)
      assert.equal(pageRes.status, 303)
      assert.equal(pageRes.headers.get('Location'), routes.admin.login.href())

      let apiRes = await router.fetch(
        new Request(new URL(routes.adminApi.orders.href(), 'http://localhost'), {
          headers: { Cookie: crafted },
        }),
      )
      assert.equal(apiRes.status, 401)
    }
  })

  it('sets cookie Secure flag from COOKIE_SECURE or request scheme instead of NODE_ENV', async () => {
    process.env.NODE_ENV = 'production'
    delete process.env.COOKIE_SECURE

    let httpReq = new Request('http://localhost/admin/login')
    assert.doesNotMatch(await serializeAdminCookie('tok-1', undefined, httpReq), /;\s*Secure/i)
    assert.doesNotMatch(await clearAdminCookie(httpReq), /;\s*Secure/i)

    let forwardedHttpsReq = new Request('http://localhost/admin/login', {
      headers: { 'X-Forwarded-Proto': 'https' },
    })
    assert.match(await serializeAdminCookie('tok-1', undefined, forwardedHttpsReq), /;\s*Secure/i)

    let httpsReq = new Request('https://shop.example/admin/login')
    assert.match(await serializeAdminCookie('tok-1', undefined, httpsReq), /;\s*Secure/i)

    process.env.COOKIE_SECURE = 'true'
    assert.match(await serializeAdminCookie('tok-1', undefined, httpReq), /;\s*Secure/i)

    process.env.COOKIE_SECURE = 'false'
    assert.doesNotMatch(await serializeAdminCookie('tok-1', undefined, httpsReq), /;\s*Secure/i)
  })

  it('returns 401 before parsing body on unauthenticated admin API mutations', async () => {
    let reviewRes = await router.fetch(
      new Request(new URL(routes.adminApi.reviewSlip.href({ orderId: 'PA-1041' }), 'http://localhost'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
    )
    assert.equal(reviewRes.status, 401)

    let priceArrayRes = await router.fetch(
      new Request(new URL(routes.adminApi.savePrices.href(), 'http://localhost'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: '[]',
      }),
    )
    assert.equal(priceArrayRes.status, 401)

    let priceEmptyRes = await router.fetch(
      new Request(new URL(routes.adminApi.savePrices.href(), 'http://localhost'), {
        method: 'PUT',
      }),
    )
    assert.equal(priceEmptyRes.status, 401)
  })

  it('redirects unauthenticated /admin SSR pages and blocks /api/admin with 401', async () => {
    for (let href of [routes.admin.orders.href(), routes.admin.prices.href()]) {
      let res = await router.fetch(new URL(href, 'http://localhost'))
      assert.equal(res.status, 303)
      assert.equal(res.headers.get('Location'), routes.admin.login.href())
    }

    let apiOrders = await router.fetch(new URL(routes.adminApi.orders.href(), 'http://localhost'))
    assert.equal(apiOrders.status, 401)
  })

  it('avoids redundant auth.me on GET /admin and clears cookie on UNAUTHORIZED', async () => {
    let paths: string[] = []
    globalThis.fetch = async (input) => {
      let path = new URL(String(input)).pathname
      paths.push(path)
      if (path === '/order.list') {
        return Response.json({ ok: true, result: { items: [SAMPLE_ORDER], page: 1, perPage: 100, next: false } })
      }
      throw new Error(`unexpected call ${path}`)
    }

    let goodCookie = await sessionCookie('good-tok')
    let okPage = await router.fetch(
      new Request(new URL(routes.admin.orders.href(), 'http://localhost'), {
        headers: { Cookie: goodCookie },
      }),
    )
    assert.equal(okPage.status, 200)
    assert.deepEqual(paths, ['/order.list'])

    globalThis.fetch = async () =>
      Response.json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'unauthorized' } })
    let expiredCookie = await sessionCookie('expired-tok')
    let badApi = await router.fetch(
      new Request(new URL(routes.adminApi.orders.href(), 'http://localhost'), {
        headers: { Cookie: expiredCookie },
      }),
    )
    assert.equal(badApi.status, 401)
    assert.match(badApi.headers.get('Set-Cookie') ?? '', /Max-Age=0/i)
  })

  it('streams files directly and distinguishes 404 vs 409 on reviewSlip without pre-check', async () => {
    let calls: string[] = []
    let seenUrl: URL | null = null
    let seenAuth: string | null = null
    let reviewCode = 'NOT_FOUND'
    globalThis.fetch = async (input, init) => {
      let url = new URL(String(input))
      calls.push(url.pathname)
      if (url.pathname === '/order.file') {
        seenUrl = url
        seenAuth = new Headers(init?.headers).get('Authorization')
        return new Response(new Uint8Array([1, 2, 3, 4]), {
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('รายงาน.pdf')}`,
            'Content-Length': '4',
          },
        })
      }
      if (url.pathname === '/order.reviewSlip') {
        return Response.json({ ok: false, error: { code: reviewCode, message: 'err' } })
      }
      throw new Error(`unexpected call ${url.pathname}`)
    }

    let goodCookie = await sessionCookie('good-tok')
    let fileRes = await router.fetch(
      new Request(new URL(`${routes.adminApi.file.href({ orderId: 'PA-1041', fileId: 'f1' })}?download=1`, 'http://localhost'), {
        headers: { Cookie: goodCookie },
      }),
    )
    assert.equal(fileRes.status, 200)
    assert.equal(seenAuth, 'Bearer good-tok')
    assert.equal(seenUrl!.searchParams.get('orderId'), 'PA-1041')
    assert.equal(seenUrl!.searchParams.get('fileId'), 'f1')
    assert.equal(seenUrl!.searchParams.get('download'), '1')
    assert.equal(fileRes.headers.get('Cache-Control'), 'no-store')
    assert.equal(fileRes.headers.get('Content-Type'), 'application/pdf')
    assert.match(fileRes.headers.get('Content-Disposition') ?? '', /attachment;/)
    assert.equal(fileRes.headers.get('X-Content-Type-Options'), 'nosniff')
    assert.equal(fileRes.headers.get('Content-Length'), '4')
    assert.equal((await fileRes.arrayBuffer()).byteLength, 4)

    calls = []
    let missingRes = await router.fetch(
      new Request(new URL(routes.adminApi.reviewSlip.href({ orderId: 'PA-9999' }), 'http://localhost'), {
        method: 'POST',
        headers: { Cookie: goodCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ approved: true }),
      }),
    )
    assert.equal(missingRes.status, 404)
    assert.deepEqual(calls, ['/order.reviewSlip'])

    calls = []
    reviewCode = 'CONFLICT'
    let conflictRes = await router.fetch(
      new Request(new URL(routes.adminApi.reviewSlip.href({ orderId: 'PA-1041' }), 'http://localhost'), {
        method: 'POST',
        headers: { Cookie: goodCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ approved: true }),
      }),
    )
    assert.equal(conflictRes.status, 409)
    assert.deepEqual(calls, ['/order.reviewSlip'])
  })

  it('propagates JSON UNAUTHORIZED and 404 from streamFile', async () => {
    let expiredCookie = await sessionCookie('expired-tok')
    globalThis.fetch = async () =>
      Response.json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'unauthorized' } })
    let unauthRes = await router.fetch(
      new Request(new URL(routes.adminApi.file.href({ orderId: 'PA-1041', fileId: 'f1' }), 'http://localhost'), {
        headers: { Cookie: expiredCookie },
      }),
    )
    assert.equal(unauthRes.status, 401)
    assert.match(unauthRes.headers.get('Set-Cookie') ?? '', /Max-Age=0/i)

    let goodCookie = await sessionCookie('good-tok')
    globalThis.fetch = async () => new Response('not found', { status: 404 })
    let notFoundRes = await router.fetch(
      new Request(new URL(routes.adminApi.file.href({ orderId: 'PA-1041', fileId: 'missing' }), 'http://localhost'), {
        headers: { Cookie: goodCookie },
      }),
    )
    assert.equal(notFoundRes.status, 404)
  })

  it('redirects GET /admin/prices with expired cookie and handles login page 401/503', async () => {
    let expiredCookie = await sessionCookie('expired-tok')
    globalThis.fetch = async () =>
      Response.json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'unauthorized' } })

    let pricesRes = await router.fetch(
      new Request(new URL(routes.admin.prices.href(), 'http://localhost'), {
        headers: { Cookie: expiredCookie },
      }),
    )
    assert.equal(pricesRes.status, 303)
    assert.equal(pricesRes.headers.get('Location'), routes.admin.login.href())
    assert.match(pricesRes.headers.get('Set-Cookie') ?? '', /Max-Age=0/i)

    let loginExpiredRes = await router.fetch(
      new Request(new URL(routes.admin.login.href(), 'http://localhost'), {
        headers: { Cookie: expiredCookie },
      }),
    )
    assert.equal(loginExpiredRes.status, 200)
    assert.match(loginExpiredRes.headers.get('Set-Cookie') ?? '', /Max-Age=0/i)

    globalThis.fetch = async () =>
      Response.json({ ok: false, error: { code: 'UNAVAILABLE', message: 'หลังบ้านปิดชั่วคราว' } })
    let loginDownRes = await router.fetch(
      new Request(new URL(routes.admin.login.href(), 'http://localhost'), {
        headers: { Cookie: expiredCookie },
      }),
    )
    assert.equal(loginDownRes.status, 503)
    assert.match(await loginDownRes.text(), /หลังบ้านปิดชั่วคราว/)
  })

  it('returns 400 on malformed login request body and rejects File fields', async () => {
    let hitGo = false
    globalThis.fetch = async () => {
      hitGo = true
      throw new Error('should not hit Go')
    }

    let malformedRes = await router.fetch(
      new Request(new URL(routes.admin.submitLogin.href(), 'http://localhost'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{bad',
      }),
    )
    assert.equal(malformedRes.status, 400)
    assert.match(await malformedRes.text(), /รับข้อมูลไม่สำเร็จ/)

    let form = new FormData()
    form.set('username', new File(['x'], 'u.txt', { type: 'text/plain' }))
    form.set('password', 'secret')
    let fileRes = await router.fetch(
      new Request(new URL(routes.admin.submitLogin.href(), 'http://localhost'), {
        method: 'POST',
        body: form,
      }),
    )
    assert.equal(fileRes.status, 400)
    assert.equal(hitGo, false)
  })

  it('renders 503 HTML on GET /admin and GET /admin/prices when Go is unavailable', async () => {
    globalThis.fetch = async () =>
      Response.json({ ok: false, error: { code: 'UNAVAILABLE', message: 'หลังบ้านปิดชั่วคราว' } })
    let cookie = await sessionCookie('good-tok')

    for (let href of [routes.admin.orders.href(), routes.admin.prices.href()]) {
      let res = await router.fetch(new Request(new URL(href, 'http://localhost'), { headers: { Cookie: cookie } }))
      assert.equal(res.status, 503)
      assert.equal(res.headers.get('Cache-Control'), 'no-store')
      assert.match(res.headers.get('Content-Type') ?? '', /text\/html/)
      assert.match(await res.text(), /หลังบ้านปิดชั่วคราว/)
    }
  })

  it('logs in with HttpOnly cookie and clears cookie on logout even when Go returns 503', async () => {
    globalThis.fetch = async (input) => {
      let path = new URL(String(input)).pathname
      if (path === '/auth.login') {
        return Response.json({
          ok: true,
          result: {
            accessToken: 'sess-xyz',
            expiresAt: '2027-01-01T00:00:00Z',
            admin: { adminId: '1', username: 'admin' },
          },
        })
      }
      if (path === '/auth.logout') {
        return Response.json({ ok: false, error: { code: 'UNAVAILABLE', message: 'down' } })
      }
      throw new Error(`unexpected call ${path}`)
    }

    let loginRes = await router.fetch(
      new Request(new URL(routes.admin.submitLogin.href(), 'http://localhost'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'username=admin&password=ok-pass',
      }),
    )
    assert.equal(loginRes.status, 303)
    let setCookie = loginRes.headers.get('Set-Cookie') ?? ''
    assert.match(setCookie, /pa_admin_session=/)
    assert.match(setCookie, /HttpOnly/i)
    assert.equal(await adminSessionCookie.parse(setCookie.split(';')[0]), 'sess-xyz')
    let cookiePair = setCookie.split(';')[0]

    let logoutRes = await router.fetch(
      new Request(new URL(routes.admin.logout.href(), 'http://localhost'), {
        method: 'POST',
        headers: { Cookie: cookiePair },
      }),
    )
    assert.equal(logoutRes.status, 303)
    assert.equal(logoutRes.headers.get('Location'), routes.admin.login.href())
    assert.match(logoutRes.headers.get('Set-Cookie') ?? '', /Max-Age=0/i)
  })

  it('forwards client IP to Go /auth.login and renders 429 on TOO_MANY_REQUESTS', async () => {
    let seenForwardedFor: string | null = null
    globalThis.fetch = async (input, init) => {
      let path = new URL(String(input)).pathname
      if (path === '/auth.login') {
        seenForwardedFor = new Headers(init?.headers).get('X-Forwarded-For')
        return Response.json({
          ok: false,
          error: {
            code: 'TOO_MANY_REQUESTS',
            message: 'ลองเข้าสู่ระบบผิดหลายครั้ง กรุณารอสักครู่แล้วลองใหม่',
          },
        })
      }
      throw new Error(`unexpected call ${path}`)
    }

    let res = await runWithClientIp('203.0.113.7', () =>
      router.fetch(
        new Request(new URL(routes.admin.submitLogin.href(), 'http://localhost'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'username=admin&password=bad',
        }),
      ),
    )

    assert.equal(seenForwardedFor, '203.0.113.7')
    assert.equal(res.status, 429)
    assert.match(await res.text(), /ลองเข้าสู่ระบบผิดหลายครั้ง/)
  })

  it('resolves client IP preferring x-real-ip and rightmost x-forwarded-for over Forwarded', () => {
    let reqWithAll = new Request('http://localhost/admin/login', {
      headers: {
        Forwarded: 'for=1.2.3.4',
        'X-Forwarded-For': '5.6.7.8, 203.0.113.9',
      },
    })
    assert.equal(resolveClientIp(reqWithAll, '1.2.3.4', false), '1.2.3.4')
    assert.equal(resolveClientIp(reqWithAll, '1.2.3.4', true), '203.0.113.9')

    let reqWithRealIp = new Request('http://localhost/admin/login', {
      headers: {
        Forwarded: 'for=1.2.3.4',
        'X-Forwarded-For': '5.6.7.8',
        'X-Real-Ip': '203.0.113.8',
      },
    })
    assert.equal(resolveClientIp(reqWithRealIp, '1.2.3.4', true), '203.0.113.8')

    let reqNoProxyHeaders = new Request('http://localhost/admin/login')
    assert.equal(resolveClientIp(reqNoProxyHeaders, '198.51.100.4', true), '198.51.100.4')
  })

  it('rejects missing or non-string advance.from with 400 without hitting Go', async () => {
    let hitGo = false
    globalThis.fetch = async () => {
      hitGo = true
      throw new Error('should not hit Go')
    }
    let cookie = await sessionCookie('good-tok')
    for (let payload of [{}, { from: {} }, { from: ' ' }]) {
      let res = await router.fetch(
        new Request(new URL(routes.adminApi.advance.href({ orderId: 'PA-1041' }), 'http://localhost'), {
          method: 'POST',
          headers: { Cookie: cookie, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      )
      assert.equal(res.status, 400)
      assert.equal(hitGo, false)
    }
  })

  it('hides dead file download links in OrderHistory when done order files are purged', async () => {
    let purgedDone: Order = {
      ...SAMPLE_ORDER,
      status: 'done',
      receive: { method: 'pickup' },
      files: [{ ...SAMPLE_ORDER.files[0], purgedAt: '2026-12-26T05:00:00.000Z' }],
      events: [
        { at: '2026-12-25T05:00:00.000Z', type: 'ordered' },
        { at: '2026-12-25T05:01:00.000Z', type: 'slip_uploaded' },
        { at: '2026-12-25T05:02:00.000Z', type: 'slip_approved' },
        { at: '2026-12-25T05:03:00.000Z', type: 'printed' },
        { at: '2026-12-25T05:04:00.000Z', type: 'completed' },
      ],
    }
    globalThis.fetch = async (input) => {
      if (new URL(String(input)).pathname === '/order.list') {
        return Response.json({ ok: true, result: { items: [purgedDone], page: 1, perPage: 100, next: false } })
      }
      throw new Error(`unexpected call ${input}`)
    }

    let cookie = await sessionCookie('good-tok')
    let res = await router.fetch(
      new Request(new URL(`${routes.admin.orders.href()}?order=${purgedDone.id}`, 'http://localhost'), {
        headers: { Cookie: cookie },
      }),
    )
    assert.equal(res.status, 200)
    let html = await res.text()
    let deadHref = routes.adminApi.file.href({ orderId: purgedDone.id, fileId: 'f1' })
    assert.match(html, /ลบไฟล์แล้วตามกำหนด/)
    assert.doesNotMatch(html, new RegExp(`<a[^>]*href="${deadHref.replaceAll('/', '\\/')}"`))
  })
})
