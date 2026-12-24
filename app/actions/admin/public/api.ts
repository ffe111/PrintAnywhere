/** เรียก API แล้วคืน JSON ถ้าไม่สำเร็จจะ throw ข้อความที่แสดงให้แอดมินอ่านได้ */
export async function callApi<T>(
  href: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let response: Response
  try {
    response = await fetch(href, {
      method: init.method ?? 'GET',
      headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
    })
  } catch (error) {
    if (init.signal?.aborted) throw error
    throw new Error('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง')
  }
  if (!response.ok) {
    let body = await response.json().catch(() => null)
    throw new Error(body?.message ?? 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง')
  }
  return response.status === 204 ? (undefined as T) : response.json()
}
