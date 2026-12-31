import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const profile = path.join(root, 'test-results', 'empty-state-branding-profile')
await fs.rm(profile, { recursive: true, force: true })
const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge', headless: false, ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 900 },
  args: [`--disable-extensions-except=${path.join(root, 'dist-extension')}`, `--load-extension=${path.join(root, 'dist-extension')}`],
})
try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  const empty = page.locator('.workspace-empty')
  await empty.waitFor()
  const logo = empty.getByRole('img', { name: 'AI 头脑风暴圆桌' })
  const logoBox = await logo.boundingBox()
  const titleBox = await empty.locator('h1').boundingBox()
  assert.ok(logoBox && titleBox)
  assert.ok(titleBox.width >= 480, `空状态标题不能压成窄条，实际宽度 ${titleBox.width}`)
  assert.ok(Math.abs((logoBox.x + logoBox.width / 2) - (titleBox.x + titleBox.width / 2)) <= 1, '圆桌图标必须与标题同轴居中')
  assert.equal(await page.locator('.conversation-content-layout.is-empty .content-outline').isVisible(), false, '空状态不保留导航空白')
  const claudeIcon = page.locator('.seat-button[data-agent="claude"] img')
  assert.match(await claudeIcon.getAttribute('src'), /claude\.svg$/)
  assert.equal(await claudeIcon.evaluate((img) => img.complete && img.naturalWidth > 0), true, 'Claude 矢量图标必须成功加载')
  await page.screenshot({ path: path.join(root, 'test-results', 'empty-state-branding.png'), fullPage: true })
  console.log(JSON.stringify({ result: 'PASS', centeredLogo: true, navigationGutterRemoved: true, claudeIconLoaded: true }, null, 2))
} finally { await context.close() }
