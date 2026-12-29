import { parseFormData } from 'remix/form-data-parser'
import { createController } from 'remix/router'

import { clearAdminCookie, getAdminToken, serializeAdminCookie } from '../../data/admin-session.ts'
import { BackendError, backend } from '../../data/backend.ts'
import type { AppContext } from '../../router.ts'
import { routes } from '../../routes.ts'
import { renderServiceError } from '../document.tsx'
import { AdminLayout } from './admin-layout.tsx'
import { LoginPage } from './login-page.tsx'
import { AdminHeader } from './public/admin-header.tsx'
import { OrderDesk } from './public/order-desk.tsx'
import { PriceEditor } from './public/price-editor.tsx'
import { ReceiptSettingsForm } from './public/receipt-settings.tsx'

const NO_STORE = { 'Cache-Control': 'no-store' }

function redirectTo(location: string, setCookie?: string): Response {
  let headers = new Headers({ Location: location, ...NO_STORE })
  if (setCookie) headers.set('Set-Cookie', setCookie)
  return new Response(null, { status: 303, headers })
}

async function withAdminPage(
  context: Pick<AppContext, 'request' | 'url' | 'render'>,
  render: (token: string) => Promise<Response>,
): Promise<Response> {
  let token = await getAdminToken(context.request)
  if (!token) return redirectTo(routes.admin.login.href())
  try {
    return await render(token)
  } catch (error) {
    if (error instanceof BackendError) {
      if (error.status === 401) {
        return redirectTo(routes.admin.login.href(), await clearAdminCookie(context.request))
      }
      return renderServiceError(context, error, {
        title: 'ระบบหลังบ้านขัดข้อง | PrintAnywhere',
        heading: 'เชื่อมต่อระบบหลังบ้านไม่ได้ชั่วคราว',
        headers: NO_STORE,
      })
    }
    throw error
  }
}

export default createController(routes.admin, {
  actions: {
    orders(context) {
      return withAdminPage(context, async () => {
        let initialOrders = await backend.listOrders(context.request.signal)
        let dark = prefersDark(context.request)
        return context.render(
          <AdminLayout title="คิวงาน" dark={dark}>
            <OrderDesk
              initialOrders={initialOrders}
              initialOrderId={context.url.searchParams.get('order')}
              now={Date.now()}
              dark={dark}
            />
          </AdminLayout>,
          { headers: NO_STORE },
        )
      })
    },

    prices(context) {
      return withAdminPage(context, async (token) => {
        await backend.me(token, context.request.signal)
        let initialPrices = await backend.getPrices(context.request.signal)
        let dark = prefersDark(context.request)
        return context.render(
          <AdminLayout title="ราคา" dark={dark}>
            <AdminHeader current="prices" dark={dark} />
            <PriceEditor initialPrices={initialPrices} />
          </AdminLayout>,
          { headers: NO_STORE },
        )
      })
    },

    receipt(context) {
      return withAdminPage(context, async () => {
        let initial = await backend.getReceiptSettings(context.request.signal)
        let dark = prefersDark(context.request)
        return context.render(
          <AdminLayout title="ใบเสร็จ" dark={dark}>
            <AdminHeader current="receipt" dark={dark} />
            <ReceiptSettingsForm initial={initial} />
          </AdminLayout>,
          { headers: NO_STORE },
        )
      })
    },

    async login(context) {
      let token = await getAdminToken(context.request)
      if (token) {
        try {
          await backend.me(token, context.request.signal)
          return redirectTo(routes.admin.orders.href())
        } catch (error) {
          if (error instanceof BackendError && error.status === 401) {
            return context.render(<LoginPage />, {
              headers: { ...NO_STORE, 'Set-Cookie': await clearAdminCookie(context.request) },
            })
          }
          if (error instanceof BackendError) {
            return context.render(<LoginPage error={error.message} />, {
              status: error.status,
              headers: NO_STORE,
            })
          }
          throw error
        }
      }
      return context.render(<LoginPage />, { headers: NO_STORE })
    },

    async submitLogin(context) {
      let form: FormData
      try {
        form = await parseFormData(context.request, {
          maxFiles: 0,
          maxTotalSize: 64 * 1024,
          maxParts: 10,
        })
      } catch {
        return context.render(<LoginPage error="รับข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง" />, {
          status: 400,
          headers: NO_STORE,
        })
      }

      let rawUsername = form.get('username')
      let rawPassword = form.get('password')
      let username = typeof rawUsername === 'string' ? rawUsername.trim() : ''
      let password = typeof rawPassword === 'string' ? rawPassword : ''
      if (!username || !password) {
        return context.render(<LoginPage error="กรอกชื่อผู้ใช้และรหัสผ่าน" />, {
          status: 400,
          headers: NO_STORE,
        })
      }

      try {
        let result = await backend.login(username, password, context.request.signal)
        let cookie = await serializeAdminCookie(result.accessToken, result.expiresAt, context.request)
        return redirectTo(routes.admin.orders.href(), cookie)
      } catch (error) {
        if (error instanceof BackendError) {
          return context.render(<LoginPage error={error.message} />, {
            status: error.status,
            headers: NO_STORE,
          })
        }
        throw error
      }
    },

    async logout(context) {
      let token = await getAdminToken(context.request)
      try {
        if (token) await backend.logout(token, context.request.signal)
      } catch (error) {
        console.error('logout revoke failed', error)
      }
      return redirectTo(routes.admin.login.href(), await clearAdminCookie(context.request))
    },
  },
})

function prefersDark(request: Request): boolean {
  return /(?:^|;\s*)admin-theme=dark(?:;|$)/.test(request.headers.get('Cookie') ?? '')
}
