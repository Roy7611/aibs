import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })

try {
  await page.goto(process.env.AIBS_DEV_URL || 'http://127.0.0.1:7100/', { waitUntil: 'domcontentloaded' })
  await page.getByRole('dialog', { name: '安装 AI头脑风暴' }).waitFor({ timeout: 30000 })
  assert.equal(await page.locator('vite-error-overlay').count(), 0, '开发服务器不得出现 Vite 错误遮罩')
  await page.getByRole('button', { name: '仍使用纯网页' }).click()
  await page.getByRole('heading', { name: '从一个值得想清楚的问题开始' }).waitFor()
  assert.equal(await page.getByText('待确认', { exact: true }).count(), 0)
  assert.equal(await page.locator('.seat-membership-label').filter({ hasText: '已入会' }).count(), 2)
  assert.deepEqual(errors, [], `开发页面控制台错误：${errors.join('\n')}`)
  await page.screenshot({ path: path.join(root, 'test-results', 'dev-server.png'), fullPage: true })
  console.log('开发服务器真实页面验证通过：共享依赖、首次插件引导、席位文案和控制台均正常。')
} finally {
  await browser.close()
}
