import { clientEntry, on, ref, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import {
  describeJob,
  describeReceive,
  nextStatus,
  RECEIVE_LABELS,
  type Order,
  type OrderEvent,
  type OrderStatus,
} from '../../../shared/order.ts'
import { formatBaht, RATE_LABELS, sheetCount } from '../../../shared/pricing.ts'
import { ApiError, callApi } from '../../public/api.ts'
import { CopyButton } from '../../public/copy-button.tsx'

const POLL_MS = 3000
const TOAST_MS = 8000

const STATUS_LABELS: Record<Exclude<OrderStatus, 'awaiting_payment'>, string> = {
  slip_review: 'รอตรวจสลิป',
  slip_rejected: 'รอสลิปใหม่',
  printing: 'กำลังปริ้น',
  ready: 'ปริ้นเสร็จ',
  delivering: 'กำลังจัดส่ง',
  done: 'เสร็จสิ้น',
}

const FILTERS: { id: string; label: string; statuses: OrderStatus[] }[] = [
  { id: 'slip', label: 'ตรวจสลิป', statuses: ['slip_review', 'slip_rejected'] },
  { id: 'printing', label: 'ปริ้น', statuses: ['printing'] },
  { id: 'handover', label: 'รับ/ส่ง', statuses: ['ready', 'delivering'] },
  { id: 'done', label: 'เสร็จ', statuses: ['done'] },
  {
    id: 'all',
    label: 'ทั้งหมด',
    statuses: ['slip_review', 'slip_rejected', 'printing', 'ready', 'delivering', 'done'],
  },
]

const REJECT_REASONS = ['ยอดเงินไม่ตรง', 'ภาพสลิปไม่ชัด', 'บัญชีปลายทางไม่ถูกต้อง', 'สลิปซ้ำ']

interface Toast {
  key: number
  text: string
  orderId?: string
  error?: boolean
}

export const OrderDesk = clientEntry(
  import.meta.url,
  function OrderDesk(handle: Handle<{ initialOrders: Order[]; initialOrderId: string | null }>) {
    let orders = handle.props.initialOrders
    let selectedId = handle.props.initialOrderId
    let filterId = 'all'
    let search = ''
    let busy = false
    let offline = false
    let toasts: Toast[] = []
    let toastKey = 0
    let audio: AudioContext | null = null
    let rejectDialog: HTMLDialogElement
    // เพิ่มทุกครั้งที่แอดมินสั่งงาน เพื่อทิ้งผล poll ที่เริ่มก่อนหน้านั้น
    let revision = 0
    let timer: ReturnType<typeof setInterval> | null = null

    function handleUnauthorized() {
      if (timer) {
        clearInterval(timer)
        timer = null
      }
      window.location.assign(routes.admin.login.href())
    }

    handle.queueTask(() => {
      let polling = false
      timer = setInterval(async () => {
        if (document.hidden || polling || busy) return
        polling = true
        await refresh()
        polling = false
      }, POLL_MS)
      handle.signal.addEventListener('abort', () => {
        if (timer) {
          clearInterval(timer)
          timer = null
        }
      })
    })

    async function refresh() {
      let startedAt = revision
      try {
        let latest = await callApi<Order[]>(routes.adminApi.orders.href(), {
          signal: handle.signal,
        })
        offline = false
        if (startedAt === revision) {
          announceNewSlips(latest)
          orders = latest
        }
      } catch (error) {
        if (handle.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          handleUnauthorized()
          return
        }
        if (startedAt === revision) offline = true
      }
      if (!handle.signal.aborted) handle.update()
    }

    function announceNewSlips(latest: Order[]) {
      for (let order of latest) {
        let previous = orders.find((candidate) => candidate.id === order.id)
        if (order.status !== 'slip_review' || previous?.status === 'slip_review') continue
        let what = previous ? 'แนบสลิปใหม่' : 'สั่งพิมพ์งานใหม่'
        notify({
          text: `${order.customer.name} ${what} ${formatBaht(order.quote.total)} บาท`,
          orderId: order.id,
        })
        chime()
      }
    }

    function notify(toast: Omit<Toast, 'key'>) {
      let key = ++toastKey
      toasts = [...toasts, { ...toast, key }]
      setTimeout(() => dismiss(key), TOAST_MS)
    }

    function dismiss(key: number) {
      toasts = toasts.filter((toast) => toast.key !== key)
      if (!handle.signal.aborted) handle.update()
    }

    function chime() {
      if (!audio) return
      for (let [index, frequency] of [880, 1175].entries()) {
        let start = audio.currentTime + index * 0.16
        let tone = audio.createOscillator()
        let volume = audio.createGain()
        tone.frequency.value = frequency
        volume.gain.setValueAtTime(0.25, start)
        volume.gain.exponentialRampToValueAtTime(0.001, start + 0.35)
        tone.connect(volume).connect(audio.destination)
        tone.start(start)
        tone.stop(start + 0.35)
      }
    }

    function select(id: string | null) {
      selectedId = id
      let url = new URL(window.location.href)
      if (id) url.searchParams.set('order', id)
      else url.searchParams.delete('order')
      window.history.replaceState(window.history.state, '', url)
      handle.update()
    }

    async function run(work: () => Promise<unknown>) {
      if (busy) return
      busy = true
      revision++
      handle.update()
      try {
        await work()
      } catch (error) {
        if (handle.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          busy = false
          handleUnauthorized()
          return
        }
        notify({ text: (error as Error).message, error: true })
      }
      revision++
      busy = false
      if (!handle.signal.aborted) await refresh()
    }

    async function change(href: string, body: unknown) {
      let updated = await callApi<Order>(href, { method: 'POST', body, signal: handle.signal })
      orders = orders.map((order) => (order.id === updated.id ? updated : order))
    }

    function renderActions(order: Order) {
      let orderId = order.id
      if (order.status === 'slip_review') {
        return (
          <>
            <p>
              ยอดที่ต้องได้รับ <strong>{formatBaht(order.quote.total)} บาท</strong>
            </p>
            <button
              type="button"
              class="button"
              disabled={busy}
              mix={on('click', () => rejectDialog.showModal())}
            >
              สลิปไม่ผ่าน
            </button>
            <button
              type="button"
              class="button primary"
              disabled={busy}
              mix={on('click', () =>
                run(() => change(routes.adminApi.reviewSlip.href({ orderId }), { approved: true })),
              )}
            >
              สลิปถูกต้อง เริ่มปริ้น
            </button>
          </>
        )
      }
      if (order.status === 'slip_rejected') {
        return <p>รอลูกค้าแนบสลิปใหม่</p>
      }
      if (order.status === 'ready' && !order.receive) {
        return <p>ลูกค้ายังไม่เลือกวิธีรับ โทรถามหรือส่งลิงก์ติดตามให้ลูกค้าเลือก</p>
      }
      if (!nextStatus(order)) return <p>ออเดอร์นี้เสร็จสิ้นแล้ว</p>

      let rider = receiveLabel(order)
      let [hint, label] =
        order.status === 'printing'
          ? ['ปริ้นงานตามใบงาน แล้วกดเมื่อเสร็จ', 'ปริ้นเสร็จแล้ว']
          : order.status === 'delivering'
            ? [`${rider} กำลังไปส่ง`, 'ส่งถึงลูกค้าแล้ว']
            : order.receive?.method === 'pickup'
              ? ['รอลูกค้ามารับที่ร้าน', 'ลูกค้ารับแล้ว']
              : order.receive?.booking === 'customer'
                ? [`รอ ${rider} ที่ลูกค้าเรียก มารับที่ร้าน`, 'ไรเดอร์รับงานแล้ว']
              : [`เรียกรถในแอป ${rider} แล้วกดยืนยัน`, `เรียก ${rider} แล้ว`]
      return (
        <>
          <p>{hint}</p>
          <button
            type="button"
            class="button primary"
            disabled={busy}
            mix={on('click', () =>
              run(() => change(routes.adminApi.advance.href({ orderId }), { from: order.status })),
            )}
          >
            {label}
          </button>
        </>
      )
    }

    return () => {
      let filter = FILTERS.find((candidate) => candidate.id === filterId)!
      let term = search.trim().toLowerCase()
      let visible = orders.filter(
        (order) =>
          filter.statuses.includes(order.status) &&
          [order.id, order.customer.name, order.customer.phone, order.customer.phone.replaceAll('-', '')].some(
            (value) => value.toLowerCase().includes(term),
          ),
      )
      let selected = orders.find((order) => order.id === selectedId)
      let waiting = orders.filter((order) => order.status === 'slip_review').length

      return (
        <>
          <div class="desk-bar">
            <button
              type="button"
              class="sound"
              aria-pressed={audio ? 'true' : 'false'}
              mix={on('click', async () => {
                if (audio) {
                  await audio.close()
                  audio = null
                } else {
                  audio = new AudioContext()
                  chime()
                }
                handle.update()
              })}
            >
              {audio ? 'เสียงแจ้งเตือน: เปิด' : 'เสียงแจ้งเตือน: ปิด'}
            </button>
          </div>

          {offline && (
            <p class="offline" role="alert">
              เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ข้อมูลอาจไม่เป็นปัจจุบัน กำลังลองใหม่
            </p>
          )}

          <main class={selected ? 'desk has-selection' : 'desk'}>
            <section class="inbox" aria-label="รายการออเดอร์">
              <div class="inbox-head">
                <h1>
                  ออเดอร์ {waiting > 0 && <span class="waiting">รอตรวจ {waiting}</span>}
                </h1>
                <input
                  type="search"
                  aria-label="ค้นหาออเดอร์"
                  placeholder="ค้นหาชื่อ เบอร์โทร หรือเลขออเดอร์"
                  mix={on('input', (event) => {
                    search = event.currentTarget.value
                    handle.update()
                  })}
                />
                <div class="filters" role="group" aria-label="กรองตามสถานะ">
                  {FILTERS.map(({ id, label, statuses }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={id === filterId ? 'true' : 'false'}
                      mix={on('click', () => {
                        filterId = id
                        handle.update()
                      })}
                    >
                      {label}{' '}
                      <small>{orders.filter((order) => statuses.includes(order.status)).length}</small>
                    </button>
                  ))}
                </div>
              </div>
              {visible.length === 0 ? (
                <p class="empty">ไม่มีออเดอร์ที่ตรงกับตัวกรองนี้</p>
              ) : (
                <ul>
                  {visible.map((order) => (
                    <li key={order.id}>
                      <button
                        type="button"
                        class="order-row"
                        aria-current={order.id === selectedId ? 'true' : undefined}
                        mix={on('click', () => select(order.id))}
                      >
                        <span class="row-top">
                          <strong>{order.customer.name}</strong>
                          <time dateTime={order.createdAt}>{formatTime(order.createdAt)}</time>
                        </span>
                        <span class="row-detail">
                          {order.id} · {totalSheets(order)} แผ่น ·{' '}
                          {order.receive ? describeReceive(order.receive) : <b>ยังไม่เลือกวิธีรับ</b>}
                        </span>
                        <span class="row-bottom">
                          <span class="status" data-status={order.status}>
                            {statusLabel(order)}
                          </span>
                          <span>{formatBaht(order.quote.total)} บาท</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {selected ? (
              <>
                <section class="thread" aria-label={`ออเดอร์ ${selected.id}`} key={selected.id}>
                  <header>
                    <button
                      type="button"
                      class="back"
                      mix={on('click', () => select(null))}
                    >
                      ← รายการ
                    </button>
                    <div>
                      <h2>{selected.customer.name}</h2>
                      <span>{selected.id}</span>
                    </div>
                    <span class="status" data-status={selected.status}>
                      {statusLabel(selected)}
                    </span>
                  </header>
                  <ol class="messages">
                    {selected.events.map((event, index) => (
                      <Message
                        key={index}
                        order={selected}
                        event={event}
                        index={index}
                        onSlipError={() => {
                          void refresh()
                        }}
                      />
                    ))}
                  </ol>
                  <div class="actions">{renderActions(selected)}</div>
                </section>
                <JobTicket key={`ticket-${selected.id}`} order={selected} />
              </>
            ) : (
              <p class="nothing-selected">เลือกออเดอร์จากรายการเพื่อดูไฟล์และตรวจสลิป</p>
            )}
          </main>

          <dialog
            class="reject"
            aria-labelledby="reject-title"
            mix={ref((node) => {
              rejectDialog = node as HTMLDialogElement
            })}
          >
            <form
              method="dialog"
              mix={on('submit', (event) => {
                event.preventDefault()
                let form = event.currentTarget
                let data = new FormData(form)
                let detail = String(data.get('detail')).trim()
                let reason = `${data.get('reason')}${detail && ` (${detail})`}`
                rejectDialog.close()
                form.reset()
                if (!selectedId) return
                let href = routes.adminApi.reviewSlip.href({ orderId: selectedId })
                run(() => change(href, { approved: false, reason }))
              })}
            >
              <h2 id="reject-title">สลิปไม่ผ่านเพราะอะไร</h2>
              <p>ลูกค้าจะเห็นเหตุผลนี้ และแนบสลิปใหม่ได้</p>
              {REJECT_REASONS.map((reason, index) => (
                <label key={reason} class="radio">
                  <input type="radio" name="reason" value={reason} defaultChecked={index === 0} />
                  {reason}
                </label>
              ))}
              <label>
                รายละเอียดเพิ่มเติม (ไม่บังคับ)
                <input type="text" name="detail" maxLength={200} autoComplete="off" />
              </label>
              <div class="dialog-buttons">
                <button type="button" class="button" mix={on('click', () => rejectDialog.close())}>
                  กลับ
                </button>
                <button type="submit" class="button danger">
                  แจ้งสลิปไม่ผ่าน
                </button>
              </div>
            </form>
          </dialog>

          <div class="toasts" role="status">
            {toasts.map((toast) => (
              <div key={toast.key} class={toast.error ? 'toast error' : 'toast'}>
                <span>{toast.text}</span>
                <button
                  type="button"
                  mix={on('click', () => {
                    if (toast.orderId) select(toast.orderId)
                    dismiss(toast.key)
                  })}
                >
                  {toast.orderId ? 'เปิดดู' : 'ปิด'}
                </button>
              </div>
            ))}
          </div>
        </>
      )
    }
  },
)

// ข้อความที่เพิ่มเข้ามาเลื่อนไทม์ไลน์ไปล่างสุดเสมอ
const scrollToLatest = ref((node) => {
  let list = node.parentElement!
  list.scrollTop = list.scrollHeight
})

function Message(
  handle: Handle<{ order: Order; event: OrderEvent; index: number; onSlipError: () => void }>,
) {
  return () => {
    let { order, event, index, onSlipError } = handle.props
    let time = <time dateTime={event.at}>{formatTime(event.at)}</time>

    if (event.type === 'ordered') {
      return (
        <li class="message customer" mix={scrollToLatest}>
          <div class="bubble">
            <p>สั่งพิมพ์ {order.files.length} ไฟล์</p>
            {order.files.map((file) => {
              let href = routes.adminApi.file.href({ orderId: order.id, fileId: file.id })
              return (
                <div class="file" key={file.id}>
                  <strong>{file.name}</strong>
                  <span>{file.pages} หน้า</span>
                  <span class="file-links">
                    <a href={href} target="_blank" rel="noreferrer">
                      เปิดดู
                    </a>
                    <a href={`${href}?download`} download={file.name}>
                      ดาวน์โหลด
                    </a>
                  </span>
                </div>
              )
            })}
          </div>
          {time}
        </li>
      )
    }

    if (event.type === 'receive_chosen') {
      return (
        <li class="message customer" mix={scrollToLatest}>
          <div class="bubble">
            <p>เลือกวิธีรับ: {event.note}</p>
          </div>
          {time}
        </li>
      )
    }

    if (event.type === 'slip_uploaded') {
      // หลังบ้านเก็บเฉพาะสลิปล่าสุด จึงแสดงภาพเฉพาะครั้งล่าสุด
      let isLatest = order.events.findLastIndex((other) => other.type === 'slip_uploaded') === index
      let href = `${routes.adminApi.slip.href({ orderId: order.id })}?at=${encodeURIComponent(event.at)}`
      return (
        <li class="message customer" mix={scrollToLatest}>
          <div class="bubble">
            <p>{isLatest ? 'แนบสลิปโอนเงิน' : 'แนบสลิปโอนเงิน (ถูกแทนที่แล้ว)'}</p>
            {isLatest && (
              <a href={href} target="_blank" rel="noreferrer">
                <img
                  class="slip"
                  src={href}
                  alt="สลิปโอนเงิน กดเพื่อดูภาพเต็ม"
                  width={210}
                  height={266}
                  mix={on('error', () => {
                    onSlipError()
                  })}
                />
              </a>
            )}
          </div>
          {time}
        </li>
      )
    }

    let text = {
      slip_approved: 'สลิปถูกต้อง เริ่มปริ้นงาน',
      slip_rejected: `สลิปไม่ผ่าน: ${event.note}`,
      printed: 'ปริ้นเสร็จแล้ว',
      rider_called: `เรียก ${receiveLabel(order)} แล้ว`,
      completed:
        order.receive?.method === 'pickup'
          ? 'ลูกค้ารับงานแล้ว'
          : order.receive?.booking === 'customer'
            ? 'ไรเดอร์รับงานแล้ว'
            : 'ส่งถึงลูกค้าแล้ว',
    }[event.type]
    return (
      <li class="message shop" mix={scrollToLatest}>
        <div class="bubble">
          <p>{text}</p>
        </div>
        {time}
      </li>
    )
  }
}

function JobTicket(handle: Handle<{ order: Order }>) {
  return () => {
    let { order } = handle.props
    let { receive } = order
    return (
      <aside class="ticket" aria-label="ใบงาน">
        <section>
          <h3>ใบงาน</h3>
          {order.files.map((file) => (
            <div class="ticket-file" key={file.id}>
              <strong>{file.name}</strong>
              <ul>
                {file.jobs.map((job) => (
                  <li key={job.pageRange}>
                    <span>
                      หน้า {job.pageRange} · {describeJob(job)}
                    </span>
                    <b>{sheetCount(job)} แผ่น</b>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <section>
          <h3>ราคา</h3>
          <table>
            <tbody>
              {order.quote.lines.map((line) => (
                <tr key={line.rate}>
                  <th scope="row">
                    {RATE_LABELS[line.rate]}
                    <small>
                      {line.sheets} x {formatBaht(line.unitPrice)}
                    </small>
                  </th>
                  <td>{formatBaht(line.amount)}</td>
                </tr>
              ))}
              {order.quote.minimumTopUp > 0 && (
                <tr>
                  <th scope="row">ปรับเป็นขั้นต่ำช่วง 21:00-7:00</th>
                  <td>{formatBaht(order.quote.minimumTopUp)}</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">ค่าปริ้นรวม</th>
                <td>{formatBaht(order.quote.total)} บาท</td>
              </tr>
            </tfoot>
          </table>
        </section>

        <section>
          <h3>{receive ? describeReceive(receive) : 'ยังไม่เลือกวิธีรับ'}</h3>
          <dl>
            <dt>ผู้สั่ง</dt>
            <dd>{order.customer.name}</dd>
            <dt>โทร</dt>
            <dd>
              {order.customer.phone} <CopyButton text={order.customer.phone} label="เบอร์โทร" />
            </dd>
            <dt>ลิงก์ลูกค้า</dt>
            <dd>
              <CopyButton
                text={() => new URL(routes.order.href({ token: order.token }), location.href).href}
                label="ลิงก์ติดตามออเดอร์"
              />
            </dd>
            {receive && receive.method !== 'pickup' && receive.booking === 'shop' && (
              <>
                <dt>ผู้รับ</dt>
                <dd>
                  {receive.name} <CopyButton text={receive.name} label="ชื่อผู้รับ" />
                </dd>
                <dt>โทรผู้รับ</dt>
                <dd>
                  {receive.phone} <CopyButton text={receive.phone} label="เบอร์โทรผู้รับ" />
                </dd>
                <dt>ที่อยู่</dt>
                <dd class="multiline">
                  {receive.address} <CopyButton text={receive.address} label="ที่อยู่" />
                </dd>
                {receive.riderNote && (
                  <>
                    <dt>ถึงไรเดอร์</dt>
                    <dd class="multiline">
                      <mark>{receive.riderNote}</mark>{' '}
                      <CopyButton text={receive.riderNote} label="หมายเหตุถึงไรเดอร์" />
                    </dd>
                  </>
                )}
              </>
            )}
          </dl>
          {receive && receive.method !== 'pickup' && (
            <p class="fee-note">
              {receive.booking === 'shop'
                ? `ค่าส่งแยกในแอป ${receiveLabel(order)}`
                : `ลูกค้าเรียก ${receiveLabel(order)} มารับที่ร้านเอง ไรเดอร์จะแจ้งเลข ${order.id}`}
            </p>
          )}
        </section>
      </aside>
    )
  }
}

function statusLabel({ status }: Order): string {
  // ออเดอร์ที่ยังไม่จ่ายไม่ถูกส่งมาหน้านี้
  return status === 'awaiting_payment' ? '' : STATUS_LABELS[status]
}

function receiveLabel(order: Order): string {
  return order.receive ? RECEIVE_LABELS[order.receive.method] : ''
}

function totalSheets(order: Order): number {
  return order.files.flatMap((file) => file.jobs).reduce((sum, job) => sum + sheetCount(job), 0)
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Bangkok',
  })
}
