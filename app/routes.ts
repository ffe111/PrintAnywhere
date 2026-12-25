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
    submitLogin: post('/login'),
    logout: post('/logout'),
  }),
  adminApi: route('/api/admin', {
    orders: get('/orders'),
    reviewSlip: post('/orders/:orderId/slip-review'),
    advance: post('/orders/:orderId/advance'),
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
})
