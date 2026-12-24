import { createController } from 'remix/router'

import { assets } from '../assets.ts'
import { store } from '../data/store.ts'
import { routes } from '../routes.ts'
import { HomePage } from './home-page.tsx'

export default createController(routes, {
  actions: {
    async assets(context) {
      return (await assets.fetch(context.request)) ?? new Response('Not Found', { status: 404 })
    },
    async home(context) {
      return context.render(<HomePage prices={await store.getPrices()} now={new Date()} />)
    },
  },
})
