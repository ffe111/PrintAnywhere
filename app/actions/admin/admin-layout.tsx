import type { Handle, RemixNode } from 'remix/component'

import { Document } from '../document.tsx'

export function AdminLayout(handle: Handle<{ title: string; dark: boolean; children?: RemixNode }>) {
  return () => {
    let { title, dark, children } = handle.props
    return (
      <Document
        title={`${title} | หลังบ้าน`}
        head={
          <>
            <meta name="robots" content="noindex" />
            <link rel="stylesheet" href="/admin.css" />
          </>
        }
      >
        <div class={dark ? 'admin dark' : 'admin'}>{children}</div>
      </Document>
    )
  }
}
