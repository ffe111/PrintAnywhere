import { clientEntry, on, ref, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import {
  describeJob,
  describeReceive,
  isPricePending,
  needsDeliveryFee,
  nextStatus,
  paysShopForDelivery,
  RECEIVE_LABELS,
  workSteps,
  type Order,
  type Receive,
} from '../../../shared/order.ts'
import { describeAmount, formatBaht, unitOf } from '../../../shared/pricing.ts'
import { ApiError, callApi } from '../../public/api.ts'
import { NightMate } from '../../public/night-mate.tsx'
import { RollingNumber } from '../../public/rolling-number.tsx'
import { playKnock, playStamp, playTick } from '../../public/sound.ts'
import { AdminHeader } from './admin-header.tsx'
import { acceptsShortcut, HoldButton } from './hold-button.tsx'
import { OrderAside, ReceiveMark } from './order-aside.tsx'
import { OrderHistory } from './order-history.tsx'
import {
  isLate,
  isNews,
  mostLate,
  nextToDo,
  ordersIn,
  searchOrders,
  shortId,
  STAGE_LABELS,
  stageOf,
  waitedMinutes,
  WORK_STAGES,
  type Stage,
} from './queue.ts'
import {
  CustomerPanel,
  DeliveryPanel,
  DiscountPanel,
  HandoverPanel,
  PrintPanel,
  SlipPanel,
  UnpaidPanel,
  type SlipVerdict,
} from './work-panels.tsx'

const BOARD_STAGES = [...WORK_STAGES, 'unpaid'] as const
const POLL_MS = 3000
const TOAST_MS = 7000
const VERDICT_MS = 700
/** ปุ่มขั้นถัดไปมาอยู่ที่เดิม เว้นช่วงไว้กันกดเบิ้ลข้ามขั้น */
const SETTLE_MS = 700
const DAY_MS = 24 * 60 * 60 * 1000

/** สิ่งที่เพิ่งทำกับงานที่เปิดอยู่ ค้างไว้จนกว่าจะเปลี่ยนงาน */
interface LastAction {
  orderId: string
  text: string
  eventAt: string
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
    let lastAction: LastAction | null = null
    /** เพิ่งทำเสร็จ ปุ่มยังไม่รับการกด */
    let settling = false
    /** งานที่เพิ่งย้ายกลุ่มในคิว */
    let movedId: string | null = null
    let problem = ''
    let problemTimer = 0
    let searchInput: HTMLInputElement
    let knock: Order | null = null
    let knockTimer = 0
    let history: HTMLDialogElement
    // เพิ่มทุกครั้งที่แอดมินสั่งงาน เพื่อทิ้งผล poll ที่เริ่มก่อนหน้านั้น
    let revision = 0
    let savingTicks = 0
    let timer: ReturnType<typeof setInterval> | undefined

    /** เซสชันหมดอายุ พาไปล็อกอินใหม่ คืน true ถ้าใช่ */
    function leftForLogin(error: unknown): boolean {
      if (!(error instanceof ApiError) || error.status !== 401) return false
      clearInterval(timer)
      window.location.assign(routes.admin.login.href())
      return true
    }

    handle.queueTask(() => {
      let polling = false
      // ไม่หยุดตอนแท็บถูกซ่อน พนักงานสลับไปแอปอื่นแล้วยังต้องได้ยินเมื่องานเข้า
      timer = setInterval(async () => {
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
          if (event.key === '/') {
            event.preventDefault()
            searchInput.focus()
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
          let arrived = latest.find((order) =>
            isNews(
              order,
              orders.find((known) => known.id === order.id),
            ),
          )
          orders = latest
          now = Date.now()
          if (arrived) announce(arrived)
          if (!selectedId) selectedId = nextToDo(orders, now)?.id ?? null
        }
      } catch (error) {
        if (handle.signal.aborted || leftForLogin(error)) return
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

    function showProblem(error: unknown) {
      problem = (error as Error).message
      clearTimeout(problemTimer)
      problemTimer = window.setTimeout(() => {
        problem = ''
        handle.update()
      }, TOAST_MS)
    }

    function select(id: string | null) {
      selectedId = id
      rejecting = false
      lastAction = null
      movedId = null
      let url = new URL(window.location.href)
      if (id) url.searchParams.set('order', id)
      else url.searchParams.delete('order')
      window.history.replaceState(window.history.state, '', url)
    }

    function open(id: string) {
      select(id)
      opened = true
      view = 'one'
      showSelectedRow()
    }

    /** แถวของงานที่เปิดอยู่อาจย้ายกลุ่มไปนอกจอ */
    async function showSelectedRow() {
      await handle.update()
      document.querySelector('.order-row[aria-current]')?.scrollIntoView({ block: 'nearest' })
    }

    function settle() {
      settling = true
      setTimeout(() => {
        settling = false
        if (!handle.signal.aborted) handle.update()
      }, SETTLE_MS)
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
        if (leftForLogin(error)) return
        showProblem(error)
      }
      revision++
      verdict = null
      busy = false
      await refresh()
    }

    /** ทำงานหนึ่งขั้นให้เสร็จ แล้วอยู่ที่งานเดิม พนักงานเลือกเองว่าจะไปงานไหนต่อ */
    function finish(order: Order, href: string, body: unknown, message: string, result?: SlipVerdict) {
      return run(async () => {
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
        verdict = null
        rejecting = false
        lastAction = { orderId: order.id, text: message, eventAt: updated.events.at(-1)!.at }
        movedId = order.id
        settle()
        await showSelectedRow()
      })
    }

    function undo({ orderId, eventAt }: LastAction) {
      return run(async () => {
        let href = routes.adminApi.undo.href({ orderId })
        replace(await callApi<Order>(href, { method: 'POST', body: { eventAt } }))
        lastAction = null
        movedId = orderId
        settle()
        await showSelectedRow()
      })
    }

    function advance(order: Order, message: string) {
      let href = routes.adminApi.advance.href({ orderId: order.id })
      return finish(order, href, { from: order.status }, message)
    }

    /** total เป็น null เมื่อไม่ลด */
    function setDiscount(order: Order, total: number | null) {
      let href = routes.adminApi.setDiscount.href({ orderId: order.id })
      let message = 
        total === null
          ? 'แจ้งลูกค้าแล้วว่าไม่ลดราคา'
          : `ลดเหลือ ${formatBaht(total)} บาทแล้ว รอลูกค้าจ่าย`
      return finish(order, href, { total }, message)
    }

    function setDelivery(order: Order, fee: number) {
      let href = routes.adminApi.setDelivery.href({ orderId: order.id })
      return finish(order, href, { fee }, `แจ้งค่าส่ง ${formatBaht(fee)} บาทแล้ว รอลูกค้าจ่าย`)
    }

    function cancelReceipt(order: Order) {
      return run(async () => {
        let href = routes.adminApi.cancelReceipt.href({ orderId: order.id })
        replace(await callApi<Order>(href, { method: 'POST' }))
      })
    }

    function review(order: Order, reason?: string) {
      let href = routes.adminApi.reviewSlip.href({ orderId: order.id })
      return reason === undefined
        ? finish(order, href, { approved: true }, 'สลิปผ่านแล้ว ต่อไปปริ้นงานนี้', 'approved')
        : finish(order, href, { approved: false, reason }, `แจ้งลูกค้าแล้วว่าสลิปไม่ผ่าน: ${reason}`, 'rejected')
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
        if (leftForLogin(error)) return
        showProblem(error)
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
                ? `${shortId(late)} รอ ${waitedMinutes(late, now)} นาทีแล้ว`
                : `เหลืออีก ${count} งาน`}
            </b>
            {late ? 'กดเพื่อทำงานนี้ก่อน' : `ต่อไป ${STAGE_LABELS[stageOf(target)]} ${shortId(target)}`}
          </span>
        </button>
      )
    }

    function renderRow(order: Order, term = '') {
      return (
        <li key={order.id}>
          <button
            type="button"
            class={order.id === movedId ? 'order-row moved' : 'order-row'}
            aria-current={order.id === selectedId ? 'true' : undefined}
            mix={on('click', () => open(order.id))}
          >
            <b class="number">{markMatch(shortId(order), term)}</b>
            <strong>{order.customer.name}</strong>
            <span class={isLate(order, now) ? 'wait late' : 'wait'}>{waitText(order, now)}</span>
            <small>
              {term ? (
                STAGE_LABELS[stageOf(order)]
              ) : order.status === 'awaiting_payment' && !order.receive ? (
                `${orderAmount(order)} · ยังไม่จ่าย`
              ) : (
                <span class="receive-mark" data-method={order.receive?.method ?? 'none'}>
                  <ReceiveMark receive={order.receive} />
                </span>
              )}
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
          <h2 class={group.length === 0 ? 'none' : undefined}>
            {STAGE_LABELS[stage]} <span>{group.length}</span>
          </h2>
          {group.length > 0 && <ul>{group.map((order) => renderRow(order))}</ul>}
        </section>
      )
    }

    function clearSearch() {
      search = ''
      searchInput.value = ''
    }

    function renderQueue() {
      let term = search.trim()
      let found = searchOrders(orders, term)
      let done = ordersIn('done', orders, now)
      return (
        <nav class="queue" aria-label="คิวงาน">
          {renderMate()}
          <form
            class="find"
            role="search"
            mix={on('submit', (event) => {
              event.preventDefault()
              let first = searchOrders(orders, search)[0]
              if (!search.trim() || !first) return
              clearSearch()
              searchInput.blur()
              open(first.id)
            })}
          >
            <input
              type="search"
              aria-label="ค้นหาออเดอร์ กด Enter เพื่อเปิดรายการแรก"
              placeholder="เลขออเดอร์ ชื่อ หรือเบอร์โทร"
              autoComplete="off"
              mix={[
                ref((node) => {
                  searchInput = node as HTMLInputElement
                }),
                on('input', (event) => {
                  search = event.currentTarget.value
                  handle.update()
                }),
                on('keydown', (event) => {
                  if (event.key !== 'Escape') return
                  clearSearch()
                  handle.update()
                }),
              ]}
            />
            <kbd aria-hidden="true">/</kbd>
          </form>
          {term ? (
            <section key="found">
              <h2>
                ผลค้นหา <span>{found.length}</span>
              </h2>
              {found.length > 0 ? <ul>{found.map((order) => renderRow(order, term))}</ul> : <p class="empty">ไม่พบออเดอร์นี้</p>}
            </section>
          ) : (
            <>
              {WORK_STAGES.map(renderGroup)}
              {renderGroup('unpaid')}
              {renderGroup('customer')}
              <details key="done" open={done.some((order) => order.id === selectedId)}>
                <summary>
                  {STAGE_LABELS.done} {done.length}
                </summary>
                <ul>{done.map((order) => renderRow(order))}</ul>
              </details>
            </>
          )}
        </nav>
      )
    }

    /** ไปงานอื่นเมื่อพนักงานกดเองเท่านั้น */
    function renderNextJob(order: Order) {
      let others = orders.filter((other) => other.id !== order.id)
      let next = nextToDo(others, now, stageOf(order))
      if (!next) return <p class="rest">ไม่มีงานอื่นค้างแล้ว</p>
      return (
        <button type="button" class="button next-job" mix={on('click', () => open(next.id))}>
          งานถัดไป <b>{shortId(next)}</b> <span>{STAGE_LABELS[stageOf(next)]}</span> →
        </button>
      )
    }

    function renderActions(order: Order) {
      let locked = busy || settling
      if (talksDelivery(order)) {
        return needsDeliveryFee(order) ? (
          <button type="submit" form="delivery-form" class="action" disabled={locked}>
            ใช้ค่าส่งนี้ <kbd>1</kbd>
          </button>
        ) : (
          <>
            <button type="submit" form="delivery-form" class="button" disabled={locked}>
              แก้ค่าส่ง
            </button>
            {renderNextJob(order)}
          </>
        )
      }
      if (order.status === 'awaiting_payment' && !order.discount) return renderNextJob(order)
      if (order.status === 'awaiting_payment') {
        let pending = isPricePending(order)
        return (
          <>
            {order.discount !== 'declined' && (
              <button
                type="button"
                class="button reject-toggle"
                disabled={locked}
                mix={on('click', () => void setDiscount(order, null))}
              >
                ไม่ลด <kbd>2</kbd>
              </button>
            )}
            {pending ? (
              <button type="submit" form="discount-form" class="action" disabled={locked}>
                ใช้ราคานี้ <kbd>1</kbd>
              </button>
            ) : (
              <>
                <button type="submit" form="discount-form" class="button" disabled={locked}>
                  แก้ราคา
                </button>
                {renderNextJob(order)}
              </>
            )}
          </>
        )
      }
      if (order.status === 'slip_review') {
        return (
          <>
            <button
              type="button"
              class="button reject-toggle"
              aria-expanded={rejecting ? 'true' : 'false'}
              disabled={locked}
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
              disabled={locked}
              onHold={() => void review(order)}
            />
          </>
        )
      }
      if (!nextStatus(order)) return renderNextJob(order)

      let steps = order.files.flatMap(workSteps)
      let left = steps.filter(({ key }) => !order.printed.includes(key)).length
      let printOnly = steps.every(({ kind }) => kind === 'print')
      let rider = order.receive ? RECEIVE_LABELS[order.receive.method] : ''
      let [label, message] =
        order.status === 'printing'
          ? [printOnly ? 'ปริ้นครบแล้ว' : 'ทำครบทุกขั้นแล้ว', 'ปริ้นเสร็จ รอส่งมอบ']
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
          {order.status === 'delivering' && renderNextJob(order)}
          <button
            type="button"
            class="action"
            disabled={locked || blocked}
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
      let steps = ['สลิป', 'ปริ้น', 'ส่งมอบ']
      if (order.discount || paysShopForDelivery(order.receive)) {
        steps.unshift('ราคา')
        if (order.status !== 'awaiting_payment') current++
      }
      let undoable = lastAction?.eventAt === order.events.at(-1)?.at ? lastAction : null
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
            <h1 id="desk-title">{order.id}</h1>
            <ol class="path" aria-label="ขั้นของงาน">
              {steps.map((step, index) => (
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
            <div role="status">
              {lastAction && (
                <p class="last-action">
                  <b>{lastAction.text}</b>
                  {undoable && (
                    <button
                      type="button"
                      disabled={busy || settling}
                      mix={on('click', () => void undo(undoable))}
                    >
                      ย้อนกลับ
                    </button>
                  )}
                </p>
              )}
            </div>
            {talksDelivery(order) ? (
              <DeliveryPanel
                order={order}
                receive={order.receive as Extract<Receive, { booking: 'shop' }>}
                onQuote={(fee) => void setDelivery(order, fee)}
              />
            ) : order.status === 'awaiting_payment' && !order.discount ? (
              <UnpaidPanel order={order} />
            ) : order.status === 'awaiting_payment' ? (
              <DiscountPanel
                order={order}
                onAgree={(total) => void setDiscount(order, total)}
              />
            ) : stage === 'slip' ? (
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
              <div class="finished">
                <NightMate mood="happy" />
                <p>งานนี้เสร็จแล้ว</p>
              </div>
            )}
          </div>
          <footer class="desk-actions">{renderActions(order)}</footer>
          <OrderAside
            order={order}
            others={orders.filter(
              (other) => other.id !== order.id && other.customer.phone === order.customer.phone,
            )}
            onOpen={open}
            onHistory={() => history.showModal()}
            onCancelReceipt={() => void cancelReceipt(order)}
          />
        </main>
      )
    }

    function renderBoard() {
      return (
        <main class="board" aria-label="กระดานงาน">
          {BOARD_STAGES.map((stage) => {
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
                      <span>{formatBaht(order.quote.total)} บาท</span>
                      <span>{waitText(order, now)}</span>
                    </header>
                    <h3>
                      {shortId(order)} <small>{order.customer.name}</small>
                    </h3>
                    <ul>
                      {stage === 'print' ? (
                        order.files.flatMap((file) => [
                          ...workSteps(file).map(({ key, kind, job, sheets }) => (
                            <li
                              key={key}
                              data-printed={order.printed.includes(key) ? 'true' : undefined}
                            >
                              <b>
                                {formatBaht(sheets)} {unitOf(job.paper)}
                              </b>{' '}
                              {kind === 'copy'
                                ? 'ถ่ายจากแผ่นที่ปริ้น'
                                : kind === 'laminate'
                                  ? 'เคลือบ'
                                  : describeJob({ ...job, photocopies: 0, laminate: false })}
                            </li>
                          )),
                          file.staple && <li key={`${file.id}-staple`}>เย็บมุมทีละชุด</li>,
                        ])
                      ) : stage === 'slip' ? (
                        <li>
                          ต้องได้รับ <b>{formatBaht(order.quote.total)} บาท</b>
                        </li>
                      ) : stage === 'discount' ? (
                        <li>
                          {talksDelivery(order) && order.receive ? 'รอค่าส่ง ' : 'ราคาปกติ '}
                          <b>
                            {talksDelivery(order) && order.receive
                              ? RECEIVE_LABELS[order.receive.method]
                              : `${formatBaht(order.quote.total)} บาท`}
                          </b>
                        </li>
                      ) : stage === 'unpaid' ? (
                        <li>
                          <b>{orderAmount(order)}</b>{' '}
                          {order.receive && describeReceive(order.receive)}
                        </li>
                      ) : (
                        <li>{order.receive && describeReceive(order.receive)}</li>
                      )}
                    </ul>
                    <button type="button" class="button primary" mix={on('click', () => open(order.id))}>
                      {stage === 'slip' ? 'ตรวจสลิป' : stage === 'discount' ? (talksDelivery(order) ? 'ใส่ค่าส่ง' : 'ตอบราคา') : stage === 'print' ? 'เปิดใบงาน' : stage === 'unpaid' ? 'ดูออเดอร์' : order.status === 'delivering' ? 'ดูการส่ง' : 'ส่งมอบ'}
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
                  <b>
                    {shortId(knock)} {describeNews(knock)}
                  </b>
                  {knock.customer.name} · {formatBaht(knock.quote.total)} บาท · {orderAmount(knock)}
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
            {problem && <p class="toast">{problem}</p>}
          </div>
        </>
      )
    }
  },
)

/** เน้นเลขส่วนที่ตรงกับคำค้น */
function markMatch(number: string, term: string) {
  let digits = term.replace(/^pa-?/i, '')
  let at = digits ? number.indexOf(digits) : -1
  if (at === -1) return number
  return (
    <>
      {number.slice(0, at)}
      <mark>{digits}</mark>
      {number.slice(at + digits.length)}
    </>
  )
}

function describeNews(order: Order): string {
  if (order.status === 'slip_review') return 'แนบสลิปแล้ว'
  if (order.discount === 'requested') return 'ขอส่วนลด'
  return needsDeliveryFee(order) ? 'ขอทราบค่าส่ง' : 'ออเดอร์ใหม่ รอจ่าย'
}

/** ตอบเรื่องส่วนลดก่อน แล้วจึงใส่ค่าส่ง */
function talksDelivery(order: Order): boolean {
  return (
    order.status === 'awaiting_payment' &&
    order.discount !== 'requested' &&
    paysShopForDelivery(order.receive)
  )
}

function waitText(order: Order, now: number): string {
  if (order.status === 'delivering') return 'กำลังส่ง'
  if (order.status === 'slip_rejected') return 'รอสลิปใหม่'
  if (order.status === 'done') return 'เสร็จแล้ว'
  if (order.status === 'awaiting_payment' && !isPricePending(order)) return 'รอจ่ายเงิน'
  return `${waitedMinutes(order, now)} นาที`
}

function orderAmount(order: Order): string {
  return describeAmount(order.files.flatMap((file) => file.jobs))
}
