export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** เรียก API แล้วคืน JSON ถ้าไม่สำเร็จจะ throw ข้อความที่แสดงให้ผู้ใช้อ่านได้ */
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
    throw new ApiError(body?.message ?? 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง', response.status)
  }
  return response.status === 204 ? (undefined as T) : response.json()
}

/** ส่งไฟล์พร้อมบอกความคืบหน้า 0-100 ใช้ XHR เพราะ fetch บอกความคืบหน้าขาอัพโหลดไม่ได้ */
export function uploadForm<T>(
  href: string,
  form: FormData,
  onProgress: (percent: number) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let request = new XMLHttpRequest()
    request.open('POST', href)
    request.responseType = 'json'
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
    })
    request.addEventListener('load', () => {
      if (request.status >= 200 && request.status < 300) resolve(request.response)
      else reject(new ApiError(request.response?.message ?? 'ส่งไม่สำเร็จ ลองใหม่อีกครั้ง', request.status))
    })
    request.addEventListener('error', () => {
      reject(new Error('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่'))
    })
    request.send(form)
  })
}
