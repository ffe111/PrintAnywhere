import { createController } from 'remix/router'

import { store } from '../../data/store.ts'
import { routes } from '../../routes.ts'
import { AdminLayout } from './admin-layout.tsx'
import { LoginPage } from './login-page.tsx'
import { AdminHeader } from './public/admin-header.tsx'
import { OrderDesk } from './public/order-desk.tsx'
import { PriceEditor } from './public/price-editor.tsx'

// ยังไม่มีการตรวจสิทธิ์ ต้องเพิ่มก่อนใช้งานจริง
export default createController(routes.admin, {
  actions: {
    async orders(context) {
      return context.render(
        <AdminLayout title="คิวงาน" dark={prefersDark(context.request)}>
          <OrderDesk
            initialOrders={await store.listOrders()}
            initialOrderId={context.url.searchParams.get('order')}
            now={Date.now()}
            dark={prefersDark(context.request)}
          />
        </AdminLayout>,
      )
    },
    async prices(context) {
      return context.render(
        <AdminLayout title="ราคา" dark={prefersDark(context.request)}>
          <AdminHeader current="prices" dark={prefersDark(context.request)} />
          <PriceEditor initialPrices={await store.getPrices()} />
        </AdminLayout>,
      )
    },
    login(context) {
      return context.render(<LoginPage />)
    },
  },
})

function prefersDark(request: Request): boolean {
  return /(?:^|;\s*)admin-theme=dark(?:;|$)/.test(request.headers.get('Cookie') ?? '')
}
