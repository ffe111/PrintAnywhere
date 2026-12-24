import { clientEntry, on, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import {
  canChooseReceive,
  canSubmitSlip,
  describeJob,
  MAX_SLIP_MB,
  RECEIVE_LABELS,
  type Order,
  type OrderStatus,
  type Receive,
} from '../../../shared/order.ts'
import { formatBaht, sheetCount } from '../../../shared/pricing.ts'
import { SHOP } from '../../../shared/shop.ts'
import { callApi, uploadForm } from '../../public/api.ts'
import { CopyButton } from '../../public/copy-button.tsx'
import { QuoteTable, ReceiptHead } from '../../public/receipt.tsx'
import { SampleQr } from './sample-qr.tsx'

const POLL_MS = 5000
const STEPS = ['จ่ายเงิน', 'ตรวจสลิป', 'ปริ้น', 'รับงาน']
const STEP_OF: Record<OrderStatus, number> = {
  awaiting_payment: 0,
  slip_rejected: 0,
  slip_review: 1,
  printing: 2,
  ready: 3,
  delivering: 3,
  done: 4,
}
const METHODS: { id: Receive['method']; detail: string }[] = [
  { id: 'pickup', detail: `${SHOP.address} เปิด 24 ชม.` },
  { id: 'lineman', detail: 'ร้านเรียกรถให้ ค่าส่งแยกต่างหาก' },
  { id: 'grab', detail: 'ร้านเรียกรถให้ ค่าส่งแยกต่างหาก' },
]

export const OrderTracker = clientEntry(
  import.meta.url,
  function OrderTracker(handle: Handle<{ initialOrder: Order; nightMinimum: number }>) {
    let order = handle.props.initialOrder
    let params = { token: order.token }
    let busy = false
    let slipPreview: string | null = null
    let slipProgress = 0
    let slipError = ''
    let method: Receive['method'] | null = order.receive?.method ?? null
    let changingReceive = false
    let receiveError = ''

    handle.queueTask(() => {
      let timer = setInterval(async () => {
        if (busy || order.status === 'done') return
        try {
          let latest = await callApi<Order>(routes.orderApi.show.href(params), {
            signal: handle.signal,
          })
          // ลูกค้าเพิ่งส่งข้อมูลระหว่างรอ ผลนี้จึงเก่าไปแล้ว
          if (busy || latest.events.length < order.events.length) return
          order = latest
          handle.update()
        } catch {
          // ลองใหม่รอบถัดไป
        }
      }, POLL_MS)
      handle.signal.addEventListener('abort', () => clearInterval(timer))
    })

    function clearSlip() {
      if (slipPreview) URL.revokeObjectURL(slipPreview)
      slipPreview = null
    }

    async function submitSlip(form: HTMLFormElement) {
      if (busy) return
      busy = true
      slipError = ''
      slipProgress = 0
      handle.update()
      try {
        order = await uploadForm<Order>(
          routes.orderApi.slip.href(params),
          new FormData(form),
          (percent) => {
            slipProgress = percent
            handle.update()
          },
        )
        clearSlip()
        window.scrollTo({ top: 0 })
      } catch (error) {
        slipError = (error as Error).message
      }
      busy = false
      handle.update()
    }

    async function submitReceive(form: HTMLFormElement) {
      if (busy) return
      busy = true
      receiveError = ''
      handle.update()
      try {
        order = await callApi<Order>(routes.orderApi.receive.href(params), {
          method: 'PUT',
          body: Object.fromEntries(new FormData(form)),
        })
        changingReceive = false
      } catch (error) {
        receiveError = (error as Error).message
      }
      busy = false
      handle.update()
    }

    function renderPayment() {
      return (
        <section class="card payment" aria-labelledby="payment-title">
          <h2 id="payment-title">
            {order.status === 'slip_rejected' ? 'แนบสลิปใหม่' : 'สแกน QR แล้วแนบสลิป'}
          </h2>
          <div class="payment-body">
            <div class="payment-qr">
              <SampleQr />
              <strong>{formatBaht(order.quote.total)} บาท</strong>
              <span>ค่าปริ้น ยังไม่รวมค่าส่ง</span>
            </div>
            <form
              mix={on('submit', (event) => {
                event.preventDefault()
                void submitSlip(event.currentTarget)
              })}
            >
              <label class="slip-picker">
                {slipPreview ? (
                  <img src={slipPreview} alt="สลิปที่เลือก กดเพื่อเปลี่ยนรูป" />
                ) : (
                  <span>
                    <b>เลือกรูปสลิป</b>
                    JPG หรือ PNG ไม่เกิน {MAX_SLIP_MB} MB
                  </span>
                )}
                <input
                  type="file"
                  name="slip"
                  accept="image/jpeg,image/png"
                  required
                  mix={on('change', (event) => {
                    clearSlip()
                    slipError = ''
                    let file = event.currentTarget.files?.[0]
                    if (file) slipPreview = URL.createObjectURL(file)
                    handle.update()
                  })}
                />
              </label>
              {slipError && (
                <p class="form-error" role="alert">
                  {slipError}
                </p>
              )}
              <button type="submit" class="button primary" disabled={busy || !slipPreview}>
                {busy && slipPreview ? `กำลังส่งสลิป ${slipProgress}%` : 'ส่งสลิป'}
              </button>
            </form>
          </div>
        </section>
      )
    }

    function renderReceive() {
      let { receive } = order
      if (receive && !changingReceive) {
        return (
          <section class="card" aria-labelledby="receive-title">
            <h2 id="receive-title">วิธีรับ: {RECEIVE_LABELS[receive.method]}</h2>
            {receive.method === 'pickup' ? (
              <p>{SHOP.address} เปิด 24 ชม.</p>
            ) : (
              <>
                <p class="address">{receive.address}</p>
                {receive.riderNote && <p>ถึงไรเดอร์: {receive.riderNote}</p>}
                <p class="muted">ค่าส่งแยกต่างหาก จ่ายผ่าน {RECEIVE_LABELS[receive.method]}</p>
              </>
            )}
            {canChooseReceive(order.status) && (
              <button
                type="button"
                class="button"
                mix={on('click', () => {
                  method = receive.method
                  changingReceive = true
                  handle.update()
                })}
              >
                เปลี่ยนวิธีรับ
              </button>
            )}
          </section>
        )
      }
      if (!canChooseReceive(order.status)) return null

      let saved = receive && receive.method !== 'pickup' ? receive : null
      return (
        <section class="card choose-receive" aria-labelledby="receive-title">
          <h2 id="receive-title">รับเอกสารแบบไหน</h2>
          <form
            mix={on('submit', (event) => {
              event.preventDefault()
              void submitReceive(event.currentTarget)
            })}
          >
            <fieldset>
              <legend class="visually-hidden">วิธีรับเอกสาร</legend>
              {METHODS.map(({ id, detail }) => (
                <label key={id} class="method">
                  <input
                    type="radio"
                    name="method"
                    value={id}
                    required
                    checked={method === id}
                    mix={on('change', () => {
                      method = id
                      handle.update()
                    })}
                  />
                  <span>
                    <b>{RECEIVE_LABELS[id]}</b>
                    {detail}
                  </span>
                </label>
              ))}
            </fieldset>
            {(method === 'lineman' || method === 'grab') && (
              <div class="address-fields">
                <label>
                  ที่อยู่จัดส่ง
                  <textarea
                    name="address"
                    rows={3}
                    required
                    maxLength={500}
                    autoComplete="street-address"
                    defaultValue={saved?.address}
                  />
                </label>
                <label>
                  ลิงก์ Google Maps (ไม่บังคับ)
                  <input
                    type="url"
                    name="mapUrl"
                    maxLength={500}
                    placeholder="https://maps.app.goo.gl/..."
                    defaultValue={saved?.mapUrl}
                  />
                </label>
                <label>
                  บอกไรเดอร์ (ไม่บังคับ)
                  <input
                    type="text"
                    name="riderNote"
                    maxLength={200}
                    placeholder="เช่น ฝากไว้ที่ป้อมยาม"
                    defaultValue={saved?.riderNote}
                  />
                </label>
              </div>
            )}
            {receiveError && (
              <p class="form-error" role="alert">
                {receiveError}
              </p>
            )}
            <div class="form-buttons">
              {receive && (
                <button
                  type="button"
                  class="button"
                  mix={on('click', () => {
                    changingReceive = false
                    receiveError = ''
                    handle.update()
                  })}
                >
                  ไม่เปลี่ยน
                </button>
              )}
              <button type="submit" class="button primary" disabled={busy || !method}>
                ยืนยันวิธีรับ
              </button>
            </div>
          </form>
        </section>
      )
    }

    return () => {
      let [title, detail] = headline(order)
      let current = STEP_OF[order.status]
      return (
        <main class="track">
          <section class="track-status" data-status={order.status} aria-labelledby="track-title">
            <p>ออเดอร์ {order.id}</p>
            <div role="status">
              <h1 id="track-title">{title}</h1>
              {detail && <p>{detail}</p>}
            </div>
            <ol>
              {STEPS.map((step, index) => (
                <li
                  key={step}
                  data-state={index < current ? 'done' : index === current ? 'current' : 'next'}
                  aria-current={index === current ? 'step' : undefined}
                >
                  {step}
                </li>
              ))}
            </ol>
          </section>

          <div class="track-body">
            <div class="track-main">
              {canSubmitSlip(order.status) && renderPayment()}
              {renderReceive()}
              <section class="card keep-link" aria-labelledby="link-title">
                <h2 id="link-title">เก็บลิงก์นี้ไว้</h2>
                <p>ใช้กลับมาดูสถานะ แนบสลิป หรือเลือกวิธีรับ อย่าส่งให้คนอื่น เพราะเห็นข้อมูลออเดอร์ได้</p>
                <CopyButton text={() => window.location.href} label="ลิงก์ติดตามออเดอร์" />
              </section>
            </div>

            <div class="receipt">
              <ReceiptHead kind={`ออเดอร์ ${order.id}`} />
              <ul class="receipt-files">
                {order.files.map((file) => (
                  <li key={file.id}>
                    <b>{file.name}</b>
                    {file.jobs.map((job) => (
                      <small key={job.pageRange}>
                        หน้า {job.pageRange} · {describeJob(job)} · {sheetCount(job)} แผ่น
                      </small>
                    ))}
                  </li>
                ))}
              </ul>
              <QuoteTable quote={order.quote} nightMinimum={handle.props.nightMinimum} />
            </div>
          </div>
        </main>
      )
    }
  },
)

function headline(order: Order): [title: string, detail?: string] {
  let needsReceive = 'เลือกวิธีรับเอกสารด้านล่างได้เลย'
  switch (order.status) {
    case 'awaiting_payment':
      return [`จ่ายค่าปริ้น ${formatBaht(order.quote.total)} บาท`, 'ร้านเริ่มงานหลังได้รับสลิป']
    case 'slip_review':
      return ['ส่งงานแล้ว รอร้านตรวจสลิป', order.receive ? undefined : needsReceive]
    case 'slip_rejected': {
      let reason = order.events.findLast((event) => event.type === 'slip_rejected')?.note
      return ['สลิปไม่ผ่าน', `${reason} กรุณาแนบสลิปใหม่`]
    }
    case 'printing':
      return ['ร้านกำลังปริ้นงานของคุณ', order.receive ? undefined : needsReceive]
    case 'ready':
      if (!order.receive) return ['ปริ้นเสร็จแล้ว', needsReceive]
      return order.receive.method === 'pickup'
        ? ['ปริ้นเสร็จแล้ว มารับได้เลย', `${SHOP.address} เปิด 24 ชม.`]
        : ['ปริ้นเสร็จแล้ว', `ร้านกำลังเรียก ${RECEIVE_LABELS[order.receive.method]}`]
    case 'delivering':
      return ['งานกำลังไปหาคุณ', order.receive ? `ส่งโดย ${RECEIVE_LABELS[order.receive.method]}` : undefined]
    case 'done':
      return ['เสร็จเรียบร้อย', 'ขอบคุณที่ใช้บริการ']
  }
}
