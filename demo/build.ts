// สร้างเว็บตัวอย่างแบบไฟล์นิ่งสำหรับ GitHub Pages: UI ชุดเดียวกับเว็บจริง แต่ API จำลองอยู่ในเบราว์เซอร์
// ใช้: npm run demo:build แล้วนำ tmp/demo ขึ้น branch gh-pages

import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import * as path from 'node:path'
import { build, type Plugin } from 'esbuild'

const BASE = '/PrintAnywhere'
const OUT = 'tmp/demo'

const adaptForPages: Plugin = {
  name: 'adapt-for-pages',
  setup({ onLoad }) {
    onLoad({ filter: /[\\/]app[\\/].*\.tsx?$/ }, async ({ path: file }) => {
      let name = path.relative('app', file).replaceAll('\\', '/')
      let loader = file.endsWith('.tsx') ? ('tsx' as const) : ('ts' as const)
      let resolveDir = path.dirname(file)

      if (name === 'actions/document.tsx') {
        // โครง HTML อยู่ในไฟล์ .html ของตัวอย่างแล้ว
        return { contents: 'export let Document = (handle) => () => handle.props.children', loader }
      }
      if (name === 'actions/public/api.ts') {
        return { contents: `export * from ${JSON.stringify(path.resolve('demo/api.ts'))}`, loader, resolveDir }
      }

      let contents = (await readFile(file, 'utf8')).replace(
        /(['"`])\/(logo\.png|pdfjs-dist\/|street\/)/g,
        `$1${BASE}/$2`,
      )
      if (name === 'routes.ts') {
        let prefixed = contents.replace('export const routes = route({', `export const routes = route('${BASE}', {`)
        if (prefixed === contents) throw new Error('หา route map ใน app/routes.ts ไม่เจอ')
        contents = prefixed
      }
      return { contents, loader, resolveDir }
    })
  },
}

function page(title: string, entry: string, styles: string[]) {
  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<link rel="icon" href="${BASE}/logo.png">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Kanit:ital,wght@0,600;0,700;1,900&amp;family=Prompt:wght@400;500;600&amp;display=swap">
${styles.map((name) => `<link rel="stylesheet" href="${BASE}/${name}.css">`).join('\n')}
<style>.demo-note{padding:7px 20px;background:#fff3b0;color:#17181a;font-size:14px;text-align:center}</style>
</head>
<body>
<p class="demo-note">เว็บตัวอย่างดีไซน์ ยังสั่งปริ้นจริงไม่ได้ ไฟล์ของคุณไม่ถูกส่งไปไหน</p>
<div id="app"></div>
<script type="module" src="${BASE}/${entry}.js"></script>
</body>
</html>
`
}

await rm(OUT, { recursive: true, force: true })
await mkdir(`${OUT}/orders`, { recursive: true })

await build({
  entryPoints: { home: 'demo/home.tsx', order: 'demo/order.tsx' },
  outdir: OUT,
  bundle: true,
  splitting: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  jsx: 'automatic',
  jsxImportSource: 'remix/component',
  plugins: [adaptForPages],
  logLevel: 'info',
})

for (let file of ['logo.png', 'base.css', 'customer.css', 'home.css', 'order.css', 'order-page.css']) {
  await cp(`public/${file}`, `${OUT}/${file}`)
}
await cp('public/street', `${OUT}/street`, { recursive: true })
for (let part of ['build/pdf.min.mjs', 'build/pdf.worker.min.mjs', 'cmaps', 'standard_fonts', 'wasm', 'iccs', 'LICENSE']) {
  await cp(`node_modules/pdfjs-dist/${part}`, `${OUT}/pdfjs-dist/${part}`, { recursive: true })
}

await writeFile(
  `${OUT}/index.html`,
  page('ตัวอย่าง: ด่วนจี๋ ปริ้น 24 ชม.', 'home', ['base', 'customer', 'home', 'order']),
)
await writeFile(
  `${OUT}/orders/demo.html`,
  page('ตัวอย่าง: ออเดอร์', 'order', ['base', 'customer', 'order-page']),
)
await writeFile(`${OUT}/.nojekyll`, '')
