import { createController } from 'remix/router'

import { mockStore } from '../../../data/store.ts'
import { routes } from '../../../routes.ts'

export default createController(routes.mockApi, {
  actions: {
    async order() {
      return Response.json(await mockStore.simulateOrder())
    },
    async slip(context) {
      let order = await mockStore.simulateNewSlip(context.params.orderId)
      return order
        ? Response.json(order)
        : Response.json({ message: 'ออเดอร์นี้ไม่ได้รอสลิปใหม่' }, { status: 409 })
    },
    async reset() {
      await mockStore.reset()
      return new Response(null, { status: 204 })
    },
  },
})
