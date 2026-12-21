import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'seat-nicknames-chrome-profile')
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
try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  await page.getByRole('button', { name: '席位昵称', exact: true }).click()
  assert.equal(await page.getByLabel('DeepSeek 的席位昵称').inputValue(), '老弟')
  assert.equal(await page.getByLabel('Kimi 的席位昵称').inputValue(), '老K')
  assert.equal(await page.getByLabel('豆包 的席位昵称').inputValue(), '老豆')
  assert.equal(await page.getByLabel('Google AI 的席位昵称').inputValue(), '老哥')
  assert.equal(await page.getByLabel('腾讯元宝 的席位昵称').inputValue(), '阿宝')
  assert.equal(await page.getByLabel('Gemini 的席位昵称').inputValue(), '阿娟')
  await page.getByLabel('DeepSeek 的席位昵称').fill('小明')
  await page.getByLabel('Kimi 的席位昵称').fill('阿珂')
  await page.getByRole('button', { name: '保存昵称', exact: true }).click()
  assert.match(await page.locator('.seat-button[data-agent="deepseek"] .seat-label small').innerText(), /D · 小明/)
  assert.match(await page.locator('.seat-button[data-agent="kimi"] .seat-label small').innerText(), /K · 阿珂/)

  await page.evaluate(() => {
    window.__nicknameAsks = []
    chrome.runtime.sendMessage = (message) => {
      if (message.type !== 'AIBS_ASK') return Promise.resolve({ ok: true })
      window.__nicknameAsks.push(message)
      return Promise.resolve({
        ok: true,
        round: {
          id: `nickname-${window.__nicknameAsks.length}`, prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
          answers: Object.fromEntries(message.agentIds.map((agentId) => [agentId, { status: 'done', text: `${agentId} 的独立观点`, html: `<p>${agentId} 的独立观点</p>`, error: '', url: '' }])),
        },
      })
    }
  })
  await page.getByLabel('向所选 AI 席位提问').fill('@D 第一轮')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.answer-status.done').waitFor({ timeout: 15000 })
  await page.waitForFunction(() => !document.querySelector('textarea[aria-label="向所选 AI 席位提问"]')?.disabled)
  await page.locator('.seat-button[data-agent="google"]').click()
  await page.getByLabel('向所选 AI 席位提问').fill('@D 第二轮')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.discussion-round').last().locator('.answer-status.done').waitFor({ timeout: 15000 })

  const prompt = await page.evaluate(() => window.__nicknameAsks.at(-1).promptByAgent.deepseek)
  assert.match(prompt, /固定席位 【D】，昵称“小明”/)
  assert.match(prompt, /【D】=小明/)
  assert.match(prompt, /【K】=阿珂/)
  assert.match(prompt, /【G】=老哥/)
  assert.match(prompt, /昵称只用于称呼，不代表能力、资历或权威高低/)
  assert.doesNotMatch(prompt, /DeepSeek|Kimi|Google AI|AI 席位/, '上下文只能使用昵称，不得泄露真实模型身份')

  const storedNames = await page.evaluate(async () => {
    const topicId = localStorage.getItem('aibs-active-topic') || 'default'
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace', 4)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topic = await new Promise((resolve, reject) => {
      const request = db.transaction('topics', 'readonly').objectStore('topics').get(topicId)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return topic.seatNicknames
  })
  assert.equal(storedNames.deepseek, '小明')
  assert.equal(storedNames.kimi, '阿珂')
  assert.equal(storedNames.google, '老哥')

  await page.reload()
  await page.locator('.answer-status.done').first().waitFor()
  assert.match(await page.locator('.seat-button[data-agent="deepseek"] .seat-label small').innerText(), /小明/)
  await page.getByRole('button', { name: '席位昵称', exact: true }).click()
  assert.equal(await page.getByLabel('DeepSeek 的席位昵称').inputValue(), '小明')
  assert.equal(await page.getByLabel('Kimi 的席位昵称').inputValue(), '阿珂')
  await page.getByRole('dialog').screenshot({ path: path.join(output, 'seat-nicknames.png') })
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: '新话题', exact: true }).click()
  await page.getByRole('button', { name: '创建话题', exact: true }).click()
  await page.getByText('从一个值得想清楚的问题开始').waitFor()
  await page.getByRole('button', { name: '席位昵称', exact: true }).click()
  assert.equal(await page.getByLabel('DeepSeek 的席位昵称').inputValue(), '老弟', '昵称按话题隔离，新话题恢复默认')
  assert.equal(await page.getByLabel('Kimi 的席位昵称').inputValue(), '老K')
  assert.equal(await page.getByLabel('豆包 的席位昵称').inputValue(), '老豆')

  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ result: 'PASS', defaults: true, editable: true, perTopicPersistence: true, anonymousPrompts: true, modelNamesHidden: true, consoleErrors: errors.length }, null, 2))
} finally {
  await context.close()
}
