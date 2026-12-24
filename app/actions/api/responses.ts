export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** message แสดงให้ผู้ใช้อ่านโดยตรง */
export function failure(message: string, status: number) {
  return json({ message }, status)
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    let body = await request.json()
    return body && typeof body === 'object' ? body : null
  } catch {
    return null
  }
}
