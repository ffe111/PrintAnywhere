import { AsyncLocalStorage } from 'node:async_hooks'

import { getContext } from 'remix/middleware/async-context'

import type { Order, OrderStatus, Receive, ReceiptSettings } from '../shared/order.ts'
import type { PriceTable } from '../shared/pricing.ts'
import type { PageSettings } from '../shared/sheets.ts'
import { getAdminToken } from './admin-session.ts'

const clientIpStorage = new AsyncLocalStorage<string>()

export function runWithClientIp<T>(ip: string, work: () => T): T {
  return clientIpStorage.run(ip, work)
}

export function resolveClientIp(
  request: Request,
  clientAddress: string,
  trustProxy: boolean,
): string {
  if (!trustProxy) return clientAddress
  let realIp = request.headers.get('x-real-ip')?.trim()
  if (realIp) return realIp
  let xff = request.headers.get('x-forwarded-for')
  if (xff) {
    let parts = xff.split(',')
    for (let i = parts.length - 1; i >= 0; i--) {
      let candidate = parts[i].trim()
      if (candidate) return candidate
    }
  }
  return clientAddress
}

// --- Types & errors ---

export interface AdminIdentity {
  adminId: string
  username: string
}

interface GoEnvelope<T> {
  ok?: boolean
  result?: T
  error?: {
    code?: string
    message?: string
    items?: string[]
  }
}

export class BackendError extends Error {
  code: string
  status: number
  items?: string[]

  constructor(code: string, message: string, status: number, items?: string[]) {
    super(message)
    this.name = 'BackendError'
    this.code = code
    this.status = status
    this.items = items
  }
}

export function mapGoErrorStatus(code: string): number {
  switch (code) {
    case 'VALIDATION':
    case 'INVALID_REQUEST':
      return 400
    case 'UNAUTHORIZED':
    case 'INVALID_CREDENTIALS':
      return 401
    case 'NOT_FOUND':
      return 404
    case 'CONFLICT':
      return 409
    case 'FILE_TOO_LARGE':
      return 413
    case 'TOO_MANY_REQUESTS':
      return 429
    case 'UNAVAILABLE':
      return 503
    default:
      return 500
  }
}

// --- Low-level HTTP transport ---

function backendBaseUrl(): string {
  let raw = process.env.BACKEND_URL?.trim()
  if (!raw) throw new BackendError('UNAVAILABLE', 'ยังไม่ได้ตั้งค่า BACKEND_URL', 503)
  return raw.replace(/\/+$/, '')
}

function errorMessage(error: GoEnvelope<unknown>['error']): string {
  if (error?.items?.length) return error.items.join(', ')
  return error?.message || 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง'
}

function toBackendError(envelope: GoEnvelope<unknown> | null, fallbackStatus = 500): BackendError {
  let code = envelope?.error?.code || 'INTERNAL_SERVER_ERROR'
  let status = envelope?.error?.code ? mapGoErrorStatus(code) : fallbackStatus
  return new BackendError(code, errorMessage(envelope?.error), status, envelope?.error?.items)
}

function resolveSignal(explicit?: AbortSignal | null): AbortSignal | undefined {
  if (explicit) return explicit
  try {
    return getContext().request.signal
  } catch {
    return undefined
  }
}

async function fetchGo(
  path: string,
  init: RequestInit & { token?: string; auth?: boolean },
): Promise<Response> {
  let headers = new Headers(init.headers)
  let token = init.token ?? (init.auth ? await getAdminToken() : null)
  if (init.auth && !token) {
    throw new BackendError('UNAUTHORIZED', 'กรุณาเข้าสู่ระบบก่อนใช้งาน', 401)
  }
  if (token) headers.set('Authorization', `Bearer ${token}`)
  let clientIp = clientIpStorage.getStore()?.trim()
  if (clientIp) headers.set('X-Forwarded-For', clientIp)

  let signal = resolveSignal(init.signal)
  try {
    return await fetch(`${backendBaseUrl()}${path}`, {
      ...init,
      method: init.method ?? 'POST',
      headers,
      signal,
    })
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error
    throw new BackendError('UNAVAILABLE', 'เชื่อมต่อเซิร์ฟเวอร์หลังบ้านไม่ได้', 503)
  }
}

export async function callGo<T>(
  path: string,
  init: RequestInit & { token?: string; auth?: boolean } = {},
): Promise<T> {
  let response = await fetchGo(path, init)
  let body = (await response.json().catch(() => null)) as GoEnvelope<T> | null
  if (!body || typeof body !== 'object') {
    throw toBackendError(null, response.ok ? 500 : response.status)
  }
  if (!body.ok) throw toBackendError(body, response.ok ? 500 : response.status)
  return body.result as T
}

function postJson<T>(
  path: string,
  body: unknown,
  opts: { auth?: boolean; signal?: AbortSignal } = {},
): Promise<T> {
  return callGo<T>(path, {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    ...opts,
  })
}

async function streamFile(path: string, signal?: AbortSignal): Promise<Response | null> {
  let response = await fetchGo(path, { method: 'GET', auth: true, signal })
  if (response.status === 404) {
    await response.body?.cancel()
    return null
  }

  let contentType = response.headers.get('Content-Type') ?? ''
  if (contentType.includes('application/json')) {
    let body = (await response.json().catch(() => null)) as GoEnvelope<unknown> | null
    throw toBackendError(body?.ok === false ? body : null, response.ok ? 500 : response.status)
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new BackendError('INTERNAL_SERVER_ERROR', 'โหลดไฟล์ไม่สำเร็จ', response.status)
  }

  let headers = new Headers({
    'Cache-Control': 'no-store',
    'Content-Type': contentType || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
  })
  for (let name of ['Content-Disposition', 'Content-Length']) {
    let value = response.headers.get(name)
    if (value) headers.set(name, value)
  }
  return new Response(response.body, { status: 200, headers })
}

// --- Public API methods ---

export const backend = {
  // Auth
  login(username: string, password: string, signal?: AbortSignal) {
    return postJson<{ accessToken: string; expiresAt: string; admin: AdminIdentity }>(
      '/auth.login',
      { username, password },
      { signal },
    )
  },

  me(token: string, signal?: AbortSignal) {
    return callGo<AdminIdentity>('/auth.me', { token, signal })
  },

  async logout(token: string, signal?: AbortSignal): Promise<void> {
    try {
      await callGo('/auth.logout', { token, signal })
    } catch (error) {
      if (error instanceof BackendError && (error.status === 401 || error.status === 503)) return
      throw error
    }
  },

  // Customer orders
  createOrder(input: {
    name: string
    phone: string
    files: File[]
    settings: PageSettings[][]
    staple: boolean[]
    askDiscount: boolean
    signal?: AbortSignal
  }) {
    let form = new FormData()
    form.set('name', input.name)
    form.set('phone', input.phone)
    form.set('settings', JSON.stringify(input.settings))
    form.set('staple', JSON.stringify(input.staple))
    if (input.askDiscount) form.set('askDiscount', 'true')
    for (let file of input.files) form.append('files', file, file.name)
    return callGo<{ token: string }>('/order.create', { body: form, signal: input.signal })
  },

  async getOrderByToken(token: string, signal?: AbortSignal): Promise<Order | null> {
    if (!token.trim()) return null
    try {
      return await postJson<Order>('/order.getByToken', { token }, { signal })
    } catch (error) {
      if (error instanceof BackendError && error.code === 'NOT_FOUND') return null
      throw error
    }
  },

  requestDiscount(token: string, requested: boolean, signal?: AbortSignal) {
    return postJson<Order>('/order.requestDiscount', { token, requested }, { signal })
  },

  /** seenTotal คือยอดที่ลูกค้าเห็นตอนจ่าย ถ้าร้านเพิ่งปรับราคา Go จะไม่รับสลิป */
  submitSlip(token: string, slip: File, seenTotal: string | null, signal?: AbortSignal) {
    let form = new FormData()
    form.set('token', token)
    if (seenTotal) form.set('total', seenTotal)
    form.set('slip', slip, slip.name)
    return callGo<Order>('/order.submitSlip', { body: form, signal })
  },

  chooseReceive(token: string, receive: Receive, signal?: AbortSignal) {
    return postJson<Order>('/order.chooseReceive', { token, receive }, { signal })
  },

  issueReceipt(
    token: string,
    input: { name: string; address: string; withDelivery: boolean },
    signal?: AbortSignal,
  ) {
    return postJson<Order>('/order.issueReceipt', { token, ...input }, { signal })
  },

  // Admin orders
  getOrder(id: string, signal?: AbortSignal) {
    return postJson<Order>('/order.get', { id }, { auth: true, signal })
  },

  setDelivery(id: string, fee: number, signal?: AbortSignal) {
    return postJson<Order>('/order.setDelivery', { id, fee }, { auth: true, signal })
  },

  cancelReceipt(id: string, signal?: AbortSignal) {
    return postJson<Order>('/order.cancelReceipt', { id }, { auth: true, signal })
  },

  async listOrders(signal?: AbortSignal): Promise<Order[]> {
    let all: Order[] = []
    let seen = new Set<string>()
    for (let page = 1; ; page++) {
      let res = await postJson<{ items: Order[]; next: boolean }>(
        '/order.list',
        { paginate: { page, perPage: 100 } },
        { auth: true, signal },
      )
      for (let order of res.items) {
        if (seen.has(order.id)) continue
        seen.add(order.id)
        all.push(order)
      }
      if (!res.next || res.items.length === 0) return all
    }
  },

  /** total เป็น null เมื่อร้านไม่ลด */
  setDiscount(id: string, total: number | null, signal?: AbortSignal) {
    return postJson<Order>('/order.setDiscount', { id, total }, { auth: true, signal })
  },

  reviewSlip(
    id: string,
    review: { approved: true } | { approved: false; reason: string },
    signal?: AbortSignal,
  ) {
    let body = review.approved ? { id, approved: true } : { id, approved: false, reason: review.reason }
    return postJson<Order>('/order.reviewSlip', body, { auth: true, signal })
  },

  advance(id: string, from: OrderStatus, signal?: AbortSignal) {
    return postJson<Order>('/order.advance', { id, from }, { auth: true, signal })
  },

  undo(id: string, eventAt: string, signal?: AbortSignal) {
    return postJson<Order>('/order.undo', { id, eventAt }, { auth: true, signal })
  },

  markPrinted(id: string, job: string, printed: boolean, signal?: AbortSignal) {
    return postJson<Order>('/order.setPrinted', { id, job, printed }, { auth: true, signal })
  },

  streamFile(orderId: string, fileId: string, download: boolean, signal?: AbortSignal) {
    let query = new URLSearchParams({ orderId, fileId })
    if (download) query.set('download', '1')
    return streamFile(`/order.file?${query}`, signal)
  },

  streamSlip(orderId: string, signal?: AbortSignal) {
    let query = new URLSearchParams({ orderId })
    return streamFile(`/order.slip?${query}`, signal)
  },

  // Receipt settings
  getReceiptSettings(signal?: AbortSignal) {
    return postJson<ReceiptSettings>('/receipt.getSettings', {}, { auth: true, signal })
  },

  saveReceiptSettings(settings: ReceiptSettings, signal?: AbortSignal) {
    return postJson<ReceiptSettings>('/receipt.saveSettings', settings, { auth: true, signal })
  },

  // Prices
  getPrices(signal?: AbortSignal) {
    return callGo<PriceTable>('/price.get', { signal })
  },

  savePrices(prices: PriceTable, signal?: AbortSignal) {
    return postJson<PriceTable>('/price.save', prices, { auth: true, signal })
  },
}
