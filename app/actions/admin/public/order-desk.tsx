import { clientEntry, on, ref, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import {
  describeJob,
  describeReceive,
  jobKey,
  nextStatus,
  RECEIVE_LABELS,
  type Order,
} from '../../../shared/order.ts'
import { formatBaht, sheetCount } from '../../../shared/pricing.ts'
import { callApi } from '../../public/api.ts'
import { NightMate } from '../../public/night-mate.tsx'
import { RollingNumber } from '../../public/rolling-number.tsx'
import { playKnock, playStamp, playTick } from '../../public/sound.ts'
import { AdminHeader } from './admin-header.tsx'
import { acceptsShortcut, HoldButton } from './hold-button.tsx'
import { OrderHistory } from './order-history.tsx'
import {
  isLate,
  mostLate,
  nextToDo,
  ordersIn,
  STAGE_LABELS,
  stageOf,
  waitedMinutes,
  WORK_STAGES,
  type Stage,
} from './queue.ts'
import {
  CustomerPanel,
  HandoverPanel,
  PrintPanel,
  SlipPanel,
  type SlipVerdict,
} from './work-panels.tsx'

const POLL_MS = 3000
const TOAST_MS = 7000
const VERDICT_MS = 430
const DAY_MS = 24 * 60 * 60 * 1000

interface Toast {
  text: string
  error?: boolean
  undo?: { orderId: string; eventAt: string }
}

export const OrderDesk = clientEntry(
  import.meta.url,
  function OrderDesk(
    handle: Handle<{
      initialOrders: Order[]
      initialOrderId: string | null
      now: number
      dark: boolean
    }>,
  ) {
    let orders = handle.props.initialOrders
    // เริ่มจากเวลาของเซิร์ฟเวอร์ เพื่อให้ผลตรงกับ HTML ที่ส่งมา
    let now = handle.props.now
    let selectedId = handle.props.initialOrderId ?? nextToDo(orders, now)?.id ?? null
    /** บนมือถือแสดงทีละหน้า: คิวหรืองาน */
    let opened = handle.props.initialOrderId !== null
    let view: 'one' | 'board' = 'one'
    let search = ''
    let busy = false
    let offline = false
    let rejecting = false
    let verdict: SlipVerdict | null = null
    let toast: Toast | null = null
    let toastTimer = 0
    let knock: Order | null = null
    let knockTimer = 0
    let history: HTMLDialogElement
    // เพิ่มทุกครั้งที่แอดมินสั่งงาน เพื่อทิ้งผล poll ที่เริ่มก่อนหน้านั้น
    let revision = 0
    let savingTicks = 0

    handle.queueTask(() => {
      let polling = false
      let timer = setInterval(async () => {
        if (polling || busy || savingTicks > 0) return
        polling = true
        await refresh()
        polling = false
      }, POLL_MS)
      handle.signal.addEventListener('abort', () => clearInterval(timer))

      window.addEventListener(
        'keydown',
        (event) => {
          if (event.repeat || view === 'board' || !acceptsShortcut(event)) return
          if (event.key === '1') {
            document.querySelector<HTMLButtonElement>('.action:not(.hold)')?.click()
          }
          if (event.key === '2') {
            document.querySelector<HTMLButtonElement>('.reject-toggle')?.click()
          }
        },
        { signal: handle.signal },
      )
    })

    async function refresh() {
      let startedAt = revision
      try {
        let latest = await callApi<Order[]>(routes.adminApi.orders.href(), {
          signal: handle.signal,
        })
        offline = false
        if (startedAt === revision) {
          let arrived = latest.find(
            (order) =>
              order.status === 'slip_review' &&
              orders.find((known) => known.id === order.id)?.status !== 'slip_review',
          )
          orders = latest
          now = Date.now()
          if (arrived) announce(arrived)
          if (!selectedId) selectedId = nextToDo(orders, now)?.id ?? null
        }
      } catch {
        offline = true
      }
      if (!handle.signal.aborted) handle.update()
    }

    function announce(order: Order) {
      knock = order
      playKnock()
      clearTimeout(knockTimer)
      knockTimer = window.setTimeout(() => {
        knock = null
        handle.update()
      }, TOAST_MS)
    }

    function show(next: Toast) {
      toast = next
      clearTimeout(toastTimer)
      toastTimer = window.setTimeout(() => {
        toast = null
        handle.update()
      }, TOAST_MS)
    }

    function select(id: string | null) {
      selectedId = id
      rejecting = false
      let url = new URL(window.location.href)
      if (id) url.searchParams.set('order', id)
      else url.searchParams.delete('order')
      window.history.replaceState(window.history.state, '', url)
    }

    function open(id: string) {
      select(id)
      opened = true
      view = 'one'
      handle.update()
    }

    function replace(updated: Order) {
      orders = orders.map((order) => (order.id === updated.id ? updated : order))
      now = Date.now()
    }

    /** กันกดซ้ำ และแสดงข้อผิดพลาดที่เดียวกันทุกการกระทำ */
    async function run(work: () => Promise<void>) {
      if (busy) return
      busy = true
      revision++
      handle.update()
      try {
        await work()
      } catch (error) {
        show({ text: (error as Error).message, error: true })
      }
      revision++
      verdict = null
      busy = false
      await refresh()
    }

    /** ทำงานหนึ่งขั้นให้เสร็จ แล้วไปงานถัดไป */
    function finish(order: Order, href: string, body: unknown, message: string, result?: SlipVerdict) {
      return run(async () => {
        let stage = stageOf(order)
        if (result === 'approved') playStamp()
        verdict = result ?? null
        handle.update()
        let pause =
          result && !matchMedia('(prefers-reduced-motion: reduce)').matches ? VERDICT_MS : 0
        let [updated] = await Promise.all([
          callApi<Order>(href, { method: 'POST', body }),
          new Promise((resolve) => setTimeout(resolve, pause)),
        ])
        replace(updated)
        select(nextToDo(orders, now, stage)?.id ?? null)
        if (!selectedId) opened = false
        show({
          text: `${order.customer.name}: ${message}`,
          undo: { orderId: order.id, eventAt: updated.events.at(-1)!.at },
        })
      })
    }

    function undo({ orderId, eventAt }: { orderId: string; eventAt: string }) {
      return run(async () => {
        let href = routes.adminApi.undo.href({ orderId })
        replace(await callApi<Order>(href, { method: 'POST', body: { eventAt } }))
        toast = null
        select(orderId)
      })
    }

    function advance(order: Order, message: string) {
      let href = routes.adminApi.advance.href({ orderId: order.id })
      return finish(order, href, { from: order.status }, message)
    }

    function review(order: Order, reason?: string) {
      let href = routes.adminApi.reviewSlip.href({ orderId: order.id })
      return reason === undefined
        ? finish(order, href, { approved: true }, 'สลิปผ่าน ส่งไปปริ้น', 'approved')
        : finish(order, href, { approved: false, reason }, `สลิปไม่ผ่าน ${reason}`, 'rejected')
    }

    /** ขึ้นว่าติ๊กแล้วทันที และติ๊กรัวๆ ได้โดยไม่ต้องรอเซิร์ฟเวอร์ */
    async function togglePrinted(order: Order, job: string, printed: boolean) {
      if (printed) playTick()
      let others = order.printed.filter((other) => other !== job)
      replace({ ...order, printed: printed ? [...others, job] : others })
      savingTicks++
      revision++
      handle.update()
      try {
        await callApi<Order>(routes.adminApi.printed.href({ orderId: order.id }), {
          method: 'PUT',
          body: { job, printed },
        })
      } catch (error) {
        show({ text: (error as Error).message, error: true })
      }
      savingTicks--
      revision++
      if (savingTicks === 0) await refresh()
    }

    function renderMate() {
      let late = mostLate(orders, now)
      let next = nextToDo(orders, now)
      let target = late ?? next
      if (!target) {
        return (
          <div class="mate">
            <NightMate mood="asleep" />
            <p>
              <b>งานหมดแล้ว พักได้</b>
              มีงานเข้าเดี๋ยวเรียก
            </p>
          </div>
        )
      }
      let count = WORK_STAGES.flatMap((stage) => ordersIn(stage, orders, now)).filter(
        (order) => order.status !== 'delivering',
      ).length
      return (
        <button type="button" class="mate" mix={on('click', () => open(target.id))}>
          <NightMate mood={late ? 'worried' : 'awake'} />
          <span>
            <b>
              {late
                ? `${late.customer.name} รอ ${waitedMinutes(late, now)} นาทีแล้ว`
                : `เหลืออีก ${count} งาน`}
            </b>
            {late ? 'กดเพื่อทำงานนี้ก่อน' : `ต่อไป ${STAGE_LABELS[stageOf(target)]} ${target.customer.name}`}
          </span>
        </button>
      )
    }

    function renderRow(order: Order) {
      return (
        <li key={order.id}>
          <button
            type="button"
            class="order-row"
            aria-current={order.id === selectedId ? 'true' : undefined}
            mix={on('click', () => open(order.id))}
          >
            <strong>{order.customer.name}</strong>
            <span class={isLate(order, now) ? 'wait late' : 'wait'}>{waitText(order, now)}</span>
            <small>
              {formatBaht(totalSheets(order))} แผ่น ·{' '}
              {order.receive ? RECEIVE_LABELS[order.receive.method] : 'ยังไม่เลือกวิธีรับ'}
            </small>
            <small>{formatBaht(order.quote.total)} บาท</small>
          </button>
        </li>
      )
    }

    function renderGroup(stage: Stage) {
      let group = ordersIn(stage, orders, now)
      return (
        <section key={stage}>
          <h2>
            {STAGE_LABELS[stage]} <span>{group.length}</span>
          </h2>
          {group.length > 0 ? <ul>{group.map(renderRow)}</ul> : <p class="empty">ไม่มีงานค้าง</p>}
        </section>
      )
    }

    function renderQueue() {
      let term = search.trim().toLowerCase()
      let found = orders.filter(({ id, customer }) =>
        [id, customer.name, customer.phone, customer.phone.replaceAll('-', '')].some((value) =>
          value.toLowerCase().includes(term),
        ),
      )
      let done = ordersIn('done', orders, now)
      return (
        <nav class="queue" aria-label="คิวงาน">
          {renderMate()}
          <input
            type="search"
            aria-label="ค้นหาออเดอร์"
            placeholder="ค้นหาชื่อ เบอร์โทร หรือเลขออเดอร์"
            mix={on('input', (event) => {
              search = event.currentTarget.value
              handle.update()
            })}
          />
          {term ? (
            <section key="found">
              <h2>
                ผลค้นหา <span>{found.length}</span>
              </h2>
              {found.length > 0 ? <ul>{found.map(renderRow)}</ul> : <p class="empty">ไม่พบออเดอร์นี้</p>}
            </section>
          ) : (
            <>
              {WORK_STAGES.map(renderGroup)}
              {renderGroup('customer')}
              <details key="done">
                <summary>
                  {STAGE_LABELS.done} {done.length}
                </summary>
                <ul>{done.map(renderRow)}</ul>
              </details>
            </>
          )}
          {/* เครื่องมือของ mock-up ลบเมื่อต่อหลังบ้านจริง */}
          <div class="mock-tools">
            <p>ข้อมูลตัวอย่าง</p>
            <button
              type="button"
              disabled={busy}
              mix={on('click', () =>
                run(async () => {
                  await callApi(routes.mockApi.order.href(), { method: 'POST' })
                }),
              )}
            >
              จำลองออเดอร์เข้า
            </button>
            <button
              type="button"
              disabled={busy}
              mix={on('click', () =>
                run(async () => {
                  await callApi(routes.mockApi.reset.href(), { method: 'POST' })
                  orders = await callApi<Order[]>(routes.adminApi.orders.href())
                  now = Date.now()
                  select(nextToDo(orders, now)?.id ?? null)
                }),
              )}
            >
              เริ่มข้อมูลใหม่
            </button>
          </div>
        </nav>
      )
    }

    function renderActions(order: Order) {
      if (order.status === 'slip_review') {
        return (
          <>
            <button
              type="button"
              class="button reject-toggle"
              aria-expanded={rejecting ? 'true' : 'false'}
              disabled={busy}
              mix={on('click', () => {
                rejecting = !rejecting
                handle.update()
              })}
            >
              {rejecting ? 'ยกเลิก' : 'ไม่ผ่าน'} <kbd>2</kbd>
            </button>
            <HoldButton
              key={order.id}
              label="กดค้าง ถ้ายอดตรง"
              shortcut="1"
              disabled={busy}
              onHold={() => void review(order)}
            />
          </>
        )
      }
      if (order.status === 'slip_rejected') {
        return (
          <button
            type="button"
            class="button mock"
            disabled={busy}
            mix={on('click', () =>
              run(async () => {
                await callApi(routes.mockApi.slip.href({ orderId: order.id }), { method: 'POST' })
              }),
            )}
          >
            จำลองลูกค้าแนบสลิปใหม่
          </button>
        )
      }
      if (!nextStatus(order)) return null

      let jobs = order.files.flatMap((file) => file.jobs.map((_, index) => jobKey(file.id, index)))
      let left = jobs.filter((job) => !order.printed.includes(job)).length
      let rider = order.receive ? RECEIVE_LABELS[order.receive.method] : ''
      let [label, message] =
        order.status === 'printing'
          ? ['ปริ้นครบแล้ว', 'ปริ้นเสร็จ รอส่งมอบ']
          : order.status === 'delivering'
            ? ['ส่งถึงแล้ว', 'ส่งถึงลูกค้าแล้ว']
            : order.receive?.method === 'pickup'
              ? ['ลูกค้ารับแล้ว', 'ลูกค้ารับงานแล้ว']
              : order.receive?.booking === 'customer'
                ? ['ไรเดอร์รับงานแล้ว', 'ไรเดอร์รับงานแล้ว']
                : [`เรียก ${rider} แล้ว`, `เรียก ${rider} แล้ว`]
      let blocked = order.status === 'printing' && left > 0
      return (
        <>
          {blocked && <p>เหลืออีก {left} รายการ</p>}
          <button
            type="button"
            class="action"
            disabled={busy || blocked}
            mix={on('click', () => void advance(order, message))}
          >
            {label} <kbd>1</kbd>
          </button>
        </>
      )
    }

    function renderDesk(order: Order) {
      let stage = stageOf(order)
      let current = order.status === 'done' ? 3 : order.status === 'printing' ? 1 : nextStatus(order) || order.status === 'ready' ? 2 : 0
      let actions = renderActions(order)
      return (
        <main class="desk" key={order.id} aria-labelledby="desk-title">
          <header>
            <button
              type="button"
              class="link back"
              mix={on('click', () => {
                opened = false
                handle.update()
              })}
            >
              ← คิวงาน
            </button>
            <h1 id="desk-title">{order.customer.name}</h1>
            <span>{order.id}</span>
            <a href={`tel:${order.customer.phone.replaceAll('-', '')}`}>{order.customer.phone}</a>
            <span>{order.receive ? describeReceive(order.receive) : 'ยังไม่เลือกวิธีรับ'}</span>
            <button type="button" class="link" mix={on('click', () => history.showModal())}>
              ประวัติออเดอร์
            </button>
            <ol class="path" aria-label="ขั้นของงาน">
              {['สลิป', 'ปริ้น', 'ส่งมอบ'].map((step, index) => (
                <li
                  key={step}
                  data-state={index < current ? 'past' : index === current ? 'now' : undefined}
                  aria-current={index === current ? 'step' : undefined}
                >
                  {step}
                </li>
              ))}
            </ol>
          </header>
          <div class="desk-body">
            {stage === 'slip' ? (
              <SlipPanel
                order={order}
                verdict={verdict}
                rejecting={rejecting}
                onReject={(reason) => void review(order, reason)}
              />
            ) : stage === 'print' ? (
              <PrintPanel
                order={order}
                onToggle={(job, printed) => void togglePrinted(order, job, printed)}
              />
            ) : stage === 'handover' && order.receive ? (
              <HandoverPanel order={order} receive={order.receive} />
            ) : stage === 'customer' ? (
              <CustomerPanel order={order} />
            ) : (
              <p class="big-note">งานนี้เสร็จแล้ว</p>
            )}
          </div>
          {actions && <footer class="desk-actions">{actions}</footer>}
        </main>
      )
    }

    function renderBoard() {
      return (
        <main class="board" aria-label="กระดานงาน">
          {WORK_STAGES.map((stage) => {
            let group = ordersIn(stage, orders, now)
            return (
              <section key={stage}>
                <h2>
                  {STAGE_LABELS[stage]} <span>{group.length}</span>
                </h2>
                {group.length === 0 && <p class="empty">ไม่มีงานค้าง</p>}
                {group.map((order) => (
                  <article key={order.id} class={isLate(order, now) ? 'card late' : 'card'}>
                    <header>
                      <span>{order.id}</span>
                      <span>{waitText(order, now)}</span>
                    </header>
                    <h3>{order.customer.name}</h3>
                    <ul>
                      {stage === 'print' ? (
                        order.files.flatMap((file) =>
                          file.jobs.map((job, index) => (
                            <li
                              key={jobKey(file.id, index)}
                              data-printed={
                                order.printed.includes(jobKey(file.id, index)) ? 'true' : undefined
                              }
                            >
                              <b>{formatBaht(sheetCount(job))} แผ่น</b> {describeJob(job)}
                            </li>
                          )),
                        )
                      ) : stage === 'slip' ? (
                        <li>
                          ต้องได้รับ <b>{formatBaht(order.quote.total)} บาท</b>
                        </li>
                      ) : (
                        <li>{order.receive && describeReceive(order.receive)}</li>
                      )}
                    </ul>
                    <button type="button" class="button primary" mix={on('click', () => open(order.id))}>
                      {stage === 'slip' ? 'ตรวจสลิป' : stage === 'print' ? 'เปิดใบงาน' : order.status === 'delivering' ? 'ดูการส่ง' : 'ส่งมอบ'}
                    </button>
                  </article>
                ))}
              </section>
            )
          })}
        </main>
      )
    }

    return () => {
      let selected = orders.find((order) => order.id === selectedId)
      let paid = orders.filter((order) => {
        let approved = order.events.findLast((event) => event.type === 'slip_approved')
        return (
          approved &&
          order.status !== 'slip_review' &&
          order.status !== 'slip_rejected' &&
          now - Date.parse(approved.at) < DAY_MS
        )
      })
      let undoable = toast?.undo

      return (
        <>
          <AdminHeader current="orders" dark={handle.props.dark}>
            <div class="view-toggle" role="group" aria-label="มุมมอง">
              {(['one', 'board'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={view === id ? 'true' : 'false'}
                  mix={on('click', () => {
                    view = id
                    handle.update()
                  })}
                >
                  {id === 'one' ? 'ทีละงาน' : 'กระดาน'}
                </button>
              ))}
            </div>
            <p class="takings">
              24 ชม. ล่าสุด <b>{paid.length}</b> งาน{' '}
              <b>
                <RollingNumber value={paid.reduce((sum, order) => sum + order.quote.total, 0)} />
              </b>{' '}
              บาท
            </p>
          </AdminHeader>

          {offline && (
            <p class="offline" role="alert">
              เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ข้อมูลอาจไม่เป็นปัจจุบัน กำลังลองใหม่
            </p>
          )}

          {view === 'board' ? (
            renderBoard()
          ) : (
            <div class={opened && selected ? 'work opened' : 'work'}>
              {renderQueue()}
              {selected ? (
                renderDesk(selected)
              ) : (
                <main class="quiet">
                  <NightMate mood="asleep" />
                  <p class="sfx" aria-hidden="true">
                    เงียบ...
                  </p>
                  <p>ไม่มีงานค้างแล้ว งานใหม่เข้าเมื่อไรจะเคาะเรียก</p>
                </main>
              )}
            </div>
          )}

          <dialog
            class="history"
            aria-labelledby="history-title"
            mix={ref((node) => {
              history = node as HTMLDialogElement
            })}
          >
            <header>
              <h2 id="history-title">ประวัติ {selected?.id}</h2>
              <button type="button" class="button" mix={on('click', () => history.close())}>
                ปิด
              </button>
            </header>
            {selected && <OrderHistory order={selected} />}
          </dialog>

          <div role="status">
            {knock && (
              <div class="knock" key={`${knock.id}-${knock.events.length}`}>
                <span class="sfx" aria-hidden="true">
                  ก๊อกๆ!
                </span>
                <p>
                  <b>{knock.customer.name} แนบสลิปแล้ว</b>
                  {formatBaht(knock.quote.total)} บาท · {formatBaht(totalSheets(knock))} แผ่น
                </p>
                <button
                  type="button"
                  class="button"
                  mix={on('click', () => {
                    let id = knock!.id
                    knock = null
                    open(id)
                  })}
                >
                  เปิดดู
                </button>
              </div>
            )}
            {toast && (
              <div class={toast.error ? 'toast error' : 'toast'}>
                <span>{toast.text}</span>
                {undoable && (
                  <button type="button" disabled={busy} mix={on('click', () => void undo(undoable))}>
                    ย้อนกลับ
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )
    }
  },
)

function waitText(order: Order, now: number): string {
  if (order.status === 'delivering') return 'กำลังส่ง'
  if (order.status === 'slip_rejected') return 'รอสลิปใหม่'
  if (order.status === 'done') return 'เสร็จแล้ว'
  return `รอ ${waitedMinutes(order, now)} นาที`
}

function totalSheets(order: Order): number {
  return order.files.flatMap((file) => file.jobs).reduce((sum, job) => sum + sheetCount(job), 0)
}
