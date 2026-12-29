import { clientEntry, on, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import type { ReceiptSettings } from '../../../shared/order.ts'
import { ApiError, callApi } from '../../public/api.ts'

export const ReceiptSettingsForm = clientEntry(
  import.meta.url,
  function ReceiptSettingsForm(handle: Handle<{ initial: ReceiptSettings }>) {
    let saving = false
    let message: { text: string; error?: boolean } | null = null

    async function save(form: HTMLFormElement) {
      if (saving) return
      saving = true
      message = null
      handle.update()
      try {
        await callApi<ReceiptSettings>(routes.adminApi.saveReceiptSettings.href(), {
          method: 'PUT',
          body: Object.fromEntries(new FormData(form)),
          signal: handle.signal,
        })
        message = { text: 'บันทึกแล้ว ใช้กับใบเสร็จที่ออกหลังจากนี้' }
      } catch (error) {
        if (handle.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          window.location.assign(routes.admin.login.href())
          return
        }
        message = { text: (error as Error).message, error: true }
      }
      saving = false
      handle.update()
    }

    return () => {
      let { taxId, bank, receiver } = handle.props.initial
      return (
        <main class="prices">
          <form
            mix={on('submit', (event) => {
              event.preventDefault()
              void save(event.currentTarget)
            })}
          >
            <h1>ใบเสร็จ</h1>
            <p>ช่องที่เว้นว่างจะเป็นเส้นให้เขียนเติมบนใบเสร็จ ใบที่ออกไปแล้วไม่เปลี่ยนตาม</p>
            <fieldset class="receipt-settings">
              <legend>ข้อมูลของร้าน</legend>
              <label>
                เลขประจำตัวผู้เสียภาษี (13 หลัก)
                <input
                  type="text"
                  name="taxId"
                  inputMode="numeric"
                  maxLength={17}
                  placeholder="เว้นว่างได้"
                  autoComplete="off"
                  defaultValue={taxId}
                />
              </label>
              <label>
                ธนาคารที่รับโอน
                <input
                  type="text"
                  name="bank"
                  maxLength={60}
                  placeholder="เช่น ธนาคารกสิกรไทย"
                  autoComplete="off"
                  defaultValue={bank}
                />
              </label>
              <label>
                ชื่อผู้รับเงิน
                <input
                  type="text"
                  name="receiver"
                  maxLength={60}
                  placeholder="พิมพ์ใต้เส้นเซ็นชื่อ"
                  autoComplete="off"
                  defaultValue={receiver}
                />
              </label>
            </fieldset>
            <div class="save-bar">
              <p role="status" class={message?.error ? 'error' : undefined}>
                {message?.text}
              </p>
              <button class="button primary" type="submit" disabled={saving}>
                {saving ? 'กำลังบันทึก' : 'บันทึก'}
              </button>
            </div>
          </form>
        </main>
      )
    }
  },
)
