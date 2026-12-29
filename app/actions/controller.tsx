import { createController } from 'remix/router'

import { assets } from '../assets.ts'
import { BackendError, backend } from '../data/backend.ts'
import { getPayment } from '../data/payment.ts'
import { routes } from '../routes.ts'
import { renderServiceError } from './document.tsx'
import { HomePage } from './home-page.tsx'
import { OrderNotFoundPage, OrderPage } from './orders/order-page.tsx'

export default createController(routes, {
  actions: {
    async assets(context) {
      return (await assets.fetch(context.request)) ?? new Response('Not Found', { status: 404 })
    },
    async home(context) {
      try {
        return context.render(
          <HomePage prices={await backend.getPrices(context.request.signal)} now={new Date()} />,
        )
      } catch (error) {
        if (error instanceof BackendError) return renderServiceError(context, error)
        throw error
      }
    },
    async order(context) {
      let headers = {
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex',
      }
      try {
        let order = await backend.getOrderByToken(context.params.token, context.request.signal)
        return order
          ? context.render(
              <OrderPage
                order={order}
                payment={getPayment()}
                nightMinimum={(await backend.getPrices(context.request.signal)).nightMinimum}
              />,
              { headers },
            )
          : context.render(<OrderNotFoundPage />, { headers, status: 404 })
      } catch (error) {
        if (error instanceof BackendError) return renderServiceError(context, error, { headers })
        throw error
      }
    },
  },
})
