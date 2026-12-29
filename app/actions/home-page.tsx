import { unsafeHTML, type Handle, type RemixNode } from 'remix/component'

import { idPhotoSize, PAPER_LABELS } from '../shared/order.ts'
import { formatBaht, ID_PHOTOS, photocopyRates, type PriceTable } from '../shared/pricing.ts'
import { SHOP } from '../shared/shop.ts'
import { Document } from './document.tsx'
import { OrderDock } from './public/order-dock.tsx'
import { OrderFlow } from './public/order-flow.tsx'
import { PriceCalculator } from './public/price-calculator.tsx'
import { RiderLogo } from './public/rider-logo.tsx'
import { StreetHero } from './public/street-hero.tsx'
import { ChatButton, SiteHeader, telHref } from './site-header.tsx'

const TITLE = `ร้านปริ้น 24 ชม. พหลโยธิน 40 สั่งปริ้นออนไลน์ | ${SHOP.name}`
const DESCRIPTION =
  'ร้านปริ้นและถ่ายเอกสารเปิด 24 ชม. ซอยพหลโยธิน 40 เสนานิคม จตุจักร ส่งไฟล์ เช็คราคา สั่งปริ้นออนไลน์ รับที่ร้านหรือให้ไรเดอร์ไปส่ง'
const PAGE_URL = `${SHOP.siteUrl}/`
const SHARE_IMAGE = `${SHOP.siteUrl}/og.jpg`

/** ข้อมูลร้านให้เครื่องมือค้นหาอ่าน */
const BUSINESS_JSON = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'LocalBusiness',
  '@id': `${PAGE_URL}#shop`,
  name: SHOP.name,
  description: DESCRIPTION,
  url: PAGE_URL,
  image: SHARE_IMAGE,
  logo: `${SHOP.siteUrl}/logo.png`,
  telephone: SHOP.phones.map((phone) => `+66${phone.replaceAll('-', '').slice(1)}`),
  address: {
    '@type': 'PostalAddress',
    streetAddress: SHOP.streetAddress,
    addressLocality: 'เขตจตุจักร',
    addressRegion: 'กรุงเทพมหานคร',
    postalCode: '10900',
    addressCountry: 'TH',
  },
  hasMap: SHOP.mapUrl,
  openingHoursSpecification: {
    '@type': 'OpeningHoursSpecification',
    dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    opens: '00:00',
    closes: '23:59',
  },
})

export function HomePage(handle: Handle<{ prices: PriceTable; now: Date }>) {
  return () => {
    let { prices } = handle.props
    let now = handle.props.now.toISOString()
    return (
      <Document
        title={TITLE}
        head={
          <>
            <meta name="description" content={DESCRIPTION} />
            <link rel="canonical" href={PAGE_URL} />
            <meta name="theme-color" content="#17181a" />
            <meta property="og:type" content="website" />
            <meta property="og:locale" content="th_TH" />
            <meta property="og:site_name" content={SHOP.name} />
            <meta property="og:title" content={TITLE} />
            <meta property="og:description" content={DESCRIPTION} />
            <meta property="og:url" content={PAGE_URL} />
            <meta property="og:image" content={SHARE_IMAGE} />
            <meta property="og:image:width" content="1200" />
            <meta property="og:image:height" content="630" />
            <meta name="twitter:card" content="summary_large_image" />
            <script type="application/ld+json" innerHTML={unsafeHTML(BUSINESS_JSON)} />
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
    let { prices } = handle.props
    let { rates, nightMinimum } = prices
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
          <details name="rates" open>
            <summary>ถ่ายเอกสาร</summary>
            <SheetRates>
              <PriceRow label="ถ่าย A4" prices={photocopyRates('a4', prices)} />
              <PriceRow label="ถ่าย A5" prices={photocopyRates('a5', prices)} />
            </SheetRates>
            <small>มีแค่ไฟล์ก็สั่งได้ ร้านปริ้นต้นฉบับ 1 แผ่นแล้วถ่ายที่เหลือให้</small>
          </details>
          <details name="rates">
            <summary>ปริ้นเอกสาร</summary>
            <SheetRates>
              <PriceRow label="ปริ้น A4" prices={printing('a4')} />
              <PriceRow label="ปริ้น A5" prices={printing('a5')} />
            </SheetRates>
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
                {ID_PHOTOS.map((id) => (
                  <PriceRow
                    key={id}
                    label={`${PAPER_LABELS[id].replace('รูปติดบัตร ', '')} (${idPhotoSize(id)})`}
                    prices={[rates[`${id}-6`], rates[`${id}-12`], rates[`${id}-next`]]}
                  />
                ))}
              </tbody>
            </table>
          </details>
          <details name="rates">
            <summary>ปริ้นรูปและเคลือบ</summary>
            <table>
              <tbody>
                <PriceRow label="รูป 4R (4x6 นิ้ว) 180 แกรม" prices={[rates['photo-4r']]} unit="บาท" />
                <PriceRow label="รูป A4 180 แกรม" prices={[rates['photo-a4']]} unit="บาท" />
                <PriceRow label="เคลือบ A4" prices={[rates['laminate-a4']]} unit="บาท" />
                <PriceRow label="เคลือบ A5" prices={[rates['laminate-a5']]} unit="บาท" />
                <PriceRow label="เคลือบบัตร (ที่ร้าน)" prices={[rates['laminate-card']]} unit="บาท" />
              </tbody>
            </table>
          </details>
        </div>
      </>
    )
  }
}

/** ตารางราคาต่อแผ่น แยกสีและจำนวนด้าน */
function SheetRates(handle: Handle<{ children: RemixNode }>) {
  return () => (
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
      <tbody>{handle.props.children}</tbody>
    </table>
  )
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
