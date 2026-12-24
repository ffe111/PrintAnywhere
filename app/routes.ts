import { get, post, put, route } from 'remix/routes'

export const routes = route({
  assets: get('/assets/*path'),
  home: get('/'),
  admin: route('/admin', {
    orders: get('/'),
    prices: get('/prices'),
    login: get('/login'),
  }),
  adminApi: route('/api/admin', {
    orders: get('/orders'),
    reviewSlip: post('/orders/:orderId/slip-review'),
    advance: post('/orders/:orderId/advance'),
    file: get('/orders/:orderId/files/:fileId'),
    slip: get('/orders/:orderId/slip'),
    savePrices: put('/prices'),
  }),
  // ใช้กับ mock-up เท่านั้น ลบเมื่อต่อหลังบ้านจริง
  mockApi: route('/api/mock', {
    order: post('/orders'),
    slip: post('/orders/:orderId/slip'),
    reset: post('/reset'),
  }),
})
