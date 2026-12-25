import { on, ref, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import {
  describeJob,
  jobKey,
  RECEIVE_LABELS,
  type Order,
  type Receive,
} from '../../../shared/order.ts'
import { formatBaht, sheetCount } from '../../../shared/pricing.ts'
import { CopyButton } from '../../public/copy-button.tsx'
import { Krud } from '../../public/krud.tsx'

const REJECT_REASONS = ['ยอดเงินไม่ตรง', 'ภาพสลิปไม่ชัด', 'บัญชีปลายทางไม่ถูกต้อง', 'สลิปซ้ำ']

export type SlipVerdict = 'approved' | 'rejected'

/** เทียบสลิปกับยอดที่ต้องได้รับ วางคู่กันในระดับสายตาเดียว */
export function SlipPanel(
  handle: Handle<{
    order: Order
    verdict: SlipVerdict | null
    rejecting: boolean
    onReject: (reason: string) => void
  }>,
) {
  return () => {
    let { order, verdict, rejecting, onReject } = handle.props
    let uploadedAt = order.events.findLast((event) => event.type === 'slip_uploaded')!.at
    let href = `${routes.adminApi.slip.href({ orderId: order.id })}?at=${encodeURIComponent(uploadedAt)}`
    return (
      <div class="slip-check">
        <div class={verdict === 'rejected' ? 'slip-frame shake' : 'slip-frame'}>
          <a href={href} target="_blank" rel="noreferrer">
            <img src={href} alt="สลิปโอนเงิน กดเพื่อดูภาพเต็ม" />
          </a>
          {verdict && (
            <span class="sfx pop" data-verdict={verdict} aria-hidden="true">
              {verdict === 'approved' ? 'ปึ้ง!' : 'เอ๊ะ?'}
            </span>
          )}
        </div>
        <div>
          <p class="amount-due">
            <span>ต้องได้รับ</span> <strong>{formatBaht(order.quote.total)}</strong> บาท
          </p>
          {!rejecting && (
            <ul class="slip-hints">
              <li>
                ลูกค้าสั่งเมื่อ <b>{formatDateTime(order.createdAt)}</b>
              </li>
              <li>
                แนบสลิปเมื่อ <b>{formatDateTime(uploadedAt)}</b>
              </li>
              <li>ดูว่าเงินเข้าบัญชีร้าน และเวลาโอนอยู่หลังเวลาสั่ง</li>
            </ul>
          )}
          {rejecting && (
            <form
              class="reject-reasons"
              mix={[
                ref((node) => node.scrollIntoView({ block: 'nearest' })),
                on('submit', (event) => {
                  event.preventDefault()
                  let reason = String(new FormData(event.currentTarget).get('reason')).trim()
                  if (reason) onReject(reason)
                }),
              ]}
            >
              <h2>ไม่ผ่านเพราะ</h2>
              {REJECT_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  class="button"
                  mix={on('click', () => onReject(reason))}
                >
                  {reason}
                </button>
              ))}
              <div>
                <input
                  type="text"
                  name="reason"
                  aria-label="เหตุผลอื่น"
                  placeholder="หรือพิมพ์เหตุผลอื่น"
                  maxLength={200}
                  required
                  autoComplete="off"
                />
                <button type="submit" class="button">
                  แจ้งลูกค้า
                </button>
              </div>
              <p>ลูกค้าจะเห็นเหตุผลนี้ และแนบสลิปใหม่ได้</p>
            </form>
          )}
        </div>
      </div>
    )
  }
}

/** ใบงานปริ้น ถ้ามีหลายรายการให้ติ๊กทีละรายการ แถบครืดดดยาวตามจำนวนแผ่นที่เสร็จ */
export function PrintPanel(
  handle: Handle<{ order: Order; onToggle: (job: string, printed: boolean) => void }>,
) {
  let justTicked: string | null = null

  return () => {
    let { order, onToggle } = handle.props
    let jobs = order.files.flatMap((file) =>
      file.jobs.map((job, index) => ({ file, job, key: jobKey(file.id, index) })),
    )
    let total = jobs.reduce((sum, { job }) => sum + sheetCount(job), 0)
    let finished = jobs
      .filter(({ key }) => order.printed.includes(key))
      .reduce((sum, { job }) => sum + sheetCount(job), 0)

    return (
      <>
        {jobs.length > 1 && (
          <div class="print-progress">
            <Krud percent={(finished / total) * 100} />
            <p role="status">
              {formatBaht(finished)}/{formatBaht(total)} แผ่น
            </p>
          </div>
        )}
        <ul class="print-jobs">
          {jobs.map(({ file, job, key }) => {
            let printed = order.printed.includes(key)
            let href = routes.adminApi.file.href({ orderId: order.id, fileId: file.id })
            return (
              <li key={key} data-printed={printed ? 'true' : undefined}>
                <p class="sheets">
                  <strong>{formatBaht(sheetCount(job))}</strong> แผ่น
                </p>
                <div>
                  <h2>{describeJob(job)}</h2>
                  <p>
                    {file.name} · หน้า {job.pageRange}
                    {job.pageCount < file.pages && ` จาก ${file.pages}`}
                  </p>
                </div>
                <div class="print-links">
                  <a class="button open-file" href={href} target="_blank" rel="noreferrer">
                    เปิดไฟล์
                  </a>
                  <a href={`${href}?download`} download={file.name}>
                    ดาวน์โหลด
                  </a>
                </div>
                {jobs.length > 1 && (
                  <label class="tick">
                    <input
                      type="checkbox"
                      checked={printed}
                      mix={on('change', (event) => {
                        justTicked = event.currentTarget.checked ? key : null
                        onToggle(key, event.currentTarget.checked)
                      })}
                    />
                    ปริ้นแล้ว
                  </label>
                )}
                {justTicked === key && printed && (
                  <span class="sfx pop" aria-hidden="true">
                    แชะ!
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      </>
    )
  }
}

export function HandoverPanel(handle: Handle<{ order: Order; receive: Receive }>) {
  return () => {
    let { order, receive } = handle.props
    if (receive.method === 'pickup') {
      return (
        <p class="big-note">
          รอลูกค้ามารับ ถามเลขออเดอร์ <strong>{order.id}</strong>
        </p>
      )
    }

    let app = RECEIVE_LABELS[receive.method]
    if (receive.booking === 'customer') {
      return (
        <p class="big-note">
          ลูกค้าเรียก {app} มารับที่ร้านเอง ไรเดอร์จะแจ้งเลข <strong>{order.id}</strong>
        </p>
      )
    }

    let fields: [string, string][] = [
      ['ชื่อผู้รับ', receive.name],
      ['เบอร์โทร', receive.phone],
      ['ที่อยู่', receive.address],
      ['บอกไรเดอร์', receive.riderNote ?? ''],
    ]
    return (
      <>
        <p class="big-note">
          {order.status === 'delivering'
            ? `${app} กำลังไปส่ง`
            : `เปิดแอป ${app} แล้วคัดลอกไปวางทีละช่อง`}
        </p>
        <dl class="copy-list">
          {fields
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
                <CopyButton text={value} label={label} />
              </div>
            ))}
        </dl>
        <p class="hint">ค่าส่งแยกในแอป {app}</p>
      </>
    )
  }
}

/** งานที่ต้องรอลูกค้าทำอะไรก่อน */
export function CustomerPanel(handle: Handle<{ order: Order }>) {
  return () => {
    let { order } = handle.props
    let rejected = order.events.findLast((event) => event.type === 'slip_rejected')
    return (
      <>
        <p class="big-note">
          {order.status === 'slip_rejected'
            ? `รอสลิปใหม่ (${rejected?.note})`
            : 'ปริ้นเสร็จแล้ว แต่ลูกค้ายังไม่เลือกวิธีรับ'}
        </p>
        <dl class="copy-list">
          <div>
            <dt>โทรถาม</dt>
            <dd>{order.customer.phone}</dd>
            <CopyButton text={order.customer.phone} label="เบอร์โทร" />
          </div>
          <div>
            <dt>ลิงก์ของลูกค้า</dt>
            <dd>{order.status === 'slip_rejected' ? 'แนบสลิปใหม่' : 'เลือกวิธีรับ'}ได้ในลิงก์นี้</dd>
            <CopyButton
              text={() => new URL(routes.order.href({ token: order.token }), location.href).href}
              label="ลิงก์ติดตามออเดอร์"
            />
          </div>
        </dl>
      </>
    )
  }
}

function formatDateTime(iso: string): string {
  let date = new Date(iso)
  let options = { timeZone: 'Asia/Bangkok' } as const
  let day = date.toLocaleDateString('en-GB', { ...options, day: '2-digit', month: '2-digit' })
  let time = date.toLocaleTimeString('en-GB', { ...options, hour: '2-digit', minute: '2-digit' })
  return `${day} ${time} น.`
}
