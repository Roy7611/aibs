import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'aibs-logo.svg')
const output = path.join(root, 'store', 'edge', 'assets', 'logo-300.png')
const svg = await fs.readFile(source, 'utf8')

await fs.mkdir(path.dirname(output), { recursive: true })
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({
    viewport: { width: 300, height: 300 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
  })
  await page.setContent(`<!doctype html><html><head><style>html,body{margin:0;width:300px;height:300px;overflow:hidden}svg{display:block;width:300px;height:300px}</style></head><body>${svg}</body></html>`)
  await page.locator('svg').screenshot({ path: output, type: 'png' })
} finally {
  await browser.close()
}

console.log(`Created ${output} (300 x 300 PNG, ${(await fs.stat(output)).size} bytes)`)
