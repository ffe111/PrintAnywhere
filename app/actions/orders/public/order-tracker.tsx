import { clientEntry, on, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import {
  canChooseReceive,
  canSubmitSlip,
  describeJob,
  isOrderExpired,
  isPaid,
  isPricePending,
  needsDeliveryFee,
  needsReceive,
  paysShopForDelivery,
  MAX_SLIP_MB,
  RECEIVE_LABELS,
  type Order,
  type OrderStatus,
  type Receive,
  type RiderApp,
} from '../../../shared/order.ts'
import { describeAmount, formatBaht } from '../../../shared/pricing.ts'
import { SHOP } from '../../../shared/shop.ts'
import { callApi, uploadForm } from '../../public/api.ts'
import { AskDiscount } from '../../public/ask-discount.tsx'
import { KrudProgress } from '../../public/krud.tsx'
import { NightMate, type Mood } from '../../public/night-mate.tsx'
import { QuoteTable, ReceiptHead } from '../../public/receipt.tsx'
import { RiderLogo } from '../../public/rider-logo.tsx'
import { bangkokMinutes, skyAt } from '../../public/sky.ts'
import { playStamp } from '../../public/sound.ts'
import { Backdrop, Rider, ShopFront } from '../../public/street-art.tsx'
import { alertCustomer, isNewsForCustomer } from './alerts.ts'
import { KeepLink } from './keep-link.tsx'
import { LineChat } from './line-chat.tsx'
import { OrderAlert } from './order-alert.tsx'
import { ReceiptCard } from './receipt-card.tsx'
import { SampleQr } from './sample-qr.tsx'
import { ShopLocation } from './shop-location.tsx'

const POLL_MS = 5000
const STAMP_MS = 1800
const STEPS = ['วิธีรับ', 'จ่ายเงิน', 'ตรวจสลิป', 'ปริ้น', 'รับงาน']
const STEP_OF: Record<OrderStatus, number> = {
  awaiting_payment: 1,
  slip_rejected: 1,
  slip_review: 2,
  printing: 3,
  ready: 4,
  delivering: 4,
  done: 5,
}
const METHODS: { id: Receive['method']; detail: string }[] = [
  { id: 'pickup', detail: 'มารับเองที่ร้าน เปิด 24 ชม.' },
  { id: 'lineman', detail: 'ไรเดอร์ไปส่ง ค่าส่งแยก' },
  { id: 'grab', detail: 'ไรเดอร์ไปส่ง ค่าส่งแยก' },
]

export const OrderTracker = clientEntry(
  import.meta.url,
  function OrderTracker(
    handle: Handle<{
      initialOrder: Order
      nightMinimum: number
      now: string
      payment: { name: string } | null
      /** เว็บตัวอย่างไม่มีเซิร์ฟเวอร์สร้าง PDF */
      receipts: boolean
    }>,
  ) {
    let order = handle.props.initialOrder
    let params = { token: order.token }
    let busy = false
    let slipPreview: string | null = null
    let slipProgress = 0
    let slipError = ''
    let method: Receive['method'] | null = order.receive?.method ?? null
    let booking: 'customer' | 'shop' | null = bookingOf(order.receive)
    /** ค่าส่งจ่ายใคร เมื่อร้านเป็นคนเรียกไรเดอร์ */
    let payVia: 'rider' | 'shop' = paysShopForDelivery(order.receive) ? 'shop' : 'rider'
    let changingReceive = false
    let receiveError = ''
    let discountError = ''
    let stamped = false
    let sky = skyAt(bangkokMinutes(new Date(handle.props.now)))

    handle.queueTask(() => {
      let timer = setInterval(refresh, POLL_MS)
      handle.signal.addEventListener('abort', () => clearInterval(timer))
      // มือถือหยุดหน้าเว็บตอนสลับแอป กลับมาแล้วดูสถานะทันที
      document.addEventListener(
        'visibilitychange',
        () => {
          if (!document.hidden) void refresh()
        },
        { signal: handle.signal },
      )
    })

    async function refresh() {
      if (busy || order.status === 'done' || isOrderExpired(order)) return
      try {
        let latest = await callApi<Order>(routes.orderApi.show.href(params), {
          signal: handle.signal,
        })
        // ลูกค้าเพิ่งส่งข้อมูลระหว่างรอ ผลนี้จึงเก่าไปแล้ว
        if (busy || latest.events.length < order.events.length) return
        let before = order
        order = latest
        handle.update()
        if (isNewsForCustomer(before, latest)) {
          await alertCustomer(latest.id, ...headline(latest))
        }
      } catch {
        // ลองใหม่รอบถัดไป
      }
    }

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

    /** ไม่รอค่าส่งจากร้านแล้ว */
    function payRiderInstead() {
      payVia = 'rider'
      return saveReceive({ ...order.receive, payVia })
    }

    async function saveReceive(body: unknown) {
      if (busy) return
      busy = true
      receiveError = ''
      handle.update()
      try {
        order = await callApi<Order>(routes.orderApi.receive.href(params), {
          method: 'PUT',
          body,
        })
        changingReceive = false
        // ขั้นถัดไปอยู่บนสุดของหน้า
        if (canSubmitSlip(order.status)) window.scrollTo({ top: 0 })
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

    /** คุยส่วนลด ค่าส่ง หรือทั้งสองเรื่องในไลน์ก่อนจ่าย */
    function renderPriceTalk() {
      let askedDiscount = order.discount === 'requested'
      let needsFee = needsDeliveryFee(order)
      return (
        <section class="card payment" aria-labelledby="discount-title">
          <h2 id="discount-title">{askedDiscount ? 'คุยราคาแล้วค่อยจ่าย' : 'คุยค่าส่งแล้วค่อยจ่าย'}</h2>
          <div class="payment-body">
            <div class="payment-qr">
              <div class="deal-art" aria-hidden="true">
                <NightMate mood="awake" />
                <span class="percent">{askedDiscount ? '%' : 'ส่ง'}</span>
              </div>
              <strong>{formatBaht(order.quote.total)} บาท</strong>
              <span>{askedDiscount ? 'ราคาปกติ' : 'ค่างาน'} ยังไม่รวมค่าส่ง</span>
            </div>
            <LineChat order={order} />
          </div>
          {askedDiscount && (
            <button
              type="button"
              class="skip-waiting"
              disabled={busy}
              mix={on('click', () => void setAskDiscount(false))}
            >
              {needsFee
                ? 'ไม่ขอส่วนลดแล้ว รอค่าส่งอย่างเดียว'
                : `ไม่รอแล้ว จ่าย ${formatBaht(order.quote.total)} บาทเลย`}
            </button>
          )}
          {needsFee && (
            <button
              type="button"
              class="skip-waiting"
              disabled={busy}
              mix={on('click', () => void payRiderInstead())}
            >
              ไม่รอค่าส่ง เปลี่ยนเป็นจ่ายไรเดอร์ปลายทาง
            </button>
          )}
          {receiveError && (
            <p class="form-error" role="alert">
              {receiveError}
            </p>
          )}
        </section>
      )
    }

    function renderPayment() {
      let { payment } = handle.props
      let qr = `${routes.orderApi.paymentQr.href(params)}?total=${order.quote.total}`
      return (
        <section class="card payment" aria-labelledby="payment-title">
          <h2 id="payment-title">
            {order.status === 'slip_rejected' ? 'แนบสลิปใหม่' : 'สแกน QR แล้วแนบสลิป'}
          </h2>
          <div class="payment-body">
            <div class="payment-qr">
              {payment ? (
                <img class="qr" src={qr} alt="QR พร้อมเพย์ของร้าน" width={260} height={260} />
              ) : (
                <SampleQr />
              )}
              <strong>{formatBaht(order.quote.total)} บาท</strong>
              <span>
                {order.quote.delivery
                  ? `รวมค่าส่ง ${formatBaht(order.quote.delivery)} บาทแล้ว`
                  : 'ค่างาน ยังไม่รวมค่าส่ง'}
              </span>
              {payment && (
                <>
                  {payment.name && (
                    <p>
                      ชื่อบัญชี <b>{payment.name}</b>
                    </p>
                  )}
                  <a class="button" href={qr} download={`qr-${order.id}.png`}>
                    บันทึกรูป QR
                  </a>
                  <small>จ่ายด้วยมือถือเครื่องนี้: บันทึกรูป แล้วเลือกรูปจากในแอปธนาคาร</small>
                </>
              )}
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
      let unpaid = order.status === 'awaiting_payment'
      let deliveryPaid = !unpaid && !!order.quote.delivery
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
                  ร้านจะเรียก {RECEIVE_LABELS[receive.method]} ให้เมื่องานเสร็จ{' '}
                  {!paysShopForDelivery(receive)
                    ? 'ค่าส่งจ่ายไรเดอร์ตอนรับของ'
                    : order.quote.delivery
                      ? `ค่าส่ง ${formatBaht(order.quote.delivery)} บาทรวมในยอดที่จ่ายร้านแล้ว`
                      : 'รอร้านแจ้งค่าส่ง'}
                </p>
              </>
            )}
            {canChooseReceive(order.status) && !deliveryPaid && (
              <button
                type="button"
                class="button"
                mix={on('click', () => {
                  method = receive.method
                  booking = bookingOf(receive)
                  payVia = paysShopForDelivery(receive) ? 'shop' : 'rider'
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
              void saveReceive(Object.fromEntries(new FormData(event.currentTarget)))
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
            {rider && booking === 'shop' && unpaid && (
              <fieldset class="booking">
                <legend>จ่ายค่าส่งอย่างไร</legend>
                {(['rider', 'shop'] as const).map((id) => (
                  <label key={id} class="method">
                    <input
                      type="radio"
                      name="payVia"
                      value={id}
                      required
                      checked={payVia === id}
                      mix={on('change', () => {
                        payVia = id
                        handle.update()
                      })}
                    />
                    <span>
                      <b>{id === 'rider' ? 'จ่ายไรเดอร์ปลายทาง' : 'จ่ายรวมกับร้าน'}</b>
                      {id === 'rider'
                        ? 'จ่ายค่างานตอนนี้ ค่าส่งจ่ายตอนรับของ'
                        : 'ทักไลน์ให้ร้านเช็กค่าส่งก่อน แล้วจ่ายทีเดียว'}
                    </span>
                  </label>
                ))}
              </fieldset>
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
                {!needsReceive(order)
                  ? 'ยืนยันวิธีรับ'
                  : order.discount === 'requested'
                    ? 'ต่อไป คุยราคา'
                    : rider && booking === 'shop' && payVia === 'shop'
                      ? 'ต่อไป คุยค่าส่ง'
                    : 'ต่อไป จ่ายเงิน'}
              </button>
            </div>
          </form>
        </section>
      )
    }

    return () => {
      let [title, detail] = headline(order)
      let [mood, says] = nightMate(order)
      let current = needsReceive(order) ? 0 : STEP_OF[order.status]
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
                  {!needsReceive(order) &&
                    (isPricePending(order)
                      ? renderPriceTalk()
                      : canSubmitSlip(order.status) && renderPayment())}
                  {isWaiting(order) && <OrderAlert />}
                  {handle.props.receipts && isPaid(order) && (
                    <ReceiptCard
                      order={order}
                      onIssued={(updated) => {
                        order = updated
                        handle.update()
                      }}
                    />
                  )}
                  {renderReceive()}
                  <KeepLink orderId={order.id} />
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
                          หน้า {job.pageRange} · {describeJob(job)} · {describeAmount([job])}
                        </small>
                      ))}
                      {file.staple && <small>เย็บมุมทีละชุด</small>}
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
      if (!order.receive) return ['awake', 'จะมารับเอง หรือให้ไปส่งดี']
      if (order.discount === 'requested') return ['awake', 'ทักมาคุยราคากันได้เลย']
      if (needsDeliveryFee(order)) return ['awake', 'ทักมาเลย เดี๋ยวเช็กค่าส่งให้']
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

/** ลูกค้าไม่มีอะไรต้องทำ รอร้านอย่างเดียว */
function isWaiting(order: Order): boolean {
  return (
    ['slip_review', 'printing'].includes(order.status) ||
    (isPricePending(order) && !needsReceive(order)) ||
    (order.status === 'ready' && bookingOf(order.receive) === 'shop')
  )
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
      if (!order.receive) {
        return [
          'เลือกวิธีรับเอกสาร',
          order.discount === 'requested' ? 'เลือกแล้วไปคุยราคากับร้านต่อ' : 'เลือกแล้วไปจ่ายเงินต่อ',
        ]
      }
      let total = formatBaht(order.quote.total)
      if (order.discount === 'requested') {
        return ['รอร้านตอบเรื่องราคา', `ราคาปกติ ${total} บาท ยังไม่ต้องจ่าย`]
      }
      if (needsDeliveryFee(order)) {
        return ['รอร้านแจ้งค่าส่ง', 'ทักไลน์ร้านด้านล่าง ยังไม่ต้องจ่าย']
      }
      let { delivery } = order.quote
      let starts = `${delivery ? `รวมค่าส่ง ${formatBaht(delivery)} บาทแล้ว ` : ''}ร้านเริ่มงานหลังได้รับสลิป`
      if (order.discount === 'agreed') return [`ร้านลดให้แล้ว เหลือ ${total} บาท`, starts]
      return [
        delivery ? `จ่าย ${total} บาท` : `จ่ายค่างาน ${total} บาท`,
        order.discount === 'declined'
          ? 'งานนี้ร้านลดราคาให้ไม่ได้ ถ้าโอเคกับราคาปกติ จ่ายได้เลย'
          : starts,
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
