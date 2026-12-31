import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'connection-project-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

const deepseekHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock DeepSeek</title></head><body><main></main><textarea placeholder="Message DeepSeek"></textarea><div class="ds-button ds-button--primary ds-button--filled ds-button--circle ds-button--disabled" role="button"></div></body></html>`
const kimiHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock Kimi Login</title></head><body><main><h1>登录后继续</h1><button>登录</button></main></body></html>`

async function findExtensionWorker(context) {
  const deadline = Date.now() + 12000
  while (Date.now() < deadline) {
    for (const worker of context.serviceWorkers()) {
      const manifest = await worker.evaluate(() => chrome.runtime.getManifest()).catch(() => null)
      if ((manifest?.name === '__MSG_extensionName__' || manifest?.name === 'AI头脑风暴') && manifest?.default_locale === 'zh_CN') return worker
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error('没有找到 AI 头脑风暴扩展的 Service Worker。')
}

async function readProjects(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const projects = await new Promise((resolve, reject) => {
      const request = db.transaction('projects', 'readonly').objectStore('projects').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return projects
  })
}

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 900 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})
const errors = []
const notFound = []
try {
  await context.route('https://chat.deepseek.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: deepseekHtml }))
  await context.route('https://www.kimi.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: kimiHtml }))
  const worker = await findExtensionWorker(context)
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('response', (response) => { if (response.status() === 404) notFound.push(response.url()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  const diagnose = page.getByRole('button', { name: '连线检测', exact: true })
  assert.equal(await diagnose.count(), 1)
  assert.equal(await page.locator('.seat-status-dot.unchecked').count(), 2)
  for (const [host, html] of [['chat.deepseek.com', deepseekHtml], ['www.kimi.com', kimiHtml]]) {
    const mockPage = await context.newPage()
    await mockPage.route(`https://${host}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }))
    await mockPage.goto(`https://${host}/`)
  }
  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    chrome.runtime.sendMessage = (message) => {
      if (message.type !== 'AIBS_DIAGNOSE') return original(message)
      return new Promise((resolve, reject) => {
        setTimeout(() => original(message).then(resolve, reject), 600)
      })
    }
  })
  await diagnose.click()
  await page.waitForFunction(() => document.querySelectorAll('.seat-status-dot.checking').length === 2)
  assert.equal(await page.locator('.seat-status-dot.checking').count(), 2, '点击后全部已入会席位立即显示黄色检测中状态')
  await page.locator('.seat-item').filter({ has: page.locator('.seat-button[data-agent="deepseek"]') }).locator('.seat-status-dot.ready').waitFor({ timeout: 30000 })
  const kimiError = page.locator('.seat-item').filter({ has: page.locator('.seat-button[data-agent="kimi"]') }).locator('.seat-status-dot.error')
  await kimiError.waitFor({ timeout: 30000 })
  assert.match(await kimiError.getAttribute('title'), /输入框|登录|检测|刷新/)
  assert.match(await kimiError.getAttribute('aria-label'), /Kimi：/)
  assert.equal(await page.locator('.seat-status-dot.ready').count(), 1)
  assert.equal(await page.locator('.seat-status-dot.error').count(), 1)
  assert.equal(await page.locator('.seat-strip').getByText(/检测中|已连线|需处理|未检测/).count(), 0, '状态只通过右侧灯表达')
  assert.equal(await diagnose.isEnabled(), true)

  const projectName = '商业化验证项目'
  await page.getByRole('button', { name: '新建项目', exact: true }).click()
  const projectDialog = page.getByRole('dialog', { name: '新建项目', exact: true })
  await projectDialog.getByLabel('新项目名称').fill(projectName)
  await projectDialog.getByRole('button', { name: '创建项目', exact: true }).click()
  const topicDialog = page.getByRole('dialog', { name: '新建话题', exact: true })
  await topicDialog.waitFor()
  const projects = await readProjects(page)
  const created = projects.find((project) => project.name === projectName)
  assert.ok(created, '项目应在打开新话题窗口前写入 IndexedDB')
  assert.equal(await topicDialog.getByLabel('话题所属项目').inputValue(), created.id, '新话题应自动归属刚创建的项目')
  await page.keyboard.press('Escape')
  await topicDialog.waitFor({ state: 'hidden' })
  await page.locator('.project-group').filter({ hasText: projectName }).waitFor()
  assert.ok((await readProjects(page)).some((project) => project.id === created.id), '取消新建话题不得删除已保存项目')

  await page.screenshot({ path: path.join(output, 'connection-project.png'), fullPage: true })
  await page.locator('.topbar').screenshot({ path: path.join(output, 'connection-status-lights.png') })
  await page.reload()
  await page.locator('.project-group').filter({ hasText: projectName }).waitFor()
  assert.equal(await page.locator('.seat-status-dot.unchecked').count(), 2, '刷新后不 replay 旧检测结果')
  assert.deepEqual(errors, [], `控制台错误：${errors.join('\n')}`)
  assert.deepEqual(notFound, [], `404 资源：${notFound.join('\n')}`)

  console.log(JSON.stringify({
    result: 'PASS',
    batchDiagnosis: true,
    checkingYellowLights: true,
    readyGreenLight: true,
    errorRedLightWithReason: true,
    noLongSeatStatusText: true,
    projectCreatedInIndexedDB: true,
    newTopicDefaultsToCreatedProject: true,
    cancellingTopicKeepsProject: true,
    projectSurvivesReload: true,
    consoleErrors: errors.length,
    missingResources: notFound.length,
  }, null, 2))
} catch (error) {
  const pages = context.pages()
  const panel = pages.find((candidate) => candidate.url().includes('/workspace/index.html'))
  if (panel) {
    await panel.screenshot({ path: path.join(output, 'connection-project-failure.png'), fullPage: true }).catch(() => {})
    console.error('工作台正文：', await panel.locator('body').innerText().catch(() => ''))
    console.error('状态灯：', await panel.locator('.seat-item').evaluateAll((items) => items.map((item) => ({
      agent: item.querySelector('.seat-button')?.getAttribute('data-agent'),
      className: item.querySelector('.seat-status-dot')?.className,
      title: item.querySelector('.seat-status-dot')?.getAttribute('title'),
    }))).catch(() => []))
  }
  for (const candidate of pages.filter((item) => /^https:\/\/(chat\.deepseek\.com|www\.kimi\.com)\//.test(item.url()))) {
    console.error('模拟网页：', candidate.url(), await candidate.locator('body').innerText().catch(() => ''))
  }
  throw error
} finally {
  await context.close()
}
