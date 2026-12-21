import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist')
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
      const request = indexedDB.open('aibs-workspace', 4)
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
  assert.ok(initial.treeScrollHeight > initial.treeClientHeight, '多轮次时只有轮次列表应产生内部滚动')
  assert.ok(initial.topTop >= initial.outlineTop, '回到顶部必须留在导航可视区顶部')
  assert.ok(initial.bottomBottom <= initial.outlineBottom + 1, '滚到底部必须留在导航可视区底部')
  assert.equal(initial.bottomClickable, true, '滚到底部不得被输入框或其他内容遮挡')

  await page.locator('.outline-tree').evaluate((element) => { element.scrollTop = element.scrollHeight })
  const scrolled = await geometry()
  assert.equal(scrolled.bottomBottom, initial.bottomBottom, '轮次列表滚动时底部按钮不得移动')
  assert.equal(scrolled.topTop, initial.topTop, '轮次列表滚动时顶部按钮不得移动')
  await page.locator('.content-outline').screenshot({ path: path.join(output, 'outline-overflow-fixed.png') })

  const scroller = page.locator('.conversation-scroll')
  await bottomButton.click()
  await page.waitForFunction(() => {
    const element = document.querySelector('.conversation-scroll')
    return element && Math.abs(element.scrollTop - (element.scrollHeight - element.clientHeight)) <= 2
  })
  assert.equal((await geometry()).bottomClickable, true, '正文滚到底部后导航按钮仍应可见可点')
  await topButton.click()
  await page.waitForFunction(() => {
    const element = document.querySelector('.conversation-scroll')
    return element && element.scrollTop <= 2
  })

  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  console.log(JSON.stringify({
    result: 'PASS',
    rounds: 40,
    independentTreeScroll: true,
    topButtonPinned: true,
    bottomButtonPinned: true,
    bottomReached: true,
    topReached: true,
    consoleErrors: errors.length,
    notFound: missing.length,
  }, null, 2))
} finally {
  await context.close()
}
