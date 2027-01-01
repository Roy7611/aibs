import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'outline-overflow-chrome-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 960 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})
const errors = []
const missing = []

try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('response', (response) => { if (response.status() === 404) missing.push(response.url()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  await page.evaluate(async () => {
    const now = new Date().toISOString()
    const rounds = Array.from({ length: 40 }, (_, index) => ({
      id: `outline-overflow-round-${index + 1}`,
      prompt: `第 ${index + 1} 轮：继续分析多智能体圆桌会议的产品价值。`,
      createdAt: now,
      stage: 'think',
      attachments: [],
      answers: {
        deepseek: {
          status: 'done', error: '', url: '',
          text: `这是第 ${index + 1} 轮回答，用于验证内容导航的独立滚动。`,
          html: `<p>这是第 ${index + 1} 轮回答，用于验证内容导航的独立滚动。</p>`,
        },
      },
    }))
    const topic = {
      id: 'outline-overflow-topic', projectId: 'project-default', title: '多轮次内容导航测试', createdAt: now, updatedAt: now,
      selectedAgentIds: ['deepseek'], seatOrder: ['deepseek'], activeStage: 'think', chairmanId: 'deepseek', deliveries: {}, rounds,
    }
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['topics'], 'readwrite')
      tx.objectStore('topics').put(topic)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    localStorage.setItem('aibs-active-topic', topic.id)
    localStorage.setItem('aibs-active-project', topic.projectId)
  })
  await page.reload()
  await page.locator('.outline-round').nth(39).waitFor()

  const topButton = page.getByRole('button', { name: '回到顶部', exact: true })
  const bottomButton = page.getByRole('button', { name: '滚到底部', exact: true })
  const geometry = () => page.evaluate(() => {
    const outline = document.querySelector('.content-outline').getBoundingClientRect()
    const top = document.querySelector('.outline-navigation-button:not(.outline-bottom-button)').getBoundingClientRect()
    const bottom = document.querySelector('.outline-bottom-button').getBoundingClientRect()
    const tree = document.querySelector('.outline-tree')
    const bottomCenterElement = document.elementFromPoint(bottom.left + bottom.width / 2, bottom.top + bottom.height / 2)
    return {
      outlineTop: outline.top,
      outlineBottom: outline.bottom,
      topTop: top.top,
      bottomBottom: bottom.bottom,
      bottomClickable: bottomCenterElement?.closest('.outline-bottom-button') !== null,
      treeClientHeight: tree.clientHeight,
      treeScrollHeight: tree.scrollHeight,
    }
  })

  const initial = await geometry()
  assert.ok(initial.treeScrollHeight <= initial.treeClientHeight + 1, '40 轮时轮次列表也不应产生内部滚动')
  assert.equal(await page.locator('.content-outline').evaluate((element) => getComputedStyle(element).overflow), 'visible')
  assert.equal(await page.locator('.outline-tree').evaluate((element) => getComputedStyle(element).overflowY), 'visible')
  const compactNumber = await page.locator('.outline-round-number').first().evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const rowRect = element.closest('.outline-round-question').getBoundingClientRect()
    return { width: rect.width, height: rect.height, rowHeight: rowRect.height, borderRadius: getComputedStyle(element).borderRadius }
  })
  assert.equal(compactNumber.width, 22, '圆形序号宽度应为 22px')
  assert.equal(compactNumber.height, compactNumber.width, '圆形序号必须宽高一致')
  assert.equal(compactNumber.borderRadius, '50%')
  assert.ok(compactNumber.rowHeight <= 26, '普通轮次行高不应超过 26px')

  await bottomButton.click()
  await page.waitForFunction(() => {
    const element = document.querySelector('.conversation-scroll')
    return element && Math.abs(element.scrollTop - (element.scrollHeight - element.clientHeight)) <= 2
  })
  const atBottom = await geometry()
  assert.equal(atBottom.bottomClickable, true, '正文滚到底部后，最后的轮次和底部按钮应可见可点')
  assert.ok(atBottom.bottomBottom <= await page.evaluate(() => window.innerHeight) + 1, '底部按钮应进入屏幕可视区域')
  await page.screenshot({ path: path.join(output, 'outline-page-bottom.png') })
  await topButton.click()
  await page.waitForFunction(() => {
    const element = document.querySelector('.conversation-scroll')
    return element && element.scrollTop <= 2
  })

  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topic = await new Promise((resolve, reject) => {
      const request = db.transaction(['topics'], 'readonly').objectStore('topics').get('outline-overflow-topic')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    topic.rounds = topic.rounds.slice(0, 13)
    topic.updatedAt = new Date().toISOString()
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['topics'], 'readwrite')
      tx.objectStore('topics').put(topic)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  })
  await page.reload()
  await page.locator('.outline-round').nth(12).waitFor()
  assert.equal(await page.locator('.outline-round').count(), 13, '短列表测试应保留 13 个轮次')
  assert.equal(await page.locator('.outline-title').count(), 0, '重复的内容导航标题行应被移除')
  const fitted = await geometry()
  assert.ok(fitted.treeScrollHeight <= fitted.treeClientHeight + 1, '轮次未超出可视高度时不应产生内部滚动')
  assert.ok(fitted.outlineBottom - fitted.bottomBottom <= 16, '底部按钮之后只应保留少量内边距，不应出现长条空白')
  await page.screenshot({ path: path.join(output, 'outline-fit-content.png') })

  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  console.log(JSON.stringify({
    result: 'PASS',
    rounds: 40,
    shortRounds: 13,
    naturalPageScroll: true,
    noInnerScrollbar: true,
    compactCircularNumbers: true,
    fitContent: true,
    redundantTitleRemoved: true,
    bottomReached: true,
    topReached: true,
    consoleErrors: errors.length,
    notFound: missing.length,
  }, null, 2))
} finally {
  await context.close()
}
