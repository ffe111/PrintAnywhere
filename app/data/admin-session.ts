import { createCookie } from 'remix/cookie'
import { getContext } from 'remix/middleware/async-context'

const TOKEN_PATTERN = /^[A-Za-z0-9_-]+$/

export const adminSessionCookie = createCookie('pa_admin_session', {
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
})

function currentRequest(request?: Request): Request | undefined {
  if (request) return request
  try {
    return getContext().request
  } catch {
    return undefined
  }
}

function isSecureCookie(request?: Request): boolean {
  if (process.env.COOKIE_SECURE === 'true') return true
  if (process.env.COOKIE_SECURE === 'false') return false
  let req = currentRequest(request)
  if (!req) return false
  let proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  if (proto === 'https') return true
  return new URL(req.url).protocol === 'https:'
}

export async function getAdminToken(request?: Request): Promise<string | null> {
  let req = request ?? getContext().request
  let cookieHeader = req.headers.get('Cookie')
  if (!cookieHeader) return null
  let value = await adminSessionCookie.parse(cookieHeader)
  return typeof value === 'string' && TOKEN_PATTERN.test(value) ? value : null
}

export function serializeAdminCookie(
  token: string,
  expiresAt?: string,
  request?: Request,
): Promise<string> {
  let expires = expiresAt ? new Date(expiresAt) : undefined
  return adminSessionCookie.serialize(token, {
    secure: isSecureCookie(request),
    expires: expires && !Number.isNaN(expires.getTime()) ? expires : undefined,
  })
}

export function clearAdminCookie(request?: Request): Promise<string> {
  return adminSessionCookie.serialize('', {
    secure: isSecureCookie(request),
    maxAge: 0,
    expires: new Date(0),
  })
}
