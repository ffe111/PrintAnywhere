import type { Handle } from 'remix/component'

import { formatBaht, type PriceTable } from '../shared/pricing.ts'
import { SHOP } from '../shared/shop.ts'
import { Document } from './document.tsx'
import { OrderDock } from './public/order-dock.tsx'
import { OrderFlow } from './public/order-flow.tsx'
import { PriceCalculator } from './public/price-calculator.tsx'
import { RiderLogo } from './public/rider-logo.tsx'
import { StreetHero } from './public/street-hero.tsx'
import { ChatButton, SiteHeader, telHref } from './site-header.tsx'

export function HomePage(handle: Handle<{ prices: PriceTable; now: Date }>) {
  return () => {
    let { prices } = handle.props
    let now = handle.props.now.toISOString()
    return (
      <Document
        title={`สั่งปริ้นเอกสารออนไลน์ เปิด 24 ชม. | ${SHOP.name}`}
        head={
          <>
            <meta
              name="description"
              content="ร้านปริ้นที่ไม่ปิด ส่งไฟล์ เช็คราคา และสั่งปริ้นออนไลน์ได้ทุกเวลา รับที่ร้านซอยพหลโยธิน 40 หรือให้ไรเดอร์ไปส่ง"
            />
            <link rel="stylesheet" href="/customer.css" />
            <link rel="stylesheet" href="/home.css" />
            <link rel="stylesheet" href="/order.css" />
          </>
        }
      >
        <SiteHeader showRates />
        <main>
          <StreetHero now={now} />
          <section class="calculator-section" id="calculator" aria-labelledby="calculator-title">
            <PriceCalculator prices={prices} now={now} />
          </section>
          <section class="rates" id="rates" aria-labelledby="rates-title">
            <Rates prices={prices} />
          </section>
          <section class="visit" aria-labelledby="visit-title">
            <div>
              <h2 id="visit-title">ไฟเปิดอยู่ แวะมาได้ทุกเวลา</h2>
              <p>{SHOP.fullAddress}</p>
              <div class="visit-links">
                <a class="button primary" href={SHOP.mapUrl} target="_blank" rel="noreferrer">
                  เปิดใน Google Maps
                </a>
                {SHOP.phones.map((phone) => (
                  <a key={phone} class="button" href={telHref(phone)}>
                    โทร. {phone}
                  </a>
                ))}
              </div>
            </div>
            <ul>
              <li>
                <b>มารับเอง</b>
                เปิด 24 ชม. ทุกวัน
              </li>
              <li>
                <b class="riders">
                  <RiderLogo app="lineman" /> หรือ <RiderLogo app="grab" />
                </b>
                เรียกเองก็ได้ หรือให้ร้านเรียกให้ ค่าส่งแยกต่างหาก
              </li>
            </ul>
          </section>
        </main>
        <OrderFlow prices={prices} />
        <ChatButton />
        <OrderDock watch="hero-actions" />
      </Document>
    )
  }
}

/** ราคาที่ตัวคำนวณไม่ได้บอก โปรโมชัน A4 อยู่ใต้แถบลากแล้ว */
function Rates(handle: Handle<{ prices: PriceTable }>) {
  return () => {
    let { rates, nightMinimum } = handle.props.prices
    let printing = (paper: 'a4' | 'a5') => [
      rates[`${paper}-bw-single`],
      rates[`${paper}-bw-double`],
      rates[`${paper}-color-single`],
      rates[`${paper}-color-double`],
    ]

    return (
      <>
        <div>
          <h2 id="rates-title">ราคาอื่นๆ ของร้าน</h2>
          <p>
            ราคา หรือกระดาษประเภทอื่น ๆ ให้สั่งผ่านทาง
            <a href={SHOP.lineUrl} target="_blank" rel="noreferrer">
              แชทไลน์
            </a>
          </p>
          <p class="notice">21:00-7:00 น. รับงานขั้นต่ำ {formatBaht(nightMinimum)} บาท</p>
        </div>
        <div>
          <details name="rates">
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
            <summary>ปริ้นรูปและเคลือบ</summary>
            <table>
              <tbody>
                <PriceRow label="รูป 4R (4x6 นิ้ว) 180 แกรม" prices={[rates['photo-4r']]} unit="บาท" />
                <PriceRow label="รูป A4 180 แกรม" prices={[rates['photo-a4']]} unit="บาท" />
                <PriceRow label="เคลือบ A4" prices={[20]} unit="บาท" />
                <PriceRow label="เคลือบ A5" prices={[15]} unit="บาท" />
                <PriceRow label="เคลือบบัตร" prices={[10]} unit="บาท" />
              </tbody>
            </table>
          </details>
        </div>
      </>
    )
  }
}

function PriceRow(handle: Handle<{ label: string; prices: number[]; unit?: string }>) {
  return () => (
    <tr>
      <th scope="row">{handle.props.label}</th>
      {handle.props.prices.map((price, index) => (
        <td key={index}>
          {formatBaht(price)} {handle.props.unit}
        </td>
      ))}
    </tr>
  )
}
