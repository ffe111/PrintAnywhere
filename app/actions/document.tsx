import type { Handle, RemixNode } from 'remix/component'
import { ImportMap } from 'remix/component/server'

import { getScriptEntry } from '../assets.ts'

export interface DocumentProps {
  children?: RemixNode
  head?: RemixNode
  title?: string
}

const DEFAULT_TITLE = 'PrintAnywhere'
// โหลดจาก <link> ไม่ใช้ @import ใน CSS เบราว์เซอร์จะได้เริ่มโหลดฟอนต์พร้อม base.css
const FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Kanit:ital,wght@0,600;0,700;1,900&family=Prompt:wght@400;500;600&display=swap'

export function Document(handle: Handle<DocumentProps>) {
  return () => {
    let { children, head, title = DEFAULT_TITLE } = handle.props
    let { href, importMap, preloads } = getScriptEntry()

    return (
      <html lang="th">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="color-scheme" content="light" />
          <link rel="icon" type="image/png" href="/logo.png" />
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          <link rel="stylesheet" href={FONTS_URL} />
          <title>{title}</title>
          <link rel="stylesheet" href="/base.css" />
          {head}
          <ImportMap value={importMap} />
          {preloads.map((preloadHref) => (
            <link key={preloadHref} rel="modulepreload" href={preloadHref} />
          ))}
          <script type="module" src={href}></script>
        </head>
        <body>{children}</body>
      </html>
    )
  }
}

function ServiceErrorPage(
  handle: Handle<{ title?: string; heading?: string; message: string; retryHref: string }>,
) {
  return () => {
    let {
      title = 'ระบบขัดข้องชั่วคราว | PrintAnywhere',
      heading = 'เชื่อมต่อระบบไม่ได้ชั่วคราว',
      message,
      retryHref,
    } = handle.props
    return (
      <Document title={title}>
        <main
          style={{
            maxWidth: '460px',
            margin: '64px auto',
            padding: '24px',
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            borderRadius: '12px',
            display: 'grid',
            gap: '12px',
          }}
        >
          <h1>{heading}</h1>
          <p role="alert">{message}</p>
          <a class="button primary" href={retryHref}>
            ลองใหม่อีกครั้ง
          </a>
        </main>
      </Document>
    )
  }
}

export function renderServiceError(
  context: { url: URL; render: (node: RemixNode, init?: ResponseInit) => Response },
  error: { message: string; status: number },
  options: { title?: string; heading?: string; headers?: HeadersInit } = {},
): Response {
  return context.render(
    <ServiceErrorPage
      title={options.title}
      heading={options.heading}
      message={error.message}
      retryHref={context.url.pathname + context.url.search}
    />,
    {
      status: error.status,
      headers: options.headers ?? { 'Cache-Control': 'no-store' },
    },
  )
}
