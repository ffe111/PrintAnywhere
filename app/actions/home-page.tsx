import type { Handle } from 'remix/component'

import { formatBaht, type BulkTier, type PriceTable } from '../shared/pricing.ts'
import { SHOP } from '../shared/shop.ts'
import { Document } from './document.tsx'
import { OrderFlow } from './public/order-flow.tsx'
import { PriceCalculator } from './public/price-calculator.tsx'

export function HomePage(handle: Handle<{ prices: PriceTable; now: Date }>) {
  return () => {
    let { prices, now } = handle.props
    return (
      <Document
        title={`สั่งปริ้นเอกสารออนไลน์ | ${SHOP.name}`}
        head={
          <>
            <meta
              name="description"
              content="สั่งปริ้นเอกสารและรูปภาพออนไลน์ เช็คราคาได้ทันที รับที่ร้านหรือให้ไรเดอร์ไปส่ง เปิด 24 ชม."
            />
            <link rel="stylesheet" href="/home.css" />
            <link rel="stylesheet" href="/order.css" />
          </>
        }
      >
        <header class="site-header">
          <img src="/logo.png" alt="" width={48} height={48} />
          <div>
            <strong>{SHOP.name}</strong>
            <span>{SHOP.address} · เปิด 24 ชม.</span>
          </div>
          <a class="rates-link" href="#rates">
            ดูเรทราคา
          </a>
          <a class="call" href={telHref(SHOP.phones[0])}>
            โทร
          </a>
        </header>

        <main>
          <section class="estimate" aria-labelledby="estimate-title">
            <PriceCalculator prices={prices} now={now.toISOString()} />
          </section>

          <section class="order" aria-labelledby="order-title">
            <h2 id="order-title">มีไฟล์พร้อมแล้วใช่ไหม</h2>
            <p>ส่งไฟล์ เลือกกระดาษ แล้วรับที่ร้านหรือให้ LINE MAN หรือ Grab ไปส่ง</p>
            <OrderFlow prices={prices} />
          </section>

          <section class="rates" id="rates" aria-labelledby="rates-title">
            <h2 id="rates-title">เรทราคาของร้าน</h2>
            <Rates prices={prices} />
          </section>
        </main>

        <footer class="site-footer">
          <strong>{SHOP.name}</strong>
          <span>{SHOP.address}</span>
          <div class="phones">
            {SHOP.phones.map((phone) => (
              <a key={phone} href={telHref(phone)}>
                โทร. {phone}
              </a>
            ))}
          </div>
        </footer>

        <a class="chat" href={SHOP.lineUrl} target="_blank" rel="noreferrer">
          <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
            <path
              fill="currentColor"
              d="M12 3C6.5 3 2 6.6 2 11c0 2.5 1.5 4.8 3.800 6.2L5 21l4.3-2.3c.9.2 1.8.3 2.7.3 5.5 0 10-3.6 10-8s-4.500-8-10-8Z"
            />
          </svg>
          <span>แชทกับร้าน</span>
        </a>
      </Document>
    )
  }
}

function telHref(phone: string) {
  return `tel:${phone.replaceAll('-', '')}`
}

/** โปรโมชันนำหน้า ราคาอื่นพับเป็นหมวด ราคางานปริ้นมาจากตารางที่แอดมินแก้ได้ */
function Rates(handle: Handle<{ prices: PriceTable }>) {
  return () => {
    let { rates, a4Bulk, nightMinimum } = handle.props.prices
    let printing = (paper: 'a4' | 'a5') => [
      rates[`${paper}-bw-single`],
      rates[`${paper}-bw-double`],
      rates[`${paper}-color-single`],
      rates[`${paper}-color-double`],
    ]

    return (
      <div class="rates-layout">
        <div class="promo">
          <h3>ยิ่งปริ้นเยอะ ยิ่งถูก</h3>
          <p>ราคาต่อแผ่น A4 หน้าเดียว นับรวมทุกไฟล์</p>
          <PriceSteps title="ขาวดำ" basePrice={rates['a4-bw-single']} tiers={a4Bulk.bw} />
          <PriceSteps title="สี" basePrice={rates['a4-color-single']} tiers={a4Bulk.color} />
        </div>

        <div class="other-rates">
          <details name="rates" open>
            <summary>ปริ้นและถ่ายเอกสาร</summary>
            <table>
              <thead>
                <tr>
                  <td rowSpan={2}>บาท/แผ่น</td>
                  <th scope="colgroup" colSpan={2}>
                    ขาวดำ
                  </th>
                  <th scope="colgroup" colSpan={2}>
                    สี
                  </th>
                </tr>
                <tr>
                  <th scope="col">หน้าเดียว</th>
                  <th scope="col">หน้า-หลัง</th>
                  <th scope="col">หน้าเดียว</th>
                  <th scope="col">หน้า-หลัง</th>
                </tr>
              </thead>
              <tbody>
                <PriceRow label="ปริ้น A4" prices={printing('a4')} />
                <PriceRow label="ปริ้น A5" prices={printing('a5')} />
                <PriceRow label="ถ่าย A4*" prices={[2, 3, 5, 7]} />
              </tbody>
            </table>
            <small>* ถ่ายเอกสารที่ร้านเท่านั้น</small>
          </details>

          <details name="rates">
            <summary>ปริ้นรูปภาพ</summary>
            <table>
              <tbody>
                <PriceRow label="4R (4x6 นิ้ว) 180 แกรม" prices={[rates['photo-4r']]} unit="บาท/แผ่น" />
                <PriceRow label="A4 180 แกรม" prices={[rates['photo-a4']]} unit="บาท/แผ่น" />
              </tbody>
            </table>
          </details>

          <details name="rates">
            <summary>รูปติดบัตร</summary>
            <table>
              <thead>
                <tr>
                  <td>บาท</td>
                  <th scope="col">6 รูป</th>
                  <th scope="col">12 รูป</th>
                  <th scope="col">เพิ่มโหลละ</th>
                </tr>
              </thead>
              <tbody>
                <PriceRow label="1 นิ้ว" prices={[70, 90, 60]} />
                <PriceRow label="1.5 นิ้ว" prices={[90, 110, 80]} />
                <PriceRow label="2 นิ้ว" prices={[110, 130, 90]} />
              </tbody>
            </table>
          </details>

          <details name="rates">
            <summary>เคลือบกระดาษ</summary>
            <table>
              <tbody>
                <PriceRow label="A4" prices={[20]} unit="บาท/แผ่น" />
                <PriceRow label="A5" prices={[15]} unit="บาท/แผ่น" />
                <PriceRow label="บัตร" prices={[10]} unit="บาท/แผ่น" />
              </tbody>
            </table>
          </details>

          <p>
            ราคา หรือกระดาษประเภทอื่น ๆ ให้สั่งผ่านทาง
            <a href={SHOP.lineUrl} target="_blank" rel="noreferrer">
              แชทไลน์
            </a>
          </p>
          <p class="notice">21:00-7:00 น. รับงานขั้นต่ำ {formatBaht(nightMinimum)} บาท</p>
        </div>
      </div>
    )
  }
}

/** ราคาต่อแผ่นที่ลดลงตามจำนวน เริ่มจากราคาปกติ */
function PriceSteps(handle: Handle<{ title: string; basePrice: number; tiers: BulkTier[] }>) {
  return () => {
    let { title, basePrice, tiers } = handle.props
    let steps = [{ from: 1, price: basePrice }, ...tiers]
    return (
      <div class="steps">
        <h4>{title}</h4>
        <ol>
          {steps.map((step, index) => {
            let next = steps[index + 1]
            return (
              <li key={step.from}>
                <span>{next ? `${step.from}-${next.from - 1} ใบ` : `${step.from} ใบขึ้นไป`}</span>
                <strong>{formatBaht(step.price)}</strong>
                <small>บาท</small>
              </li>
            )
          })}
        </ol>
      </div>
    )
  }
}

function PriceRow(handle: Handle<{ label: string; prices: number[]; unit?: string }>) {
  return () => (
    <tr>
      <th scope="row">{handle.props.label}</th>
      {handle.props.prices.map((price, index) => (
        <td key={index}>
          {formatBaht(price)}
          {handle.props.unit && <small> {handle.props.unit}</small>}
        </td>
      ))}
    </tr>
  )
}
