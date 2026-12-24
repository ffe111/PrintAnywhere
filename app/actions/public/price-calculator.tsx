import { clientEntry, on, ref, type Handle } from 'remix/component'

import {
  formatBaht,
  quote,
  RATE_LABELS,
  type Color,
  type Paper,
  type PriceTable,
} from '../../shared/pricing.ts'
import { SHOP } from '../../shared/shop.ts'

const MAX_SHEETS = 9999

const PAPERS: { id: Paper | 'other'; name: string; detail: string }[] = [
  { id: 'a4', name: 'A4', detail: '80 แกรม' },
  { id: 'a5', name: 'A5', detail: '80 แกรม' },
  { id: 'photo-4r', name: 'โฟโต้ 4R', detail: '4x6 นิ้ว' },
  { id: 'photo-a4', name: 'โฟโต้ A4', detail: '180 แกรม' },
  { id: 'other', name: 'อื่นๆ', detail: 'ถามร้าน' },
]

export const PriceCalculator = clientEntry(
  import.meta.url,
  function PriceCalculator(handle: Handle<{ prices: PriceTable; now: string }>) {
    let sheets: number | null = 10
    let paper: Paper | 'other' = 'a4'
    let color: Color = 'bw'
    let sides: 1 | 2 = 1
    // เริ่มจากเวลาของเซิร์ฟเวอร์ เพื่อให้ผลตรงกับ HTML ที่ส่งมา
    let now = new Date(handle.props.now)
    let sheetsInput: HTMLInputElement

    function setSheets(value: number) {
      sheets = Math.min(MAX_SHEETS, Math.max(1, value))
      sheetsInput.value = String(sheets)
      now = new Date()
      handle.update()
    }

    return () => {
      let isPhoto = paper === 'photo-4r' || paper === 'photo-a4'
      let hasOptions = paper === 'a4' || paper === 'a5'

      return (
        <>
          <form
            class="calculator"
            mix={[
              on('submit', (event) => event.preventDefault()),
              on('input', (event) => {
                let data = new FormData(event.currentTarget)
                let typed = Number(data.get('sheets'))
                sheets =
                  Number.isInteger(typed) && typed >= 1 && typed <= MAX_SHEETS ? typed : null
                paper = data.get('paper') as Paper | 'other'
                // ตัวเลือกที่ถูกซ่อนไม่อยู่ใน FormData จึงเก็บค่าเดิมไว้
                color = (data.get('color') as Color | null) ?? color
                if (data.has('sides')) sides = data.get('sides') === '2' ? 2 : 1
                now = new Date()
                handle.update()
              }),
            ]}
          >
            <h1 id="estimate-title">ปริ้นกี่แผ่น ราคาเท่าไร เช็คได้เลย</h1>

            <div class="field">
              <label for="sheets">จำนวนแผ่น</label>
              <div class="stepper">
                <button
                  type="button"
                  aria-label="ลด 1 แผ่น"
                  mix={on('click', () => setSheets((sheets ?? 1) - 1))}
                >
                  −
                </button>
                <input
                  id="sheets"
                  name="sheets"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max={MAX_SHEETS}
                  step="1"
                  defaultValue="10"
                  aria-invalid={sheets === null ? 'true' : undefined}
                  aria-describedby={sheets === null ? 'sheets-error' : undefined}
                  mix={ref((node) => {
                    sheetsInput = node as HTMLInputElement
                  })}
                />
                <button
                  type="button"
                  aria-label="เพิ่ม 1 แผ่น"
                  mix={on('click', () => setSheets((sheets ?? 0) + 1))}
                >
                  +
                </button>
              </div>
              {sheets === null && (
                <p id="sheets-error" class="field-error">
                  ใส่จำนวนเต็ม 1-{formatBaht(MAX_SHEETS)} แผ่น
                </p>
              )}
            </div>

            <fieldset class="papers">
              <legend>กระดาษ</legend>
              {PAPERS.map(({ id, name, detail }) => (
                <label key={id}>
                  <input type="radio" name="paper" value={id} defaultChecked={id === 'a4'} />
                  <span>
                    {name}
                    <small>{detail}</small>
                  </span>
                </label>
              ))}
            </fieldset>

            <div class="options" hidden={!hasOptions}>
              <fieldset disabled={!hasOptions}>
                <legend>สี</legend>
                <label>
                  <input type="radio" name="color" value="bw" defaultChecked />
                  <span>ขาวดำ</span>
                </label>
                <label>
                  <input type="radio" name="color" value="color" />
                  <span>สี</span>
                </label>
              </fieldset>
              <fieldset disabled={!hasOptions}>
                <legend>การพิมพ์</legend>
                <label>
                  <input type="radio" name="sides" value="1" defaultChecked />
                  <span>หน้าเดียว</span>
                </label>
                <label>
                  <input type="radio" name="sides" value="2" />
                  <span>หน้า-หลัง</span>
                </label>
              </fieldset>
            </div>
          </form>

          <div class="printer">
            <div class="receipt" role="status" aria-label="ราคาประเมิน">
              <img src="/logo.png" alt="" width={72} height={72} />
              <strong>{SHOP.name}</strong>
              <span class="receipt-address">
                {SHOP.address}
                <br />
                โทร. {SHOP.phones[0]}
              </span>
              <span class="receipt-kind">ใบประเมินราคา</span>
              {renderResult()}
            </div>
          </div>
        </>
      )

      function renderResult() {
        if (paper === 'other') {
          return (
            <div class="receipt-message">
              <p>กระดาษแบบอื่น ร้านตีราคาให้ทาง LINE</p>
              <a class="button primary" href={SHOP.lineUrl} target="_blank" rel="noreferrer">
                ถามราคาทาง LINE
              </a>
            </div>
          )
        }
        if (sheets === null) {
          return <p class="receipt-message">ใส่จำนวนแผ่นเพื่อดูราคา</p>
        }

        let printSides: 1 | 2 = isPhoto ? 1 : sides
        let pageCount = sheets * printSides
        let result = quote(
          [{ pageRange: `1-${pageCount}`, pageCount, paper, color, sides: printSides, copies: 1 }],
          handle.props.prices,
          now,
        )
        return (
          <table>
            <tbody>
              {result.lines.map((line) => (
                <tr key={line.rate}>
                  <th scope="row">
                    {RATE_LABELS[line.rate]}
                    <small>
                      {formatBaht(line.sheets)} แผ่น x {formatBaht(line.unitPrice)} บาท
                    </small>
                  </th>
                  <td>{formatBaht(line.amount)}</td>
                </tr>
              ))}
              {result.minimumTopUp > 0 && (
                <tr>
                  <th scope="row">
                    ปรับเป็นขั้นต่ำ {formatBaht(handle.props.prices.nightMinimum)} บาท
                    <small>ช่วง 21:00-7:00 น.</small>
                  </th>
                  <td>{formatBaht(result.minimumTopUp)}</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">รวม</th>
                <td>{formatBaht(result.total)} บาท</td>
              </tr>
              <tr class="receipt-note">
                <td colSpan={2}>ยังไม่รวมค่าส่ง</td>
              </tr>
            </tfoot>
          </table>
        )
      }
    }
  },
)
