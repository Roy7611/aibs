import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const helper = path.join(root, 'dist-helper')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'availability-helper-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' }
const server = http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname)
    const filename = path.resolve(dist, pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, ''))
    if (!filename.startsWith(`${dist}${path.sep}`) && filename !== path.join(dist, 'index.html')) return response.writeHead(403).end()
    const content = await fs.readFile(filename)
    response.writeHead(200, { 'Content-Type': mime[path.extname(filename)] || 'application/octet-stream' })
    response.end(content)
  } catch {
    response.writeHead(404).end('Not found')
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${server.address().port}`

const deepseekLoginHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>DeepSeek 登录</title></head><body><main id="conversation"><a href="/sign_in">登录</a><a href="/sign_up">注册</a></main></body></html>`
const googleAnonymousHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Google AI 匿名对话</title></head><body><main><textarea class="ITIRGe" aria-label="向 Google AI 提问"></textarea><button data-xid="input-plate-send-button" aria-label="发送" disabled>发送</button></main></body></html>`

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 960 },
  args: [`--disable-extensions-except=${helper}`, `--load-extension=${helper}`],
})
const errors = []

try {
  await context.route('https://chat.deepseek.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: deepseekLoginHtml }))
  await context.route('https://www.google.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: googleAnonymousHtml }))
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })

  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(origin, { waitUntil: 'networkidle' })
  await page.getByRole('dialog', { name: '安装 AI头脑风暴' }).waitFor()
  await page.getByRole('button', { name: '仍使用纯网页' }).click()
  await page.getByRole('heading', { name: '从一个值得想清楚的问题开始' }).waitFor()

  const deepseekSeat = page.locator('.seat-button[data-agent="deepseek"]')
  const deepseekPopup = page.waitForEvent('popup')
  await deepseekSeat.click()
  const deepseekPage = await deepseekPopup
  await deepseekPage.waitForLoadState('domcontentloaded')
  await page.getByRole('dialog', { name: '检查 DeepSeek 是否可提问' }).waitFor()
  assert.notEqual(await page.locator('.seat-item[data-agent="deepseek"]').getAttribute('data-availability'), 'ready', '登录页没有对话框，不得标记为可用；默认参会身份本身不代表已连线')
  assert.equal(await page.getByRole('button', { name: '我已看到可提问对话框' }).count(), 0, '助手的不可用结果不得被人工确认覆盖')
  await page.waitForFunction(() => document.querySelector('.seat-item[data-agent="deepseek"]')?.dataset.availability === 'unavailable')
  const loginProblemTooltip = await page.locator('.seat-item[data-agent="deepseek"] .seat-connection').getAttribute('title')
  assert.match(loginProblemTooltip, /^连接有问题。/)
  assert.match(loginProblemTooltip, /登录|输入框/)
  assert.equal(await page.locator('.seat-item[data-agent="deepseek"] .seat-status-dot.unavailable').count(), 1)
  assert.equal(await deepseekSeat.locator('.seat-membership-label').textContent(), '·已入会')
  assert.equal(await page.getByText('待确认', { exact: true }).count(), 0)

  await deepseekPage.evaluate(() => {
    const input = document.createElement('textarea')
    input.id = 'login-success-input'
    input.placeholder = 'Message DeepSeek'
    const send = document.createElement('button')
    send.id = 'login-success-send'
    send.type = 'submit'
    send.textContent = '发送'
    document.querySelector('main').append(input, send)
  })
  await page.waitForFunction(() => document.querySelector('.seat-button[data-agent="deepseek"]')?.getAttribute('aria-pressed') === 'true')
  await page.waitForFunction(() => document.querySelector('.seat-item[data-agent="deepseek"]')?.dataset.availability === 'ready')
  assert.match(await page.locator('.seat-item[data-agent="deepseek"] .seat-connection').getAttribute('title'), /^已连线，可用。已检测到可见、可编辑的对话框和发送控件。/)
  assert.equal(await page.locator('.seat-item[data-agent="deepseek"] .seat-status-dot.ready').count(), 1)

  await deepseekPage.evaluate(() => {
    document.querySelector('#login-success-input')?.remove()
    document.querySelector('#login-success-send')?.remove()
  })
  await page.waitForFunction(() => document.querySelector('.seat-item[data-agent="deepseek"]')?.dataset.availability === 'unavailable')
  assert.equal(await deepseekSeat.getAttribute('aria-pressed'), 'true', '退出登录后保留参会成员，但必须撤回可提问状态')

  await page.getByRole('textbox', { name: '向所选 AI 席位提问' }).fill('@A 退出登录后不应发送')
  const blockedPopup = page.waitForEvent('popup')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await (await blockedPopup).close()
  await page.getByRole('dialog', { name: '检查 DeepSeek 是否可提问' }).waitFor()
  assert.equal(await page.locator('.discussion-round').count(), 0, '退出登录后不得发送问题')
  await page.keyboard.press('Escape')

  const googleSeat = page.locator('.seat-button[data-agent="google"]')
  const googlePopup = page.waitForEvent('popup')
  await googleSeat.click()
  const googlePage = await googlePopup
  await googlePage.waitForLoadState('domcontentloaded')
  await page.waitForFunction(() => document.querySelector('.seat-button[data-agent="google"]')?.getAttribute('aria-pressed') === 'true')
  await page.waitForFunction(() => document.querySelector('.seat-item[data-agent="google"]')?.dataset.availability === 'ready')
  assert.match(await page.locator('.seat-item[data-agent="google"] .seat-connection').getAttribute('title'), /^已连线，可用。/)
  assert.equal(await page.locator('.seat-item[data-agent="google"] .seat-status-dot.ready').count(), 1)
  assert.equal(await googlePage.locator('a[href*="login"], a[href*="ServiceLogin"]').count(), 0, '测试页面没有登录入口，仍应凭匿名对话框可用')
  await page.screenshot({ path: path.join(output, 'availability-helper-desktop.png'), fullPage: true })

  assert.deepEqual(errors, [], `浏览器错误：${errors.join('\n')}`)
  console.log(JSON.stringify({ result: 'PASS', loginPageRejected: true, dialogAppearanceAccepted: true, logoutRevoked: true, blockedWhenUnavailable: true, anonymousGoogleAccepted: true, consoleErrors: errors.length }, null, 2))
} finally {
  await context.close()
  await new Promise((resolve) => server.close(resolve))
}
