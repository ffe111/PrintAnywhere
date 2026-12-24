import { clientEntry, type Handle } from 'remix/component'

import { SHOP } from '../../shared/shop.ts'
import { OrderButton } from './order-button.tsx'

/** แถบสั่งปริ้นติดขอบล่างบนมือถือ โผล่เมื่อปุ่มหลักด้านบนเลื่อนพ้นจอ */
export const OrderDock = clientEntry(
  import.meta.url,
  function OrderDock(handle: Handle<{ watch: string }>) {
    let shown = false

    handle.queueTask(() => {
      let target = document.getElementById(handle.props.watch)
      if (!target) return
      let observer = new IntersectionObserver(([entry]) => {
        shown = !entry.isIntersecting
        handle.update()
      })
      observer.observe(target)
      handle.signal.addEventListener('abort', () => observer.disconnect())
    })

    return () => (
      <div class={shown ? 'dock shown' : 'dock'}>
        <a href={SHOP.lineUrl} target="_blank" rel="noreferrer">
          แชท
        </a>
        <OrderButton />
      </div>
    )
  },
)
