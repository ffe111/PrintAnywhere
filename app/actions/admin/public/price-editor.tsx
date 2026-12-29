import { clientEntry, on, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { RATE_KEYS, RATE_LABELS, type PriceTable, type RateKey } from '../../../shared/pricing.ts'
import { ApiError, callApi } from '../../public/api.ts'

const GROUPS: { title: string; note?: string; has: (rate: RateKey) => boolean }[] = [
  { title: 'ปริ้น (บาท/แผ่น)', has: (rate) => /^(a4|a5|photo)-/.test(rate) },
  { title: 'ถ่ายเอกสาร A4 (บาท/แผ่น)', has: (rate) => rate.startsWith('copy-a4-') },
  {
    title: 'ถ่ายเอกสาร A5 (บาท/แผ่น)',
    note: 'หน้าสั่งพิมพ์จะแนะนำให้ถ่าย A5 เมื่อราคาถูกกว่าปริ้น A5',
    has: (rate) => rate.startsWith('copy-a5-'),
  },
  { title: 'รูปติดบัตร (บาท)', has: (rate) => rate.startsWith('id-') },
  { title: 'เคลือบ (บาท/แผ่น)', has: (rate) => rate.startsWith('laminate-') },
]

export const PriceEditor = clientEntry(
  import.meta.url,
  function PriceEditor(handle: Handle<{ initialPrices: PriceTable }>) {
    let prices = handle.props.initialPrices
    let saving = false
    let message: { text: string; error?: boolean } | null = null

    return () => (
      <main class="prices">
        <form
          mix={[
            on('input', () => {
              if (!message) return
              message = null
              handle.update()
            }),
            on('submit', async (event) => {
              event.preventDefault()
              if (saving) return
              let data = new FormData(event.currentTarget)
              let next = structuredClone(prices)
              for (let key of RATE_KEYS) next.rates[key] = Number(data.get(key))
              for (let color of ['bw', 'color'] as const) {
                for (let tier of next.a4Bulk[color]) {
                  tier.price = Number(data.get(`${color}-${tier.from}`))
                }
              }
              next.nightMinimum = Number(data.get('nightMinimum'))

              saving = true
              message = null
              handle.update()
              try {
                let updated = await callApi<PriceTable>(routes.adminApi.savePrices.href(), {
                  method: 'PUT',
                  body: next,
                  signal: handle.signal,
                })
                if (handle.signal.aborted) return
                prices = updated
                message = { text: 'บันทึกราคาแล้ว' }
              } catch (error) {
                if (handle.signal.aborted) return
                if (error instanceof ApiError && error.status === 401) {
                  window.location.assign(routes.admin.login.href())
                  return
                }
                message = { text: (error as Error).message, error: true }
              }
              if (handle.signal.aborted) return
              saving = false
              handle.update()
            }),
          ]}
        >
          <h1>ราคา</h1>
          <p>ราคาใหม่ใช้กับออเดอร์ที่เข้ามาหลังบันทึก ออเดอร์เดิมไม่เปลี่ยน</p>

          {GROUPS.map(({ title, note, has }) => (
            <fieldset key={title}>
              <legend>{title}</legend>
              {note && <p>{note}</p>}
              {RATE_KEYS.filter(has).map((key) => (
                <PriceField key={key} name={key} label={RATE_LABELS[key]} value={prices.rates[key]} />
              ))}
            </fieldset>
          ))}

          {(['bw', 'color'] as const).map((color) => (
            <fieldset key={color}>
              <legend>
                โปรโมชัน A4 {color === 'bw' ? 'ขาวดำ' : 'สี'} หน้าเดียว (บาท/แผ่น)
              </legend>
              {prices.a4Bulk[color].map((tier, index, tiers) => (
                <PriceField
                  key={tier.from}
                  name={`${color}-${tier.from}`}
                  label={
                    tiers[index + 1]
                      ? `${tier.from}-${tiers[index + 1].from - 1} ใบ`
                      : `${tier.from} ใบขึ้นไป`
                  }
                  value={tier.price}
                />
              ))}
            </fieldset>
          ))}

          <fieldset>
            <legend>ขั้นต่ำช่วง 21:00-7:00 (บาท/ออเดอร์)</legend>
            <PriceField name="nightMinimum" label="ค่าปริ้นขั้นต่ำ" value={prices.nightMinimum} />
          </fieldset>

          <div class="save-bar">
            <p role="status" class={message?.error ? 'error' : undefined}>
              {message?.text}
            </p>
            <button class="button primary" type="submit" disabled={saving}>
              {saving ? 'กำลังบันทึก' : 'บันทึกราคา'}
            </button>
          </div>
        </form>
      </main>
    )
  },
)

function PriceField(handle: Handle<{ name: string; label: string; value: number }>) {
  return () => (
    <label class="price-field">
      <span>{handle.props.label}</span>
      <input
        type="number"
        name={handle.props.name}
        defaultValue={handle.props.value}
        min="0.25"
        step="0.25"
        required
      />
    </label>
  )
}
