import { clientEntry, on, ref, type Handle } from 'remix/component'

import { SHOP } from '../../shared/shop.ts'

// ปุ่มเปิด modal สั่งพิมพ์ เนื้อหาใน modal เป็นของชั่วคราวจนกว่าจะทำขั้นตอนอัพโหลด (requirement 2.2)
export const OrderButton = clientEntry(import.meta.url, function OrderButton(_handle: Handle) {
  let dialog: HTMLDialogElement

  return () => (
    <>
      <button type="button" class="order-button" mix={on('click', () => dialog.showModal())}>
        สั่งปริ้นเลย
      </button>
      <dialog
        class="order-dialog"
        aria-labelledby="order-dialog-title"
        mix={ref((node) => {
          dialog = node as HTMLDialogElement
        })}
      >
        <h2 id="order-dialog-title">สั่งปริ้นผ่านเว็บเร็วๆ นี้</h2>
        <p>ตอนนี้ส่งไฟล์และสั่งงานกับร้านทาง LINE ได้เลย</p>
        <div class="dialog-buttons">
          <button type="button" class="button" mix={on('click', () => dialog.close())}>
            ปิด
          </button>
          <a class="button primary" href={SHOP.lineUrl} target="_blank" rel="noreferrer">
            ส่งงานทาง LINE
          </a>
        </div>
      </dialog>
    </>
  )
})
