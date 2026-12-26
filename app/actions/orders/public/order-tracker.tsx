import { clientEntry, on, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import {
  canChooseReceive,
  canSubmitSlip,
  describeJob,
  isOrderExpired,
  isPricePending,
  MAX_SLIP_MB,
  RECEIVE_LABELS,
  type Order,
  type OrderStatus,
  type Receive,
  type RiderApp,
} from '../../../shared/order.ts'
import { formatBaht, sheetCount } from '../../../shared/pricing.ts'
import { SHOP } from '../../../shared/shop.ts'
import { callApi, uploadForm } from '../../public/api.ts'
import { AskDiscount } from '../../public/ask-discount.tsx'
import { CopyButton } from '../../public/copy-button.tsx'
import { KrudProgress } from '../../public/krud.tsx'
import { NightMate, type Mood } from '../../public/night-mate.tsx'
import { QuoteTable, ReceiptHead } from '../../public/receipt.tsx'
import { RiderLogo } from '../../public/rider-logo.tsx'
import { bangkokMinutes, skyAt } from '../../public/sky.ts'
import { playStamp } from '../../public/sound.ts'
import { Backdrop, Rider, ShopFront } from '../../public/street-art.tsx'
import { LineChat } from './line-chat.tsx'
import { SampleQr } from './sample-qr.tsx'
import { ShopLocation } from './shop-location.tsx'

const POLL_MS = 5000
const STAMP_MS = 1800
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
  { id: 'pickup', detail: 'มารับเองที่ร้าน เปิด 24 ชม.' },
  { id: 'lineman', detail: 'ไรเดอร์ไปส่ง ค่าส่งแยก' },
  { id: 'grab', detail: 'ไรเดอร์ไปส่ง ค่าส่งแยก' },
]

export const OrderTracker = clientEntry(
  import.meta.url,
  function OrderTracker(handle: Handle<{ initialOrder: Order; nightMinimum: number; now: string }>) {
    let order = handle.props.initialOrder
    let params = { token: order.token }
    let busy = false
    let slipPreview: string | null = null
    let slipProgress = 0
    let slipError = ''
    let method: Receive['method'] | null = order.receive?.method ?? null
    let booking: 'customer' | 'shop' | null = bookingOf(order.receive)
    let changingReceive = false
    let receiveError = ''
    let discountError = ''
    let stamped = false
    let sky = skyAt(bangkokMinutes(new Date(handle.props.now)))

    handle.queueTask(() => {
      let timer = setInterval(async () => {
        if (busy || order.status === 'done' || isOrderExpired(order)) return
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
        stamped = true
        setTimeout(() => {
          stamped = false
          if (!handle.signal.aborted) handle.update()
        }, STAMP_MS)
        playStamp()
        window.scrollTo({ top: 0 })
      } catch (error) {
        slipError = (error as Error).message
        // ร้านอาจเพิ่งปรับราคา ให้ลูกค้าเห็นยอดล่าสุดทันที
        order = await callApi<Order>(routes.orderApi.show.href(params)).catch(() => order)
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

    /** ขอส่วนลด หรือเลิกรอแล้วจ่ายราคาปกติ */
    async function setAskDiscount(requested: boolean) {
      if (busy) return
      busy = true
      discountError = ''
      handle.update()
      try {
        order = await callApi<Order>(routes.orderApi.discount.href(params), {
          method: 'PUT',
          body: { requested },
        })
        window.scrollTo({ top: 0 })
      } catch (error) {
        discountError = (error as Error).message
      }
      busy = false
      handle.update()
    }

    function renderDiscount() {
      return (
        <section class="card payment" aria-labelledby="discount-title">
          <h2 id="discount-title">คุยราคาแล้วค่อยจ่าย</h2>
          <div class="payment-body">
            <div class="payment-qr">
              <div class="deal-art" aria-hidden="true">
                <NightMate mood="awake" />
                <span class="percent">%</span>
              </div>
              <strong>{formatBaht(order.quote.total)} บาท</strong>
              <span>ราคาปกติ ยังไม่รวมค่าส่ง</span>
            </div>
            <LineChat order={order} />
          </div>
          <button
            type="button"
            class="skip-waiting"
            disabled={busy}
            mix={on('click', () => void setAskDiscount(false))}
          >
            ไม่รอแล้ว จ่าย {formatBaht(order.quote.total)} บาทเลย
          </button>
        </section>
      )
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
              <input type="hidden" name="total" value={String(order.quote.total)} />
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
                {busy && slipPreview ? 'กำลังส่งสลิป' : 'ส่งสลิป'}
              </button>
              {busy && slipPreview && <KrudProgress percent={slipProgress} label="ส่งสลิป" />}
            </form>
          </div>
        </section>
      )
    }

    function renderSelfBooking(rider: RiderApp) {
      let app = RECEIVE_LABELS[rider]
      return (
        <div class="self-booking">
          <p>
            <b>
              {order.status === 'ready'
                ? `งานเสร็จแล้ว เปิดแอป ${app} เรียกได้เลย`
                : `รอหน้านี้ขึ้นว่า "ปริ้นเสร็จแล้ว" ก่อนค่อยเรียก ${app}`}
            </b>
          </p>
          <p>
            ใช้ตำแหน่งร้านด้านล่างเป็นจุดรับ และบอกไรเดอร์ว่ามารับออเดอร์ <b>{order.id}</b>
          </p>
        </div>
      )
    }

    function renderReceive() {
      let { receive } = order
      if (receive && !changingReceive) {
        return (
          <section class="card" aria-labelledby="receive-title">
            <h2 id="receive-title">วิธีรับ: {RECEIVE_LABELS[receive.method]}</h2>
            {receive.method === 'pickup' ? (
              <ShopLocation />
            ) : receive.booking === 'customer' ? (
              <>
                {renderSelfBooking(receive.method)}
                <ShopLocation />
              </>
            ) : (
              <>
                <p>
                  {receive.name} · {receive.phone}
                </p>
                <p class="address">{receive.address}</p>
                {receive.riderNote && <p class="address">บอกไรเดอร์: {receive.riderNote}</p>}
                <p class="muted">
                  ร้านจะเรียก {RECEIVE_LABELS[receive.method]} ให้เมื่อปริ้นเสร็จ ค่าส่งแยกต่างหาก
                </p>
              </>
            )}
            {canChooseReceive(order.status) && (
              <button
                type="button"
                class="button"
                mix={on('click', () => {
                  method = receive.method
                  booking = bookingOf(receive)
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

      let saved =
        receive && receive.method !== 'pickup' && receive.booking === 'shop' ? receive : null
      let rider = method === 'lineman' || method === 'grab' ? method : null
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
                    {id === 'pickup' ? <b>{RECEIVE_LABELS[id]}</b> : <RiderLogo app={id} />}
                    {detail}
                  </span>
                </label>
              ))}
            </fieldset>
            {method === 'pickup' && <ShopLocation />}

            {rider && (
              <fieldset class="booking">
                <legend>ใครเรียก {RECEIVE_LABELS[rider]}</legend>
                {(['customer', 'shop'] as const).map((id) => (
                  <label key={id} class="method">
                    <input
                      type="radio"
                      name="booking"
                      value={id}
                      required
                      checked={booking === id}
                      mix={on('change', () => {
                        booking = id
                        handle.update()
                      })}
                    />
                    <span>
                      <b>{id === 'customer' ? 'เรียกเอง' : 'ให้ร้านเรียกให้'}</b>
                      {id === 'customer'
                        ? 'กดเรียกในแอปของคุณ ให้มารับที่ร้าน'
                        : 'กรอกที่อยู่ แล้วร้านจัดการให้'}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}

            {rider && booking === 'customer' && (
              <>
                {renderSelfBooking(rider)}
                <ShopLocation />
              </>
            )}

            {rider && booking === 'shop' && (
              <div class="address-fields">
                <label>
                  ชื่อผู้รับ
                  <input
                    type="text"
                    name="name"
                    required
                    maxLength={100}
                    autoComplete="name"
                    defaultValue={saved?.name ?? order.customer.name}
                  />
                </label>
                <label>
                  เบอร์โทรผู้รับ
                  <input
                    type="tel"
                    name="phone"
                    required
                    autoComplete="tel"
                    defaultValue={saved?.phone ?? order.customer.phone}
                  />
                </label>
                <label class="wide">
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
                <label class="wide">
                  หมายเหตุถึงไรเดอร์ (ไม่บังคับ)
                  <textarea
                    name="riderNote"
                    rows={2}
                    maxLength={500}
                    placeholder="เช่น วางไว้ตรงตะกร้าหน้าตึก"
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
              <button type="submit" class="button primary" disabled={busy || !method || (rider !== null && !booking)}>
                ยืนยันวิธีรับ
              </button>
            </div>
          </form>
        </section>
      )
    }

    return () => {
      let [title, detail] = headline(order)
      let [mood, says] = nightMate(order)
      let current = STEP_OF[order.status]
      return (
        <main class="track">
          <section
            class={sky.bright ? 'track-status scene bright' : 'track-status scene'}
            style={sky.style}
            aria-labelledby="track-title"
          >
            <Backdrop sunUp={sky.sunUp} travel={sky.travel} />
            <div class="track-copy">
              <p>ออเดอร์ {order.id}</p>
              <div role="status" data-problem={order.status === 'slip_rejected' ? 'true' : undefined}>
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
            </div>
            <div class="track-shop">
              <p class="mate-says">{says}</p>
              <ShopFront mood={mood} />
              {stamped && (
                <span class="sfx stamp" aria-hidden="true">
                  ปึ้ง!
                </span>
              )}
            </div>
            {order.status === 'delivering' && order.receive && order.receive.method !== 'pickup' && (
              <Rider app={order.receive.method} />
            )}
          </section>

          <div class="track-body">
            <div class="track-main">
              {isOrderExpired(order) ? (
                <section class="card" aria-labelledby="expired-title">
                  <h2 id="expired-title">ไฟล์ของออเดอร์นี้หมดอายุแล้ว</h2>
                  <p>ออเดอร์ที่ยังไม่ได้แนบสลิปจะเก็บไฟล์ไว้ชั่วคราวแล้วลบออกอัตโนมัติ กรุณาสั่งพิมพ์ใหม่อีกครั้ง</p>
                  <a class="button primary" href={routes.home.href()}>
                    สั่งพิมพ์ใหม่
                  </a>
                </section>
              ) : (
                <>
                  {isPricePending(order)
                    ? renderDiscount()
                    : canSubmitSlip(order.status) && renderPayment()}
                  {renderReceive()}
                  <section class="card keep-link" aria-labelledby="link-title">
                    <h2 id="link-title">เก็บลิงก์นี้ไว้</h2>
                    <p>ใช้กลับมาดูสถานะ แนบสลิป หรือเลือกวิธีรับ อย่าส่งให้คนอื่น เพราะเห็นข้อมูลออเดอร์ได้</p>
                    <CopyButton text={() => window.location.href} label="ลิงก์ติดตามออเดอร์" />
                  </section>
                </>
              )}
            </div>

            <div class="receipt-side">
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
              {order.status === 'awaiting_payment' && !order.discount && !isOrderExpired(order) && (
                <AskDiscount disabled={busy} onAsk={() => void setAskDiscount(true)} />
              )}
              {discountError && (
                <p class="form-error" role="alert">
                  {discountError}
                </p>
              )}
            </div>
          </div>
        </main>
      )
    }
  },
)

/** สีหน้าและคำพูดของพี่กะดึกในแต่ละขั้น ข้อมูลสำคัญอยู่ในหัวข้อหลักแล้ว */
function nightMate(order: Order): [mood: Mood, says: string] {
  switch (order.status) {
    case 'awaiting_payment':
      if (isOrderExpired(order)) return ['asleep', 'ไฟล์หมดอายุแล้ว สั่งใหม่ได้เลย']
      if (order.discount === 'requested') return ['awake', 'ทักมาคุยราคากันได้เลย']
      if (order.discount === 'agreed') return ['happy', 'ลดให้แล้ว โอนมาได้เลย']
      return ['awake', 'โอนแล้วแนบสลิปมาได้เลย พี่รออยู่']
    case 'slip_review':
      return ['awake', 'ได้รับแล้ว ขอดูสลิปแป๊บนะ']
    case 'slip_rejected':
      return ['worried', 'สลิปมีปัญหานิดหน่อย ช่วยส่งใหม่ที']
    case 'printing':
      return ['printing', 'กำลังปริ้นให้อยู่นะ']
    case 'ready':
      return ['happy', order.receive ? 'เสร็จแล้ว งานออกมาสวยเลย' : 'เสร็จแล้ว จะมารับหรือให้ไปส่งดี']
    case 'delivering':
      return ['happy', 'งานออกจากร้านแล้วนะ']
    case 'done':
      return ['asleep', 'ขอบคุณนะ พี่ขอพักแป๊บ']
  }
}

function bookingOf(receive: Receive | null) {
  return receive && receive.method !== 'pickup' ? receive.booking : null
}

function headline(order: Order): [title: string, detail?: string] {
  let needsReceive = 'เลือกวิธีรับเอกสารด้านล่างได้เลย'
  switch (order.status) {
    case 'awaiting_payment': {
      if (isOrderExpired(order)) {
        return ['ออเดอร์นี้หมดอายุแล้ว', 'ไฟล์ถูกเก็บชั่วคราว กรุณาสั่งพิมพ์ใหม่']
      }
      let total = formatBaht(order.quote.total)
      if (order.discount === 'requested') {
        return ['รอร้านตอบเรื่องราคา', `ราคาปกติ ${total} บาท ยังไม่ต้องจ่าย`]
      }
      if (order.discount === 'agreed') {
        return [`ร้านลดให้แล้ว เหลือ ${total} บาท`, 'ร้านเริ่มงานหลังได้รับสลิป']
      }
      return [
        `จ่ายค่าปริ้น ${total} บาท`,
        order.discount === 'declined'
          ? 'งานนี้ร้านลดราคาให้ไม่ได้ ถ้าโอเคกับราคาปกติ จ่ายได้เลย'
          : 'ร้านเริ่มงานหลังได้รับสลิป',
      ]
    }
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
      if (order.receive.method === 'pickup') {
        return ['ปริ้นเสร็จแล้ว มารับได้เลย', `${SHOP.address} เปิด 24 ชม.`]
      }
      return order.receive.booking === 'customer'
        ? [`ปริ้นเสร็จแล้ว เรียก ${RECEIVE_LABELS[order.receive.method]} ได้เลย`]
        : ['ปริ้นเสร็จแล้ว', `ร้านกำลังเรียก ${RECEIVE_LABELS[order.receive.method]}`]
    case 'delivering':
      return ['งานกำลังไปหาคุณ', order.receive ? `ส่งโดย ${RECEIVE_LABELS[order.receive.method]}` : undefined]
    case 'done':
      return ['เสร็จเรียบร้อย', 'ขอบคุณที่ใช้บริการ']
  }
}
