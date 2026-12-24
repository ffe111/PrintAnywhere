import type { Handle } from 'remix/component'

import { formatBaht, type PriceTable, type RateKey } from '../shared/pricing.ts'
import { SHOP } from '../shared/shop.ts'
import { Document } from './document.tsx'
import { OrderButton } from './public/order-button.tsx'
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
          </>
        }
      >
        <header class="site-header">
          <img src="/logo.png" alt="" width={48} height={48} />
          <div>
            <strong>{SHOP.name}</strong>
            <span>{SHOP.address} · เปิด 24 ชม.</span>
          </div>
          <a href="#rates">ดูเรทราคา</a>
        </header>

        <main>
          <section class="estimate" aria-labelledby="estimate-title">
            <PriceCalculator prices={prices} now={now.toISOString()} />
          </section>

          <section class="order" aria-labelledby="order-title">
            <h2 id="order-title">มีไฟล์พร้อมแล้วใช่ไหม</h2>
            <p>ส่งไฟล์ เลือกกระดาษ แล้วรับที่ร้านหรือให้ LINE MAN หรือ Grab ไปส่ง</p>
            <OrderButton />
          </section>

          <section class="rates" id="rates" aria-labelledby="rates-title">
            <h2 id="rates-title">เรทราคาของร้าน</h2>
            <RateSheets prices={prices} />
          </section>
        </main>

        <footer class="site-footer">
          <strong>{SHOP.name}</strong>
          <span>{SHOP.address}</span>
          <span>
            โทร.{' '}
            {SHOP.phones.map((phone, index) => (
              <span key={phone}>
                {index > 0 && ', '}
                <a href={`tel:${phone.replaceAll('-', '')}`}>{phone}</a>
              </span>
            ))}
          </span>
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

type Row = [label: string, price: string]

/** เรทราคาตามภาพ 3-6 ของร้าน ราคางานปริ้นมาจากตารางที่แอดมินแก้ได้ */
function RateSheets(handle: Handle<{ prices: PriceTable }>) {
  return () => {
    let { rates, a4Bulk, nightMinimum } = handle.props.prices
    let perSheet = (label: string, rate: RateKey): Row => [label, `${formatBaht(rates[rate])} บาท`]
    let printing = (paper: 'a4' | 'a5'): Row[] => [
      perSheet('ขาวดำ', `${paper}-bw-single`),
      perSheet('ขาวดำ หน้า-หลัง', `${paper}-bw-double`),
      perSheet('สี', `${paper}-color-single`),
      perSheet('สี หน้า-หลัง', `${paper}-color-double`),
    ]
    let bulk = (tiers: PriceTable['a4Bulk']['bw']) =>
      tiers.map((tier, index): Row => {
        let next = tiers[index + 1]
        let range = next ? `${tier.from}-${next.from - 1} ใบ` : `${tier.from} ใบขึ้นไป`
        return [range, `${formatBaht(tier.price)} บาท`]
      })

    return (
      <div class="sheets">
        <article class="sheet">
          <RateTable title="ปริ้นเอกสาร A4" rows={printing('a4')} />
          <RateTable
            title="ปริ้นรูปภาพ"
            rows={[
              perSheet('4R (4x6 นิ้ว) 180 แกรม', 'photo-4r'),
              perSheet('A4 180 แกรม', 'photo-a4'),
            ]}
          />
          <RateTable
            title="ถ่ายเอกสาร A4 (ที่ร้าน)"
            rows={[
              ['ขาวดำ', '2 บาท'],
              ['ขาวดำ หน้า-หลัง', '3 บาท'],
              ['สี', '5 บาท'],
              ['สี หน้า-หลัง', '7 บาท'],
            ]}
          />
          <p>ราคาต่อแผ่น</p>
        </article>

        <article class="sheet">
          <RateTable title="ปริ้นเอกสาร A5" rows={printing('a5')} />
          <RateTable
            title="เคลือบกระดาษ"
            rows={[
              ['A4', '20 บาท'],
              ['A5', '15 บาท'],
              ['บัตร', '10 บาท'],
            ]}
          />
          <p>ราคาต่อแผ่น งานเคลือบและกระดาษอื่นๆ สั่งทาง LINE</p>
          <p class="notice">
            21:00-7:00 น. รับงานขั้นต่ำ {formatBaht(nightMinimum)} บาท
          </p>
        </article>

        <article class="sheet promo">
          <h3>ยิ่งปริ้นเยอะยิ่งถูก</h3>
          <RateTable title="A4 ขาวดำ" rows={bulk(a4Bulk.bw)} />
          <RateTable title="A4 สี" rows={bulk(a4Bulk.color)} />
          <p>ราคาต่อแผ่น สำหรับงานหน้าเดียว นับรวมทุกไฟล์ในออเดอร์</p>
        </article>

        <article class="sheet">
          <h3>รูปติดบัตร</h3>
          <RateTable
            title="1 นิ้ว"
            rows={[
              ['6 รูป', '70 บาท'],
              ['12 รูป', '90 บาท'],
              ['โหลถัดไป', '+60 บาท'],
            ]}
          />
          <RateTable
            title="1.5 นิ้ว"
            rows={[
              ['6 รูป', '90 บาท'],
              ['12 รูป', '110 บาท'],
              ['โหลถัดไป', '+80 บาท'],
            ]}
          />
          <RateTable
            title="2 นิ้ว"
            rows={[
              ['6 รูป', '110 บาท'],
              ['12 รูป', '130 บาท'],
              ['โหลถัดไป', '+90 บาท'],
            ]}
          />
          <p>สั่งรูปติดบัตรทาง LINE</p>
        </article>
      </div>
    )
  }
}

function RateTable(handle: Handle<{ title: string; rows: Row[] }>) {
  return () => (
    <table>
      <caption>{handle.props.title}</caption>
      <tbody>
        {handle.props.rows.map(([label, price]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{price}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
