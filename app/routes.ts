import { get, post, put, route } from 'remix/routes'

export const routes = route({
  assets: get('/assets/*path'),
  home: get('/'),
  /** หน้าจ่ายเงินและติดตามออเดอร์ของลูกค้า */
  order: get('/orders/:token'),
  admin: route('/admin', {
    orders: get('/'),
    prices: get('/prices'),
    receipt: get('/receipt'),
    login: get('/login'),
    submitLogin: post('/login'),
    logout: post('/logout'),
  }),
  adminApi: route('/api/admin', {
    orders: get('/orders'),
    setDiscount: post('/orders/:orderId/discount'),
    setDelivery: post('/orders/:orderId/delivery'),
    receiptPdf: get('/orders/:orderId/receipt.pdf'),
    cancelReceipt: post('/orders/:orderId/receipt/cancel'),
    saveReceiptSettings: put('/receipt-settings'),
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
    discount: put('/:token/discount'),
    paymentQr: get('/:token/payment-qr.png'),
    slip: post('/:token/slip'),
    receive: put('/:token/receive'),
    issueReceipt: post('/:token/receipt'),
    receiptPdf: get('/:token/receipt.pdf'),
  }),
})
