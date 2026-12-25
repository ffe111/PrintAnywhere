import { clearAdminCookie } from '../../data/admin-session.ts'
import { BackendError } from '../../data/backend.ts'

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

export function failure(message: string, status: number) {
  return json({ message }, status)
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    let body = await request.json()
    return body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export async function respond(work: () => Promise<unknown>, status = 200): Promise<Response> {
  try {
    let result = await work()
    return result instanceof Response ? result : json(result, status)
  } catch (error) {
    if (!(error instanceof BackendError)) throw error
    let response = failure(error.message, error.status)
    if (error.status === 401) {
      response.headers.set('Set-Cookie', await clearAdminCookie())
    }
    return response
  }
}
