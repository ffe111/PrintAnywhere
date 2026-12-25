// วาดภาพถนนลง public/street  ใช้: npm run art:build
import { mkdir, writeFile } from 'node:fs/promises'

import { drawStreet } from './street.js'

const OUT = 'public/street'

await mkdir(OUT, { recursive: true })
for (let [name, content] of Object.entries(drawStreet())) {
  await writeFile(`${OUT}/${name}`, content)
  console.log(name, `${Math.ceil(content.length / 1024)} KB`)
}
