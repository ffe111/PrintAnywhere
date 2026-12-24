import { get, post, put, route } from 'remix/routes'

export const routes = route({
  assets: get('/assets/*path'),
  home: get('/'),
  /** หน้าจ่ายเงินและติดตามออเดอร์ของลูกค้า */
  order: get('/orders/:token'),
  admin: route('/admin', {
    orders: get('/'),
    prices: get('/prices'),
    login: get('/login'),
  }),
  adminApi: route('/api/admin', {
    orders: get('/orders'),
    reviewSlip: post('/orders/:orderId/slip-review'),
    advance: post('/orders/:orderId/advance'),
    undo: post('/orders/:orderId/undo'),
    printed: put('/orders/:orderId/printed'),
    file: get('/orders/:orderId/files/:fileId'),
    slip: get('/orders/:orderId/slip'),
    savePrices: put('/prices'),
  }),
  orderApi: route('/api/orders', {
    create: post('/'),
    show: get('/:token'),
    slip: post('/:token/slip'),
    receive: put('/:token/receive'),
  }),
  // ใช้กับ mock-up เท่านั้น ลบเมื่อต่อหลังบ้านจริง
  mockApi: route('/api/mock', {
    order: post('/orders'),
    slip: post('/orders/:orderId/slip'),
    reset: post('/reset'),
  }),
})
