import { createRouter, type RouterContext } from 'remix/router'
import { asyncContext } from 'remix/middleware/async-context'
import { render } from 'remix/middleware/render'
import { staticFiles } from 'remix/middleware/static'

import adminController from './actions/admin/controller.tsx'
import adminApiController from './actions/api/admin/controller.ts'
import mockApiController from './actions/api/mock/controller.ts'
import orderApiController from './actions/api/orders/controller.ts'
import controller from './actions/controller.tsx'
import { assets, loadScriptEntry } from './assets.ts'
import { routes } from './routes.ts'

export const router = createRouter({
  middleware: [
    staticFiles('./public', { index: false }),
    // PDF.js โหลดเมื่อลูกค้าเลือกไฟล์ PDF เท่านั้น
    staticFiles('./node_modules', {
      index: false,
      filter: (path) => path.replaceAll('\\', '/').startsWith('pdfjs-dist/'),
    }),
    asyncContext(),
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
router.map(routes.mockApi, mockApiController)
