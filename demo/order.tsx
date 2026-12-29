import { createRoot } from 'remix/component'

import { OrderNotFoundPage, OrderPage } from '../app/actions/orders/order-page.tsx'
import { DEFAULT_PRICES } from '../app/shared/pricing.ts'
import { loadOrder } from './api.ts'

let order = loadOrder()

createRoot(document.getElementById('app')!).render(
  order ? (
    <OrderPage order={order} nightMinimum={DEFAULT_PRICES.nightMinimum} payment={null} receipts={false} />
  ) : (
    <OrderNotFoundPage />
  ),
)
