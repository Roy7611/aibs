import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from '@playwright/test'

const baseURL = process.env.AIBS_TEST_URL || 'http://localhost:7100'
const outputDir = resolve('test-results')
await fs.mkdir(outputDir, { recursive: true })
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
const errors = []

function watch(page, name) {
  page.on('pageerror', (error) => errors.push(`${name} pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${name} console: ${message.text()}`)
  })
  page.on('response', (response) => {
    if (response.status() === 404) errors.push(`${name} 404: ${response.url()}`)
  })
}

async function trackRtc(context) {
  await context.addInitScript(() => {
    window.__rtcConnections = []
    const Original = window.RTCPeerConnection
    window.RTCPeerConnection = class extends Original {
      constructor(...args) {
        super(...args)
        window.__rtcConnections.push(this)
      }
    }
  })
}

async function noHorizontalScroll(page, name) {
  const dimensions = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
  }))
  assert.ok(dimensions.document <= dimensions.viewport, `${name} 存在横向滚动：${JSON.stringify(dimensions)}`)
}

try {
  const hostContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await trackRtc(hostContext)
  await trackRtc(guestContext)
  const host = await hostContext.newPage()
  const guest = await guestContext.newPage()
  watch(host, 'host')
  watch(guest, 'guest')

  await host.goto(baseURL, { waitUntil: 'networkidle' })
  await host.screenshot({ path: join(outputDir, 'home-desktop.png'), fullPage: true })
  await host.getByRole('button', { name: '发起脑暴' }).click()
  await host.getByRole('alert').filter({ hasText: '先写下' }).waitFor()
  await host.getByRole('button', { name: '填入示例' }).click()
  await host.getByLabel('讨论议题').fill('验证局域网 P2P 多 AI 脑暴')
  await host.getByLabel('你的称呼').fill('主持人')
  await host.getByRole('button', { name: '发起脑暴' }).click()
  await host.getByRole('button', { name: '开始 AI 讨论' }).waitFor()
  assert.match(host.url(), /#\/room\/[A-Z0-9]{6}/)
  await host.waitForFunction(() => {
    const title = document.querySelector('.invite-url')?.title ?? ''
    return title.includes('#/room/') && !title.includes('localhost') && !title.includes('127.0.0.1')
  })

  const inviteUrl = await host.locator('.invite-url').getAttribute('title')
  assert.ok(inviteUrl?.includes('#/room/'))
  console.log(`邀请 URL：${inviteUrl}`)
  await host.screenshot({ path: join(outputDir, 'room-host-desktop.png'), fullPage: true })

  await guest.goto(inviteUrl, { waitUntil: 'networkidle' })
  await guest.getByText('你收到一场脑暴邀请').waitFor()
  await guest.screenshot({ path: join(outputDir, 'join-mobile.png'), fullPage: true })
  await noHorizontalScroll(guest, '加入页')
  await guest.getByLabel('你的称呼').fill('同事')
  await guest.getByRole('button', { name: '加入脑暴' }).click()
  await guest.getByText('P2P 已连接').waitFor({ timeout: 20000 })
  await host.locator('.participant').filter({ hasText: '同事' }).waitFor({ timeout: 20000 })

  await guest.getByLabel('发表你的观点').fill('我们需要控制验证成本，最好一周内完成。')
  await guest.getByRole('button', { name: '发送观点' }).click()
  await host.getByText('我们需要控制验证成本，最好一周内完成。').waitFor()

  await host.getByLabel('发表你的观点').fill('主持人补充：本轮暂不讨论外网部署。')
  await host.getByRole('button', { name: '发送观点' }).click()
  await guest.getByText('主持人补充：本轮暂不讨论外网部署。').waitFor()

  await host.getByRole('button', { name: '开始 AI 讨论' }).click()
  await host.getByRole('button', { name: '生成行动结论' }).waitFor({ timeout: 20000 })
  await guest.getByText('可以收敛为下一步', { exact: false }).waitFor({ timeout: 20000 })
  assert.equal(await guest.locator('.message-bubble.ai-bubble').count(), 6)
  await host.screenshot({ path: join(outputDir, 'discussion-desktop.png'), fullPage: true })

  await host.getByRole('button', { name: '生成行动结论' }).click()
  await host.getByText('从讨论，走向一次可验证的行动').waitFor()
  await guest.getByRole('tab', { name: '行动结论' }).click()
  await guest.getByText('从讨论，走向一次可验证的行动').waitFor()
  await host.getByRole('button', { name: '标记为已决断' }).click()
  await guest.getByText('已决断 · 待验证').waitFor()

  const downloadPromise = host.waitForEvent('download')
  await host.getByRole('button', { name: '下载 Markdown' }).click()
  const download = await downloadPromise
  const downloadPath = join(outputDir, 'conclusion.md')
  await download.saveAs(downloadPath)
  const markdown = await fs.readFile(downloadPath, 'utf8')
  assert.ok(markdown.includes('验证局域网 P2P 多 AI 脑暴'))
  assert.ok(markdown.includes('已决断，待验证'))

  await host.screenshot({ path: join(outputDir, 'conclusion-desktop.png'), fullPage: true })
  await guest.screenshot({ path: join(outputDir, 'conclusion-mobile.png'), fullPage: true })
  await noHorizontalScroll(guest, '结论页')

  const mobileHome = await guestContext.newPage()
  watch(mobileHome, 'mobile-home')
  await mobileHome.goto(baseURL, { waitUntil: 'networkidle' })
  await mobileHome.screenshot({ path: join(outputDir, 'home-mobile.png'), fullPage: true })
  await noHorizontalScroll(mobileHome, '移动首页')

  const rtc = await guest.evaluate(() => window.__rtcConnections.map((connection) => ({
    connectionState: connection.connectionState,
    iceConnectionState: connection.iceConnectionState,
    signalingState: connection.signalingState,
  })))
  assert.ok(rtc.some((connection) => ['connected', 'completed'].includes(connection.iceConnectionState)), `WebRTC 未连接：${JSON.stringify(rtc)}`)
  assert.deepEqual(errors, [], `浏览器错误：\n${errors.join('\n')}`)

  console.log(JSON.stringify({
    result: 'PASS',
    inviteUrl,
    rtc,
    aiMessages: 6,
    bidirectionalHumanMessages: true,
    conclusionSynced: true,
    markdownDownloaded: true,
    mobileHorizontalScroll: false,
    consoleErrors: errors.length,
  }, null, 2))

  await hostContext.close()
  await guestContext.close()
} finally {
  await browser.close()
}
