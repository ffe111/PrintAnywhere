import { on, type Handle } from 'remix/component'

/** ปุ่มใต้ใบเสร็จ ขอคุยราคากับร้านก่อนจ่ายเงิน */
export function AskDiscount(handle: Handle<{ disabled?: boolean; onAsk: () => void }>) {
  return () => (
    <button
      type="button"
      class="ask-discount"
      disabled={handle.props.disabled}
      mix={on('click', () => handle.props.onAsk())}
    >
      <span class="percent" aria-hidden="true">
        %
      </span>
      <span>
        <b>ขอส่วนลดกับร้าน</b>
        คุยราคาใน LINE ก่อนจ่ายเงิน
      </span>
      <svg viewBox="0 0 12 20" width="12" height="20" aria-hidden="true">
        <path d="m2 2 8 8-8 8" fill="none" stroke="currentColor" stroke-width="3" />
      </svg>
    </button>
  )
}
