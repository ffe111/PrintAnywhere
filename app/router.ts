import { createRouter, type RouterContext } from 'remix/router'
import { asyncContext } from 'remix/middleware/async-context'
import { cop } from 'remix/middleware/cop'
import { render } from 'remix/middleware/render'
import { staticFiles } from 'remix/middleware/static'

import adminController from './actions/admin/controller.tsx'
import adminApiController from './actions/api/admin/controller.ts'
import orderApiController from './actions/api/orders/controller.ts'
import { failure } from './actions/api/responses.ts'
import controller from './actions/controller.tsx'
import { assets, loadScriptEntry } from './assets.ts'
import { routes } from './routes.ts'

// ชื่อไฟล์ไม่มีเลขรุ่น เบราว์เซอร์ต้องถามทุกครั้งว่าไฟล์เปลี่ยนไหม ไม่อย่างนั้นหน้าใหม่จะใช้ CSS เก่า
const cacheControl = 'no-cache'

export const router = createRouter({
  middleware: [
    staticFiles('./public', { index: false, cacheControl }),
    // PDF.js โหลดเมื่อลูกค้าเลือกไฟล์ PDF เท่านั้น
    staticFiles('./node_modules', {
      index: false,
      cacheControl,
      filter: (path) => path.replaceAll('\\', '/').startsWith('pdfjs-dist/'),
    }),
    asyncContext(),
    cop({
      onDeny: (_reason, context) =>
        context.url.pathname.startsWith('/api/')
          ? failure('ไม่อนุญาตให้เรียกข้ามโดเมน', 403)
          : new Response('ไม่อนุญาตให้เรียกข้ามโดเมน', {
              status: 403,
              headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
            }),
    }),
    loadScriptEntry(),
    render({ assets }),
  ],
})

export type AppContext = RouterContext<typeof router>

declare module 'remix' {
  interface RouterTypes {
    context: AppContext
  }
}

router.map(routes, controller)
router.map(routes.admin, adminController)
router.map(routes.adminApi, adminApiController)
router.map(routes.orderApi, orderApiController)
