import { on, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import type { Order } from '../../../shared/order.ts'
import { formatBaht } from '../../../shared/pricing.ts'
import { formatThaiDate, receiptItems, receiptTotal } from '../../../shared/receipt.ts'
import { callApi } from '../../public/api.ts'

/** ขอใบเสร็จ: กรอกชื่อ ตรวจตัวอย่าง แล้วจึงออก เพราะออกแล้วลูกค้าแก้เองไม่ได้ */
export function ReceiptCard(handle: Handle<{ order: Order; onIssued: (order: Order) => void }>) {
  let { order: first } = handle.props
  let step: 'closed' | 'form' | 'review' = 'closed'
  let name = first.customer.name
  let address =
    first.receive && first.receive.method !== 'pickup' && first.receive.booking === 'shop'
      ? first.receive.address.replace(/\s+/g, ' ')
      : ''
  let withDelivery = true
  let busy = false
  let error = ''

  function go(next: typeof step) {
    step = next
    error = ''
    handle.update()
  }

  async function issue() {
    if (busy) return
    busy = true
    error = ''
    handle.update()
    let { order, onIssued } = handle.props
    try {
      let updated = await callApi<Order>(
        routes.orderApi.issueReceipt.href({ token: order.token }),
        { method: 'POST', body: { name, address, withDelivery } },
      )
      step = 'closed'
      onIssued(updated)
    } catch (problem) {
      error = (problem as Error).message
    }
    busy = false
    if (!handle.signal.aborted) handle.update()
  }

  return () => {
    let { order } = handle.props
    let { receipt, quote } = order
    if (receipt) {
      return (
        <section class="card receipt-card" aria-labelledby="receipt-title">
          <h2 id="receipt-title">ใบเสร็จรับเงิน</h2>
          <p>
            เลขที่ <b>{receipt.number}</b> วันที่ {formatThaiDate(receipt.issuedAt)}
            <br />
            {receipt.buyerName}
          </p>
          <a class="button primary" href={routes.orderApi.receiptPdf.href({ token: order.token })} download>
            ดาวน์โหลด PDF
          </a>
          <p class="muted">ถ้าชื่อหรือที่อยู่ผิด แชทบอกร้านให้ยกเลิกใบนี้ แล้วขอใหม่ได้ที่หน้านี้</p>
        </section>
      )
    }

    return (
      <section class="card receipt-card" aria-labelledby="receipt-title">
        <h2 id="receipt-title">{step === 'review' ? 'ตรวจใบเสร็จก่อนออก' : 'ใบเสร็จรับเงิน'}</h2>
        {step === 'closed' && (
          <>
            <p class="muted">ไฟล์ PDF สำหรับเบิกค่าใช้จ่าย</p>
            <button type="button" class="button" mix={on('click', () => go('form'))}>
              ขอใบเสร็จ
            </button>
          </>
        )}

        {step === 'form' && (
          <form
            class="address-fields"
            mix={on('submit', (event) => {
              event.preventDefault()
              let data = new FormData(event.currentTarget)
              name = String(data.get('name')).trim()
              address = String(data.get('address')).trim()
              withDelivery = data.has('withDelivery')
              go('review')
            })}
          >
            <label class="wide">
              ชื่อผู้เบิก บริษัท หรือหน่วยงาน
              <input type="text" name="name" required maxLength={150} defaultValue={name} />
            </label>
            <label class="wide">
              ที่อยู่
              <textarea name="address" rows={3} required maxLength={300} defaultValue={address} />
            </label>
            {!!quote.delivery && (
              <label class="wide with-delivery">
                <input type="checkbox" name="withDelivery" defaultChecked={withDelivery} />
                แสดงค่าส่ง {formatBaht(quote.delivery)} บาทในใบเสร็จ
              </label>
            )}
            <div class="form-buttons wide">
              <button type="button" class="button" mix={on('click', () => go('closed'))}>
                ยกเลิก
              </button>
              <button type="submit" class="button primary">
                ดูตัวอย่าง
              </button>
            </div>
          </form>
        )}

        {step === 'review' && (
          <>
            <dl class="receipt-review">
              <dt>ลูกค้า</dt>
              <dd>{name}</dd>
              <dt>ที่อยู่</dt>
              <dd>{address}</dd>
            </dl>
            <table class="receipt-items">
              <tbody>
                {receiptItems(quote, withDelivery).map((item) => (
                  <tr key={item.label}>
                    <th scope="row">
                      {item.label} <small>{item.quantity}</small>
                    </th>
                    <td>{formatBaht(item.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">รวมเงิน</th>
                  <td>{formatBaht(receiptTotal(quote, withDelivery))} บาท</td>
                </tr>
              </tfoot>
            </table>
            <p>
              <b>ออกแล้วแก้เองไม่ได้</b> ตรวจตัวสะกดชื่อและที่อยู่ให้ตรงกับที่จะใช้เบิก
            </p>
            {error && (
              <p class="form-error" role="alert">
                {error}
              </p>
            )}
            <div class="form-buttons">
              <button type="button" class="button" disabled={busy} mix={on('click', () => go('form'))}>
                แก้ไข
              </button>
              <button
                type="button"
                class="button primary"
                disabled={busy}
                mix={on('click', () => void issue())}
              >
                {busy ? 'กำลังออกใบเสร็จ' : 'ถูกต้อง ออกใบเสร็จ'}
              </button>
            </div>
          </>
        )}
      </section>
    )
  }
}
