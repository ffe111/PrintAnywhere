import { clientEntry, on, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { RATE_KEYS, RATE_LABELS, type PriceTable } from '../../../shared/pricing.ts'
import { ApiError, callApi } from '../../public/api.ts'

export const PriceEditor = clientEntry(
  import.meta.url,
  function PriceEditor(handle: Handle<{ initialPrices: PriceTable }>) {
    let prices = handle.props.initialPrices
    let saving = false
    let message: { text: string; error?: boolean; pending?: boolean } | null = null

    return () => (
      <main class="prices">
        <form
          mix={[
            on('input', () => {
              if (message?.pending) return
              message = { text: 'แก้แล้ว ยังไม่ได้บันทึก', pending: true }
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
          <header>
            <h1>ราคา</h1>
            <p>ราคาใหม่ใช้กับออเดอร์ที่เข้ามาหลังบันทึก ออเดอร์เดิมไม่เปลี่ยน</p>
          </header>

          <section>
            <h2>
              ราคาปกติ <small>บาทต่อแผ่น</small>
            </h2>
            <table>
              <thead>
                <tr>
                  <td />
                  <th scope="col">หน้าเดียว</th>
                  <th scope="col">หน้า-หลัง</th>
                </tr>
              </thead>
              <tbody>
                {(['a4-bw', 'a4-color', 'a5-bw', 'a5-color'] as const).map((paper) => (
                  <tr key={paper}>
                    <th scope="row">{RATE_LABELS[`${paper}-single`]}</th>
                    {(['single', 'double'] as const).map((sides) => (
                      <td key={sides}>
                        <PriceInput
                          name={`${paper}-${sides}`}
                          label={`${RATE_LABELS[`${paper}-single`]} ${sides === 'single' ? 'หน้าเดียว' : 'หน้า-หลัง'}`}
                          value={prices.rates[`${paper}-${sides}`]}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
                {(['photo-4r', 'photo-a4'] as const).map((rate) => (
                  <tr key={rate}>
                    <th scope="row">{RATE_LABELS[rate]}</th>
                    <td>
                      <PriceInput name={rate} label={RATE_LABELS[rate]} value={prices.rates[rate]} />
                    </td>
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div class="price-pair">
            {(['bw', 'color'] as const).map((color) => (
              <section key={color}>
                <h2>
                  โปร A4 {color === 'bw' ? 'ขาวดำ' : 'สี'} <small>หน้าเดียว บาทต่อแผ่น</small>
                </h2>
                <table>
                  <tbody>
                    {prices.a4Bulk[color].map((tier, index, tiers) => {
                      let range = tiers[index + 1]
                        ? `${tier.from}-${tiers[index + 1].from - 1} ใบ`
                        : `${tier.from} ใบขึ้นไป`
                      return (
                        <tr key={tier.from}>
                          <th scope="row">{range}</th>
                          <td>
                            <PriceInput
                              name={`${color}-${tier.from}`}
                              label={`โปร A4 ${color === 'bw' ? 'ขาวดำ' : 'สี'} ${range}`}
                              value={tier.price}
                            />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </section>
            ))}
          </div>

          <section>
            <h2>
              ขั้นต่ำกลางคืน <small>21:00-7:00 บาทต่อออเดอร์</small>
            </h2>
            <table>
              <tbody>
                <tr>
                  <th scope="row">ค่าปริ้นขั้นต่ำ</th>
                  <td>
                    <PriceInput name="nightMinimum" label="ค่าปริ้นขั้นต่ำกลางคืน" value={prices.nightMinimum} />
                  </td>
                </tr>
              </tbody>
            </table>
          </section>

          <div class="save-bar">
            <p role="status" class={message?.error ? 'error' : message?.pending ? 'pending' : undefined}>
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

function PriceInput(handle: Handle<{ name: string; label: string; value: number }>) {
  return () => (
    <input
      type="number"
      name={handle.props.name}
      aria-label={handle.props.label}
      defaultValue={handle.props.value}
      min="0.25"
      step="0.25"
      required
    />
  )
}
