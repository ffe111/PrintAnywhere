import { on, type Handle } from 'remix/component'

import { CopyButton } from '../../public/copy-button.tsx'

/** ลิงก์กลับมาดูออเดอร์ ช่องลิงก์ให้กดค้างคัดลอกเองได้แม้ปุ่มใช้ไม่ได้ */
export function KeepLink(handle: Handle<{ orderId: string }>) {
  let link = ''
  let canShare = false

  handle.queueTask(() => {
    link = window.location.href
    canShare = 'share' in navigator
    handle.update()
  })

  return () => (
    <section class="card keep-link" aria-labelledby="link-title">
      <h2 id="link-title">เก็บลิงก์นี้ไว้</h2>
      <p>ใช้กลับมาดูสถานะ แนบสลิป หรือเลือกวิธีรับ อย่าส่งให้คนอื่น เพราะเห็นข้อมูลออเดอร์ได้</p>
      <div class="link-row">
        <input
          type="text"
          readOnly
          aria-label="ลิงก์ติดตามออเดอร์"
          value={link}
          mix={on('focus', (event) => event.currentTarget.select())}
        />
        <CopyButton text={() => window.location.href} label="ลิงก์ติดตามออเดอร์" />
      </div>
      {canShare && (
        <button
          type="button"
          class="button"
          mix={on('click', async () => {
            try {
              await navigator.share({ title: `ออเดอร์ ${handle.props.orderId}`, url: link })
            } catch {
              // ลูกค้าปิดหน้าต่างแชร์เอง
            }
          })}
        >
          ส่งเข้าแชทตัวเอง
        </button>
      )}
    </section>
  )
}
