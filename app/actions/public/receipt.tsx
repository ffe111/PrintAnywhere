import type { Handle } from 'remix/component'

import { formatBaht, RATE_LABELS, rateUnit, type Quote } from '../../shared/pricing.ts'
import { SHOP } from '../../shared/shop.ts'
import { RollingNumber } from './rolling-number.tsx'

export function ReceiptHead(handle: Handle<{ kind: string }>) {
  return () => (
    <>
      <img src="/logo.png" alt="" width={72} height={72} />
      <strong>{SHOP.name}</strong>
      <span class="receipt-address">
        {SHOP.address}
        <br />
        โทร. {SHOP.phones[0]}
      </span>
      <span class="receipt-kind">{handle.props.kind}</span>
    </>
  )
}

export function QuoteTable(handle: Handle<{ quote: Quote; nightMinimum: number }>) {
  return () => {
    let { quote, nightMinimum } = handle.props
    return (
      <table>
        <tbody>
          {quote.lines.map((line) => (
            <tr key={line.rate}>
              <th scope="row">
                {RATE_LABELS[line.rate]}
                <small>
                  {formatBaht(line.sheets)} {rateUnit(line.rate)} x {formatBaht(line.unitPrice)} บาท
                </small>
              </th>
              <td>{formatBaht(line.amount)}</td>
            </tr>
          ))}
          {quote.minimumTopUp > 0 && (
            <tr>
              <th scope="row">
                ปรับเป็นขั้นต่ำ {formatBaht(nightMinimum)} บาท
                <small>ช่วง 21:00-7:00 น.</small>
              </th>
              <td>{formatBaht(quote.minimumTopUp)}</td>
            </tr>
          )}
          {quote.discount && (
            <tr class="receipt-discount">
              <th scope="row">
                ส่วนลดจากร้าน
                <small>ราคาปกติ {formatBaht(quote.total + quote.discount - (quote.delivery ?? 0))} บาท</small>
              </th>
              <td>-{formatBaht(quote.discount)}</td>
            </tr>
          )}
          {!!quote.delivery && (
            <tr>
              <th scope="row">
                ค่าจัดส่ง
                <small>จ่ายรวมกับร้าน</small>
              </th>
              <td>{formatBaht(quote.delivery)}</td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">รวม</th>
            <td>
              <RollingNumber value={quote.total} /> <small>บาท</small>
            </td>
          </tr>
          <tr class="receipt-note">
            <td colSpan={2}>{quote.delivery ? 'รวมค่าส่งแล้ว' : 'ยังไม่รวมค่าส่ง'}</td>
          </tr>
        </tfoot>
      </table>
    )
  }
}
