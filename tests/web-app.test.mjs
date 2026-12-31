import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const artifacts = path.join(root, 'test-results')
await fs.mkdir(artifacts, { recursive: true })

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

const server = http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname)
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
    const filename = path.resolve(dist, relative)
    if (!filename.startsWith(`${path.resolve(dist)}${path.sep}`) && filename !== path.join(dist, 'index.html')) {
      response.writeHead(403).end('Forbidden')
      return
    }
    const content = await fs.readFile(filename)
    response.writeHead(200, { 'Content-Type': mime[path.extname(filename)] || 'application/octet-stream' })
    response.end(content)
  } catch {
    response.writeHead(404).end('Not found')
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const address = server.address()
const origin = `http://127.0.0.1:${address.port}`

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
const consoleErrors = []
const pageErrors = []
const missingResponses = []
page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()) })
page.on('pageerror', (error) => pageErrors.push(error.message))
page.on('response', (response) => { if (response.status() >= 400) missingResponses.push(`${response.status()} ${response.url()}`) })

try {
  await page.goto(origin, { waitUntil: 'networkidle' })
  await page.getByRole('dialog', { name: '安装 AI头脑风暴' }).waitFor()
  assert.equal(await page.title(), 'AI头脑风暴 · 纯网页工作台')
  assert.equal(await page.locator('script[src*="background.js"], script[src*="content.js"]').count(), 0)
  assert.equal(await page.getByRole('button', { name: '市场安装（尚未上架）', exact: true }).isDisabled(), true)
  assert.equal(await page.locator('a[href*="chromewebstore.google.com"], a[href*="microsoftedge.microsoft.com"]').count(), 0, '未配置真实商品页时不得渲染虚假安装链接')
  await page.getByText('本地开发者安装', { exact: true }).click()
  assert.equal(await page.getByText('npm run build:extension', { exact: true }).count(), 1)
  assert.equal(await page.locator('input[type="password"]:visible').count(), 0, '首次安装引导不得要求 API Key')
  await page.getByRole('button', { name: '仍使用纯网页' }).click()
  assert.equal(await page.evaluate(() => localStorage.getItem('aibs-plugin-guide-dismissed-v1')), '1')
  await page.getByRole('heading', { name: '从一个值得想清楚的问题开始' }).waitFor()
  await page.getByText('推荐完整插件 · 无需 API Key', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: '配置模型连接' }).count(), 0, '首次使用不得把 API 配置设为前置步骤')

  const seatPopups = []
  page.on('popup', (popup) => seatPopups.push(popup))
  await page.context().route('https://chatgpt.com/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>ChatGPT 登录引导测试</title>' })
  })
  await page.context().route('https://chat.deepseek.com/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>DeepSeek 登录引导测试</title>' })
  })
  const chatGptSeat = page.locator('.seat-button[data-agent="chatgpt"]')
  const firstSeatPopup = page.waitForEvent('popup')
  await chatGptSeat.click()
  const loginPage = await firstSeatPopup
  await loginPage.waitForLoadState('domcontentloaded')
  assert.equal(loginPage.url(), 'https://chatgpt.com/')
  assert.equal(await chatGptSeat.getAttribute('aria-pressed'), 'false', '只看到登录页时不得自动入会')
  await page.getByRole('dialog', { name: '检查 ChatGPT 是否可提问' }).waitFor()
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('aibs-seat-onboarding-v1') || '[]').includes('chatgpt')), false, '打开过官网不再代表席位可用')
  await page.screenshot({ path: path.join(artifacts, 'seat-onboarding-desktop.png'), fullPage: true })
  await page.getByRole('button', { name: '我已看到可提问对话框' }).click()
  assert.equal(await chatGptSeat.getAttribute('aria-pressed'), 'true')
  assert.equal(await chatGptSeat.locator('.seat-membership-label').textContent(), '·已入会')
  assert.equal(await page.locator('.seat-button[data-agent="doubao"] .seat-label small').textContent(), '未入会')
  assert.equal(await page.getByText('待确认', { exact: true }).count(), 0, '席位不得显示待确认')
  assert.match(await page.locator('.seat-item[data-agent="chatgpt"] .seat-connection').getAttribute('title'), /^已连线，可用。/)
  assert.equal(await page.locator('.seat-item[data-agent="chatgpt"] .seat-status-dot.ready').count(), 1)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('aibs-seat-manual-ready-v1') || '[]').includes('chatgpt')), true)
  await loginPage.close()
  await chatGptSeat.click()
  assert.equal(await chatGptSeat.getAttribute('aria-pressed'), 'false')
  await chatGptSeat.click()
  assert.equal(await chatGptSeat.getAttribute('aria-pressed'), 'true')
  await page.waitForTimeout(250)
  assert.equal(seatPopups.length, 1, '人工确认后再次加入同一席位不应重复打开官网')
  await chatGptSeat.click()

  const composer = page.getByRole('textbox', { name: '向所选 AI 席位提问' })
  await composer.fill('@A 验证纯网页手动会议流程')
  const blockedDeepSeekPopup = page.waitForEvent('popup')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await (await blockedDeepSeekPopup).close()
  await page.getByRole('dialog', { name: '检查 DeepSeek 是否可提问' }).waitFor()
  assert.equal(await page.locator('.discussion-round').count(), 0, '未确认对话框时不得生成或发送讨论轮次')
  await page.getByRole('button', { name: '我已看到可提问对话框' }).click()
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.getByRole('button', { name: '录入回答 DeepSeek', exact: true }).waitFor()
  await page.getByRole('button', { name: '录入回答 DeepSeek', exact: true }).click()
  await page.getByRole('textbox', { name: '手动回答内容' }).fill('## 纯网页手动回答\n\n- 手动内容已进入会议\n- 刷新后仍应保留')
  await page.getByRole('button', { name: '保存到本轮' }).click()
  await page.getByRole('heading', { name: '纯网页手动回答' }).waitFor()

  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: '纯网页手动回答' }).waitFor()
  await chatGptSeat.click()
  assert.equal(await chatGptSeat.getAttribute('aria-pressed'), 'true')
  await page.waitForTimeout(250)
  assert.equal(seatPopups.length, 2, '刷新后人工确认记录仍应保留，不应再次打开官网')
  await chatGptSeat.click()
  await page.screenshot({ path: path.join(artifacts, 'pure-web-desktop.png'), fullPage: true })

  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByRole('button', { name: '安装浏览器插件', exact: true }).click()
  await page.getByRole('dialog', { name: '安装 AI头脑风暴' }).waitFor()
  await page.waitForTimeout(350)
  const dialogBounds = await page.locator('[data-slot="dialog-content"]').boundingBox()
  assert.ok(dialogBounds && dialogBounds.x >= 0 && dialogBounds.x + dialogBounds.width <= 375, '移动端连接弹窗应完整位于视口内')
  const noHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth)
  assert.equal(noHorizontalOverflow, true, '移动端不应出现整页横向滚动')
  await page.screenshot({ path: path.join(artifacts, 'pure-web-mobile.png'), fullPage: true })
  await page.getByRole('button', { name: '我知道了', exact: true }).click()
  await page.waitForTimeout(250)
  const mobileQuestionBounds = await page.locator('.user-question').first().boundingBox()
  assert.ok(mobileQuestionBounds && mobileQuestionBounds.width >= 300, '移动端问题应使用完整正文宽度，不应被挤成竖排')
  await page.screenshot({ path: path.join(artifacts, 'pure-web-mobile-workspace.png'), fullPage: true })
  for (const width of [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const fitsViewport = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth)
    assert.equal(fitsViewport, true, `${width}px 视口不应出现整页横向滚动`)
  }

  const metrics = await page.evaluate(() => {
    const resources = performance.getEntriesByType('resource')
    return { requests: resources.length, transferredBytes: resources.reduce((sum, entry) => sum + (entry.transferSize || 0), 0) }
  })
  assert.deepEqual(consoleErrors, [], `浏览器控制台错误：${consoleErrors.join('\n')}`)
  assert.deepEqual(pageErrors, [], `页面运行错误：${pageErrors.join('\n')}`)
  assert.deepEqual(missingResponses, [], `资源请求失败：${missingResponses.join('\n')}`)
  console.log(`纯网页端到端验证通过：插件首次引导、已入会／未入会、手动录入、IndexedDB 持久化、375px 移动端；${metrics.requests} 个资源请求，传输 ${metrics.transferredBytes} 字节。`)
} catch (error) {
  console.error('浏览器控制台错误：', consoleErrors)
  console.error('页面运行错误：', pageErrors)
  console.error('资源请求失败：', missingResponses)
  console.error('当前正文：', await page.locator('body').innerText())
  await page.screenshot({ path: path.join(artifacts, 'web-app-failure.png'), fullPage: true })
  throw error
} finally {
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
}
