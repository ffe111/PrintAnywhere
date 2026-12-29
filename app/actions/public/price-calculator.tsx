import { clientEntry, on, ref, type Handle } from 'remix/component'

import { idPhotoSize, MAX_COPIES, MAX_ID_PHOTOS, PAPER_LABELS } from '../../shared/order.ts'
import {
  formatBaht,
  ID_PHOTOS,
  quote,
  toIdPhotoCount,
  type Color,
  type IdPhoto,
  type Paper,
  type PriceTable,
  type PrintJob,
} from '../../shared/pricing.ts'
import { isPhoto } from '../../shared/sheets.ts'
import { SHOP } from '../../shared/shop.ts'
import { Krud } from './krud.tsx'
import { OrderButton } from './order-button.tsx'
import { printChoice } from './print-choice.ts'
import { QuoteTable, ReceiptHead } from './receipt.tsx'
import { playFeed } from './sound.ts'

const MAX_SHEETS = 9999
/** แถบลากไปได้ถึงเท่านี้ มากกว่านี้ให้พิมพ์ตัวเลข */
const SLIDER_MAX = 150
const PAPERS: Paper[] = ['a4', 'a5', 'photo-4r', 'photo-a4']
const COPY_PAPERS: Paper[] = ['a4', 'a5']

export const PriceCalculator = clientEntry(
  import.meta.url,
  function PriceCalculator(handle: Handle<{ prices: PriceTable; now: string }>) {
    let sheets: number | null = 24
    let paper: Paper = 'a4'
    let color: Color = 'bw'
    let sides: 1 | 2 = 1
    let service: 'print' | 'copy' | 'id' = 'print'
    let copyPaper: Paper = 'a4'
    let idSize: IdPhoto = 'id-1'
    /** มีแค่ไฟล์ ร้านต้องปริ้นต้นฉบับ 1 แผ่นก่อนถ่าย */
    let needsOriginal = true
    let lastSoundAt = sheets
    // เริ่มจากเวลาของเซิร์ฟเวอร์ เพื่อให้ผลตรงกับ HTML ที่ส่งมา
    let now = new Date(handle.props.now)
    let sheetsInput: HTMLInputElement

    function refresh() {
      now = new Date()
      Object.assign(printChoice, {
        paper: { print: paper, copy: copyPaper, id: idSize }[service],
        color,
        sides,
        copies: service === 'id' ? Math.min(MAX_ID_PHOTOS, toIdPhotoCount(sheets ?? 1)) : 1,
        photocopies:
          service === 'copy' && needsOriginal ? Math.min(MAX_COPIES, (sheets ?? 1) - 1) : 0,
      })
      handle.update()
    }

    return () => {
      let { prices } = handle.props
      let copying = service === 'copy'
      let idPhoto = service === 'id'
      let photo = idPhoto || (!copying && isPhoto(paper))
      let unit = idPhoto ? 'รูป' : 'แผ่น'
      let tiers =
        service === 'print' && paper === 'a4' && sides === 1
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
                // ช่องต้นฉบับเพิ่งแสดง ยังไม่อยู่ใน FormData ใช้ค่าเดิมไปก่อน
                if (service === 'copy') needsOriginal = data.has('needsOriginal')
                service = data.get('service') as typeof service
                paper = (data.get('paper') as Paper | null) ?? paper
                copyPaper = (data.get('copyPaper') as Paper | null) ?? copyPaper
                idSize = (data.get('idSize') as IdPhoto | null) ?? idSize
                // ตัวเลือกที่ถูกซ่อนไม่อยู่ใน FormData จึงเก็บค่าเดิมไว้
                color = (data.get('color') as Color | null) ?? color
                if (data.has('sides')) sides = data.get('sides') === '2' ? 2 : 1
                refresh()
              }),
            ]}
          >
            <h2 id="calculator-title">กี่แผ่น เท่าไร ลากดูเลย</h2>
            <label class="sheet-count">
              <span class="visually-hidden">จำนวน{unit}</span>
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
              <span aria-hidden="true">{unit}</span>
            </label>
            {sheets === null && (
              <p id="sheets-error" class="form-error">
                ใส่จำนวนเต็ม 1-{formatBaht(MAX_SHEETS)} {unit}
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
              <p class="flat-rate">
                {idPhoto
                  ? describeIdPhotos()
                  : copying
                    ? 'ถ่ายเอกสารราคาเดียวทุกจำนวน'
                    : 'งานแบบนี้ราคาเดียวทุกจำนวน'}
              </p>
            )}

            <div class="choices">
              <fieldset class="full">
                <legend>งาน</legend>
                <label class="choice">
                  <input type="radio" name="service" value="print" defaultChecked />
                  <span>ปริ้น</span>
                </label>
                <label class="choice">
                  <input type="radio" name="service" value="copy" />
                  <span>ถ่ายเอกสาร</span>
                </label>
                <label class="choice">
                  <input type="radio" name="service" value="id" />
                  <span>รูปติดบัตร</span>
                </label>
              </fieldset>
              <fieldset class="full" hidden={!idPhoto} disabled={!idPhoto}>
                <legend>ขนาดรูป {idPhotoSize(idSize)}</legend>
                {ID_PHOTOS.map((id) => (
                  <label key={id} class="choice">
                    <input type="radio" name="idSize" value={id} defaultChecked={id === 'id-1'} />
                    <span>{PAPER_LABELS[id].replace('รูปติดบัตร ', '')}</span>
                  </label>
                ))}
              </fieldset>
              <fieldset class="full" hidden={!copying} disabled={!copying}>
                <legend>กระดาษ</legend>
                {COPY_PAPERS.map((id) => (
                  <label key={id} class="choice">
                    <input type="radio" name="copyPaper" value={id} defaultChecked={id === 'a4'} />
                    <span>{PAPER_LABELS[id]}</span>
                  </label>
                ))}
              </fieldset>
              <fieldset class="full" aria-label="ต้นฉบับ" hidden={!copying} disabled={!copying}>
                <label class="original">
                  <input type="checkbox" name="needsOriginal" defaultChecked />
                  มีแค่ไฟล์ ให้ร้านปริ้นต้นฉบับ 1 แผ่น
                </label>
              </fieldset>
              <fieldset
                class="full"
                hidden={service !== 'print'}
                disabled={service !== 'print'}
              >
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
                <legend>{copying ? 'ด้าน' : 'การพิมพ์'}</legend>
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
            {copying && !needsOriginal ? (
              <span class="order-launch">
                <a class="go" href={SHOP.mapUrl} target="_blank" rel="noreferrer">
                  นำต้นฉบับมาที่ร้าน
                </a>
              </span>
            ) : (
              <OrderButton stamp />
            )}
          </div>
        </>
      )

      /** ร้านขายครึ่งโหลหรือเต็มโหล จำนวนที่ลากได้จึงปัดขึ้น */
      function describeIdPhotos() {
        let { rates } = prices
        let count = toIdPhotoCount(sheets ?? 1)
        return (
          <>
            6 รูป {formatBaht(rates[`${idSize}-6`])} · 12 รูป {formatBaht(rates[`${idSize}-12`])}{' '}
            · โหลถัดไป +{formatBaht(rates[`${idSize}-next`])} บาท
            {sheets !== null && count !== sheets && <b> คิดเป็น {formatBaht(count)} รูป</b>}
          </>
        )
      }

      function renderResult() {
        if (sheets === null) return <p class="receipt-message">ใส่จำนวนเพื่อดูราคา</p>

        let printSides: 1 | 2 = photo ? 1 : sides
        let pageCount = sheets * printSides
        let job: PrintJob = {
          pageRange: `1-${pageCount}`,
          pageCount,
          paper,
          color,
          sides: printSides,
          copies: 1,
        }
        if (copying) {
          let originals = needsOriginal ? 1 : 0
          job = {
            ...job,
            pageCount: printSides,
            paper: copyPaper,
            copies: originals,
            photocopies: sheets - originals,
          }
        }
        if (idPhoto) {
          job = {
            ...job,
            pageCount: 1,
            paper: idSize,
            color: 'color',
            copies: toIdPhotoCount(sheets),
          }
        }
        let result = quote([job], prices, now)
        return <QuoteTable quote={result} nightMinimum={prices.nightMinimum} />
      }
    }
  },
)
