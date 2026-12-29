import { on, type Handle } from 'remix/component'

/** ช่องจำนวนพร้อมปุ่มลดและเพิ่ม พิมพ์ค้างไว้ได้จนกว่าจะเป็นจำนวนที่ใช้ได้ */
export function Stepper(
  handle: Handle<{
    id?: string
    label: string
    /** null เมื่อหน้าที่เลือกไว้มีค่าต่างกัน */
    value: number | null
    min: number
    max: number
    /** จำนวนที่ใช้ได้ ไม่ใส่คือทุกจำนวนระหว่าง min กับ max */
    accepts?: (value: number) => boolean
    onStep: (step: number) => void
    onType: (value: number) => void
  }>,
) {
  let draft: string | null = null

  function step(amount: number) {
    draft = null
    handle.props.onStep(amount)
  }

  return () => {
    let { id, label, value, min, max, accepts = () => true, onType } = handle.props
    return (
      <div class="stepper">
        <button type="button" aria-label={`ลด${label}`} mix={on('click', () => step(-1))}>
          −
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          aria-label={id ? undefined : label}
          min={String(min)}
          max={String(max)}
          placeholder="ต่างกัน"
          value={draft ?? (value === null ? '' : String(value))}
          mix={[
            on('input', (event) => {
              draft = event.currentTarget.value
              let typed = Number(draft)
              if (draft !== '' && Number.isInteger(typed) && typed >= min && typed <= max && accepts(typed)) {
                onType(typed)
              }
              else handle.update()
            }),
            on('blur', () => {
              draft = null
              handle.update()
            }),
          ]}
        />
        <button type="button" aria-label={`เพิ่ม${label}`} mix={on('click', () => step(1))}>
          +
        </button>
      </div>
    )
  }
}
