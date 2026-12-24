import { clientEntry, on, ref, type Handle } from 'remix/component'

import { PAPER_LABELS } from '../../shared/order.ts'
import {
  formatBaht,
  quote,
  type Color,
  type Paper,
  type PriceTable,
} from '../../shared/pricing.ts'
import { isPhoto } from '../../shared/sheets.ts'
import { Krud } from './krud.tsx'
import { OrderButton } from './order-button.tsx'
import { printChoice } from './print-choice.ts'
import { QuoteTable, ReceiptHead } from './receipt.tsx'
import { playFeed } from './sound.ts'

const MAX_SHEETS = 9999
/** แถบลากไปได้ถึงเท่านี้ มากกว่านี้ให้พิมพ์ตัวเลข */
const SLIDER_MAX = 150
const PAPERS: Paper[] = ['a4', 'a5', 'photo-4r', 'photo-a4']

export const PriceCalculator = clientEntry(
  import.meta.url,
  function PriceCalculator(handle: Handle<{ prices: PriceTable; now: string }>) {
    let sheets: number | null = 24
    let paper: Paper = 'a4'
    let color: Color = 'bw'
    let sides: 1 | 2 = 1
    let lastSoundAt = sheets
    // เริ่มจากเวลาของเซิร์ฟเวอร์ เพื่อให้ผลตรงกับ HTML ที่ส่งมา
    let now = new Date(handle.props.now)
    let sheetsInput: HTMLInputElement

    function refresh() {
      now = new Date()
      handle.update()
    }

    return () => {
      let { prices } = handle.props
      let photo = isPhoto(paper)
      let tiers =
        paper === 'a4' && sides === 1
          ? [{ from: 1, price: prices.rates[`a4-${color}-single`] }, ...prices.a4Bulk[color]]
          : null
      let currentTier = tiers?.findLast((tier) => (sheets ?? 0) >= tier.from)
      let position = (count: number) => (Math.min(SLIDER_MAX, count) - 1) / (SLIDER_MAX - 1)

      return (
        <>
          <form
            class="calculator"
            mix={[
              on('submit', (event) => event.preventDefault()),
              on('change', (event) => {
                let data = new FormData(event.currentTarget)
                paper = data.get('paper') as Paper
                // ตัวเลือกที่ถูกซ่อนไม่อยู่ใน FormData จึงเก็บค่าเดิมไว้
                color = (data.get('color') as Color | null) ?? color
                if (data.has('sides')) sides = data.get('sides') === '2' ? 2 : 1
                Object.assign(printChoice, { paper, color, sides })
                refresh()
              }),
            ]}
          >
            <h2 id="calculator-title">กี่แผ่น เท่าไร ลากดูเลย</h2>
            <label class="sheet-count">
              <span class="visually-hidden">จำนวนแผ่น</span>
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max={MAX_SHEETS}
                step="1"
                defaultValue="24"
                aria-invalid={sheets === null ? 'true' : undefined}
                aria-describedby={sheets === null ? 'sheets-error' : undefined}
                mix={[
                  ref((node) => {
                    sheetsInput = node as HTMLInputElement
                  }),
                  on('input', (event) => {
                    let typed = Number(event.currentTarget.value)
                    sheets =
                      Number.isInteger(typed) && typed >= 1 && typed <= MAX_SHEETS ? typed : null
                    refresh()
                  }),
                ]}
              />
              <span aria-hidden="true">แผ่น</span>
            </label>
            {sheets === null && (
              <p id="sheets-error" class="form-error">
                ใส่จำนวนเต็ม 1-{formatBaht(MAX_SHEETS)} แผ่น
              </p>
            )}

            <Krud percent={position(sheets ?? 1) * 100}>
              <input
                type="range"
                aria-label="ลากเลือกจำนวน"
                min="1"
                max={SLIDER_MAX}
                value={String(Math.min(SLIDER_MAX, sheets ?? 1))}
                mix={on('input', (event) => {
                  sheets = Number(event.currentTarget.value)
                  sheetsInput.value = String(sheets)
                  if (Math.abs(sheets - lastSoundAt) > 3) {
                    lastSoundAt = sheets
                    playFeed(sheets / SLIDER_MAX)
                  }
                  refresh()
                })}
              />
            </Krud>

            {tiers ? (
              <ul class="tiers" aria-label="ราคาต่อแผ่นตามจำนวน">
                {tiers
                  .filter((tier) => tier.from < SLIDER_MAX)
                  .map((tier, index) => (
                    <li
                      key={tier.from}
                      class={tier === currentTier ? 'current' : undefined}
                      style={{ left: `${position(tier.from) * 100}%` }}
                    >
                      <b>{formatBaht(tier.price)} บาท</b>
                      {tier.from} ใบ{index > 0 && '+'}
                    </li>
                  ))}
              </ul>
            ) : (
              <p class="flat-rate">งานแบบนี้ราคาเดียวทุกจำนวน</p>
            )}

            <div class="choices">
              <fieldset class="full">
                <legend>กระดาษ</legend>
                {PAPERS.map((id) => (
                  <label key={id} class="choice">
                    <input type="radio" name="paper" value={id} defaultChecked={id === 'a4'} />
                    <span>{PAPER_LABELS[id]}</span>
                  </label>
                ))}
              </fieldset>
              <fieldset hidden={photo} disabled={photo}>
                <legend>สี</legend>
                <label class="choice">
                  <input type="radio" name="color" value="bw" defaultChecked />
                  <span>ขาวดำ</span>
                </label>
                <label class="choice">
                  <input type="radio" name="color" value="color" />
                  <span>สี</span>
                </label>
              </fieldset>
              <fieldset hidden={photo} disabled={photo}>
                <legend>การพิมพ์</legend>
                <label class="choice">
                  <input type="radio" name="sides" value="1" defaultChecked />
                  <span>หน้าเดียว</span>
                </label>
                <label class="choice">
                  <input type="radio" name="sides" value="2" />
                  <span>หน้า-หลัง</span>
                </label>
              </fieldset>
            </div>
          </form>

          <div class="printer">
            <div class="printer-slot" />
            <div class="printer-out">
              <div class="receipt" role="status" aria-label="ราคาประเมิน">
                <ReceiptHead kind="ใบประเมินราคา" />
                {renderResult()}
              </div>
            </div>
            <OrderButton stamp />
          </div>
        </>
      )

      function renderResult() {
        if (sheets === null) return <p class="receipt-message">ใส่จำนวนแผ่นเพื่อดูราคา</p>

        let printSides: 1 | 2 = photo ? 1 : sides
        let pageCount = sheets * printSides
        let result = quote(
          [{ pageRange: `1-${pageCount}`, pageCount, paper, color, sides: printSides, copies: 1 }],
          prices,
          now,
        )
        return <QuoteTable quote={result} nightMinimum={prices.nightMinimum} />
      }
    }
  },
)
