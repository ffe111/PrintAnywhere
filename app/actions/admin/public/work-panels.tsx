import { on, ref, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import {
  paysShopForDelivery,
  RECEIVE_LABELS,
  workSteps,
  type Order,
  type Receive,
} from '../../../shared/order.ts'
import { formatBaht, unitOf } from '../../../shared/pricing.ts'
import { CopyButton } from '../../public/copy-button.tsx'
import { Krud } from '../../public/krud.tsx'
import { NightMate } from '../../public/night-mate.tsx'
import { Rider } from '../../public/street-art.tsx'
import { PrintFiles } from './print-files.tsx'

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
            ต้องได้รับ <strong>{formatBaht(order.quote.total)}</strong> บาท
          </p>
          <ul class="slip-hints">
            <li>
              ลูกค้าสั่งเมื่อ <b>{formatDateTime(order.createdAt)}</b>
            </li>
            <li>
              แนบสลิปเมื่อ <b>{formatDateTime(uploadedAt)}</b>
            </li>
            <li>ดูว่าเงินเข้าบัญชีร้าน และเวลาโอนอยู่หลังเวลาสั่ง</li>
          </ul>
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

/** ใส่ยอดที่คุยกันใน LINE ปุ่มยืนยันอยู่แถบล่าง (form="discount-form") */
export function DiscountPanel(handle: Handle<{ order: Order; onAgree: (total: number) => void }>) {
  let draft: number | null = null

  return () => {
    let { order, onAgree } = handle.props
    // คุยเฉพาะค่างาน ค่าส่งบวกเพิ่มต่างหาก
    let work = order.quote.total - (order.quote.delivery ?? 0)
    let regular = work + (order.quote.discount ?? 0)
    let agreed = order.discount === 'agreed' ? work : null
    let total = draft ?? agreed
    return (
      <>
        <p class="big-note">
          {order.discount === 'requested' ? (
            `ลูกค้าจะทักมาใน LINE พร้อมเลข ${order.id}`
          ) : agreed === null ? (
            'แจ้งลูกค้าว่าไม่ลดแล้ว รอลูกค้าจ่ายราคาปกติ เปลี่ยนใจใส่ราคาใหม่ได้'
          ) : (
            `ตกลงที่ ${formatBaht(agreed)} บาทแล้ว รอลูกค้าจ่าย แก้ได้จนกว่าจะแนบสลิป`
          )}
        </p>
        <form
          id="discount-form"
          class="deal"
          mix={on('submit', (event) => {
            event.preventDefault()
            onAgree(Number(new FormData(event.currentTarget).get('total')))
          })}
        >
          <p>
            ราคาปกติ
            <span>
              <b>{formatBaht(regular)}</b> บาท
            </span>
          </p>
          <label>
            ราคาที่ตกลงกัน
            <span>
              <input
                type="number"
                name="total"
                inputMode="decimal"
                min="0.01"
                max={String(Math.round(regular * 100 - 1) / 100)}
                step="0.01"
                required
                autoComplete="off"
                defaultValue={agreed === null ? undefined : String(agreed)}
                mix={on('input', (event) => {
                  draft = event.currentTarget.valueAsNumber || null
                  handle.update()
                })}
              />
              บาท
            </span>
          </label>
          <p role="status">
            {total === null || total <= 0
              ? 'ใส่ยอดสุดท้ายที่ลูกค้าต้องจ่าย ไม่รวมค่าส่ง'
              : total >= regular
                ? 'ต้องต่ำกว่าราคาปกติ'
                : `ลดให้ ${formatBaht(regular - total)} บาท (${formatBaht(Math.round((1 - total / regular) * 100))}%)`}
          </p>
        </form>
        <PrintFiles order={order} unpaid={order.discount !== 'requested'} />
      </>
    )
  }
}

/** ลูกค้าจ่ายค่าส่งรวมกับร้าน ร้านเช็กราคาในแอปไรเดอร์แล้วใส่ที่นี่ ปุ่มยืนยันอยู่แถบล่าง (form="delivery-form") */
export function DeliveryPanel(
  handle: Handle<{
    order: Order
    receive: Extract<Receive, { booking: 'shop' }>
    onQuote: (fee: number) => void
  }>,
) {
  let draft: number | null = null

  return () => {
    let { order, receive, onQuote } = handle.props
    let current = order.quote.delivery ?? 0
    let work = order.quote.total - current
    let fee = draft ?? current
    let app = RECEIVE_LABELS[receive.method]
    return (
      <>
        <p class="big-note">
          {current > 0
            ? `แจ้งค่าส่ง ${formatBaht(current)} บาทแล้ว รอลูกค้าจ่าย แก้ได้จนกว่าจะแนบสลิป`
            : `เช็กค่าส่งในแอป ${app} แล้วใส่ที่นี่ ลูกค้าจะเห็น QR รวมยอดทันที`}
        </p>
        <RecipientFields receive={receive} />
        <form
          id="delivery-form"
          class="deal"
          mix={on('submit', (event) => {
            event.preventDefault()
            onQuote(Number(new FormData(event.currentTarget).get('fee')))
          })}
        >
          <p>
            ค่างาน
            <span>
              <b>{formatBaht(work)}</b> บาท
            </span>
          </p>
          <label>
            ค่าส่ง
            <span>
              <input
                type="number"
                name="fee"
                inputMode="decimal"
                min="1"
                max="100000"
                step="0.01"
                required
                autoComplete="off"
                defaultValue={current > 0 ? String(current) : undefined}
                mix={on('input', (event) => {
                  draft = event.currentTarget.valueAsNumber || 0
                  handle.update()
                })}
              />
              บาท
            </span>
          </label>
          <p role="status">
            {fee > 0
              ? `ลูกค้าต้องโอน ${formatBaht(work + fee)} บาท`
              : 'เผื่อราคาขึ้นไว้ด้วย ค่ารถตอนเรียกจริงอาจแพงกว่าตอนนี้'}
          </p>
        </form>
        <PrintFiles order={order} unpaid />
      </>
    )
  }
}

/** คัดลอกไปวางในแอปไรเดอร์ทีละช่อง */
function RecipientFields(handle: Handle<{ receive: Extract<Receive, { booking: 'shop' }> }>) {
  return () => {
    let { receive } = handle.props
    let fields: [string, string][] = [
      ['ชื่อผู้รับ', receive.name],
      ['เบอร์โทร', receive.phone],
      ['ที่อยู่', receive.address],
      ['บอกไรเดอร์', receive.riderNote ?? ''],
    ]
    return (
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
    )
  }
}

/** ลูกค้าเลือกวิธีรับแล้วแต่ยังไม่จ่าย ให้ร้านเห็นงานล่วงหน้า */
export function UnpaidPanel(handle: Handle<{ order: Order }>) {
  return () => {
    let { order } = handle.props
    return (
      <>
        <p class="big-note">
          รอลูกค้าจ่าย {formatBaht(order.quote.total)} บาท ยังไม่ต้องปริ้น
        </p>
        <p class="hint">แนบสลิปแล้วงานนี้จะย้ายไปกลุ่มตรวจสลิปเอง ถ้าไม่จ่ายจะหายจากคิวใน 2 วัน</p>
        <PrintFiles order={order} unpaid />
      </>
    )
  }
}

/** แถบครืดดดยาวตามจำนวนแผ่นที่เสร็จ */
export function PrintPanel(
  handle: Handle<{ order: Order; onToggle: (job: string, printed: boolean) => void }>,
) {
  return () => {
    let { order, onToggle } = handle.props
    let jobs = order.files.flatMap((file) =>
      workSteps(file).map(({ key, sheets, job }) => ({
        sheets,
        unit: unitOf(job.paper),
        printed: order.printed.includes(key),
      })),
    )
    let total = jobs.reduce((sum, { sheets }) => sum + sheets, 0)
    let finished = jobs.reduce((sum, { sheets, printed }) => sum + (printed ? sheets : 0), 0)

    return (
      <>
        <div class="print-progress">
          <Krud percent={(finished / total) * 100} />
          <p role="status">
            {formatBaht(finished)}/{formatBaht(total)}{' '}
            {jobs.every(({ unit }) => unit === jobs[0].unit) ? jobs[0].unit : 'ชิ้น'}
          </p>
        </div>
        <PrintFiles order={order} onToggle={onToggle} />
      </>
    )
  }
}

export function HandoverPanel(handle: Handle<{ order: Order; receive: Receive }>) {
  return () => {
    let { order, receive } = handle.props
    if (receive.method === 'pickup') {
      return (
        <div class="ask-number">
          <p>
            รอลูกค้ามารับ ถามเลขออเดอร์
            <strong>{order.id}</strong>
          </p>
          <NightMate mood="awake" />
        </div>
      )
    }

    let app = RECEIVE_LABELS[receive.method]
    if (receive.booking === 'customer') {
      return (
        <div class="ask-number">
          <p>
            ไรเดอร์ {app} จะมาแจ้งเลข
            <strong>{order.id}</strong>
          </p>
          <Rider app={receive.method} />
        </div>
      )
    }

    return (
      <>
        <p class="big-note">
          {order.status === 'delivering'
            ? `${app} กำลังไปส่ง`
            : `เปิดแอป ${app} แล้วคัดลอกไปวางทีละช่อง`}
        </p>
        <RecipientFields receive={receive} />
        <p class="rider-pay">
          {paysShopForDelivery(receive) ? (
            <>
              <b>ร้านจ่ายค่ารถเอง</b> ลูกค้าจ่ายค่าส่ง {formatBaht(order.quote.delivery ?? 0)} บาทรวมมาแล้ว
              ห้ามเก็บปลายทาง
            </>
          ) : (
            <>
              <b>เก็บค่าส่งปลายทาง</b> เลือกให้ผู้รับเป็นคนจ่ายในแอป {app}
            </>
          )}
        </p>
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
