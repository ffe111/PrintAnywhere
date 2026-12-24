import { createController } from 'remix/router'

import { assets } from '../assets.ts'
import { store } from '../data/store.ts'
import { routes } from '../routes.ts'
import { HomePage } from './home-page.tsx'
import { OrderNotFoundPage, OrderPage } from './orders/order-page.tsx'

export default createController(routes, {
  actions: {
    async assets(context) {
      return (await assets.fetch(context.request)) ?? new Response('Not Found', { status: 404 })
    },
    async home(context) {
      return context.render(<HomePage prices={await store.getPrices()} now={new Date()} />)
    },
    async order(context) {
      let order = await store.getOrderByToken(context.params.token)
      let headers = {
        'Cache-Control': 'no-store',
        // รหัสในลิงก์เปิดออเดอร์ได้ จึงไม่ส่งต่อไปเว็บอื่นและไม่ให้ค้นเจอ
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex',
      }
      return order
        ? context.render(
            <OrderPage order={order} nightMinimum={(await store.getPrices()).nightMinimum} />,
            { headers },
          )
        : context.render(<OrderNotFoundPage />, { headers, status: 404 })
    },
  },
})
