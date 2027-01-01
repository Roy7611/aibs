import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { chromium } from '@playwright/test'

const extensionId = 'fenkbcngmbbdpcandmdffhikjhngjdfl'
const workspaceUrl = `chrome-extension://${extensionId}/workspace/index.html`
await fs.mkdir('test-results', { recursive: true })
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223')
const context = browser.contexts()[0]
const errors = []
const missing = []

try {
  let workspace = context.pages().find((page) => page.url() === workspaceUrl)
  if (!workspace) {
    workspace = await context.newPage()
    await workspace.goto(workspaceUrl)
  }
  await workspace.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 0) })
  await new Promise((resolve) => setTimeout(resolve, 2500))

  workspace = await context.newPage()
  workspace.on('pageerror', (error) => errors.push(error.message))
  workspace.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  workspace.on('response', (response) => { if (response.status() === 404) missing.push(response.url()) })
  await workspace.goto(workspaceUrl)

  const topButton = workspace.getByRole('button', { name: '回到顶部', exact: true })
  const bottomButton = workspace.getByRole('button', { name: '滚到底部', exact: true })
  await topButton.waitFor()
  await bottomButton.waitFor()
  const composer = workspace.getByLabel('向所选 AI 席位提问')
  assert.equal(await composer.getAttribute('placeholder'), '@指定席位，/命令，Enter 发送，Shift+Enter 换行')
  await workspace.locator('.composer-zone').screenshot({ path: 'test-results/composer-placeholder.png' })
  const scroller = workspace.locator('.conversation-scroll')
  const originalTop = await scroller.evaluate((element) => element.scrollTop)
  const scrollable = await scroller.evaluate((element) => element.scrollHeight > element.clientHeight + 100)
  assert.equal(scrollable, true, '当前话题没有足够内容，无法验证滚动。')

  await bottomButton.click()
  await workspace.waitForFunction(() => {
    const element = document.querySelector('.conversation-scroll')
    return element && Math.abs(element.scrollTop - (element.scrollHeight - element.clientHeight)) <= 2
  })
  const bottom = await scroller.evaluate((element) => ({ top: element.scrollTop, maximum: element.scrollHeight - element.clientHeight }))
  assert.ok(Math.abs(bottom.top - bottom.maximum) <= 2, '滚到底部未到达正文末尾。')
  await workspace.screenshot({ path: 'test-results/outline-scroll-bottom.png' })

  await topButton.click()
  await workspace.waitForFunction(() => {
    const element = document.querySelector('.conversation-scroll')
    return element && element.scrollTop <= 2
  })
  assert.ok((await scroller.evaluate((element) => element.scrollTop)) <= 2, '回到顶部未到达正文起点。')
  await workspace.screenshot({ path: 'test-results/outline-scroll-top.png' })

  await scroller.evaluate((element, top) => element.scrollTo({ top, behavior: 'instant' }), originalTop)
  assert.deepEqual(errors, [], '浏览器控制台存在错误。')
  assert.deepEqual(missing, [], '页面存在 404 请求。')
  console.log(JSON.stringify({ result: 'PASS', bottomReached: true, topReached: true, originalPositionRestored: true, consoleErrors: errors.length, notFound: missing.length }, null, 2))
} finally {
  await browser.close()
}
