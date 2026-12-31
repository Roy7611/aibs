import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'seat-tags-chrome-profile')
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

  await page.evaluate(async () => {
    const now = new Date().toISOString()
    const selectedAgentIds = ['deepseek', 'kimi', 'doubao', 'qwen', 'yuanbao', 'chatgpt', 'claude', 'google', 'gemini']
    const topic = {
      id: 'seat-tags-topic', projectId: 'project-default', title: '席位标记渲染测试', createdAt: now, updatedAt: now,
      selectedAgentIds, seatOrder: selectedAgentIds, activeStage: 'think', chairmanId: 'deepseek', moderatorEnabled: true, deliveries: {},
      rounds: [
        {
          id: 'seat-tags-round', prompt: '请规范引用各席位。', createdAt: now, stage: 'think', attachments: [],
          answers: {
            deepseek: {
              status: 'done', error: '', url: '',
              text: '正文引用：【I】【A】【B】【C】【D】【E】【F】【G】【H】【J】。\n普通字母 D/K/Q 和 @A 不变。\n【A】',
              html: '<p>正文引用：【I】【A】【B】【C】【D】【E】【F】【G】【H】【J】。</p><p>普通字母 D/K/Q 和 @A 不变。</p><p><code>A·老弟</code> 与 `B·老K`。</p><p><code>【A】</code></p><pre>【F】</pre>',
            },
          },
          moderation: {
            chairmanId: 'deepseek', createdAt: now,
            text: '各方关键立场与依据\n【A】与【B】保留不同意见，普通 D/K/Q 不变。',
            html: '',
          },
        },
        {
          id: 'seat-tags-vote', prompt: '是否采用完整席位标记？', createdAt: now, stage: 'vote', attachments: [],
          answers: {
            chatgpt: { status: 'done', error: '', url: '', text: '表决：赞成\n理由：参考【A】与【F】，普通 D 不变。', html: '' },
          },
        },
      ],
    }
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise((resolve, reject) => {
      const tx = db.transaction('topics', 'readwrite')
      tx.objectStore('topics').put(topic)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    localStorage.setItem('aibs-active-topic', topic.id)
    localStorage.setItem('aibs-active-project', topic.projectId)
  })
  await page.reload()
  const answer = page.locator('.answer-card[data-agent="deepseek"] .answer-content')
  await answer.waitFor()
  assert.deepEqual(await page.locator('.seat-button[aria-pressed="true"] .seat-label strong').allTextContents(), ['DeepSeek', 'Kimi', '豆包', '通义千问', '腾讯元宝', 'ChatGPT', 'Claude', 'Google AI', 'Gemini'], 'I 保留给用户，第九个 AI 席位使用 J')
  assert.deepEqual(await answer.locator('.seat-tag').evaluateAll((tags) => tags.map((tag) => tag.dataset.seatCode)), ['I', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'A', 'B'])
  assert.equal(await answer.locator('code.seat-tag').innerText(), 'A·老弟')
  assert.equal(await answer.locator('span.seat-tag[data-seat-code="B"]').last().innerText(), 'B·老K')
  assert.equal(await answer.locator('code .seat-tag, pre .seat-tag').count(), 0, '代码块示例内不得转换席位标记')
  assert.equal(await answer.locator('code:not(.seat-tag)').innerText(), '【A】')
  assert.equal(await answer.locator('pre').innerText(), '【F】')
  assert.match(await answer.innerText(), /普通字母 D\/K\/Q 和 @A 不变/)
  assert.equal(await answer.locator('.seat-tag[data-seat-code="F"]').getAttribute('title'), '席位 F · ChatGPT')
  assert.equal(await answer.locator('.seat-tag[data-seat-code="C"]').getAttribute('title'), '席位 C · 老豆')
  assert.equal(await answer.locator('.seat-tag[data-seat-code="I"]').getAttribute('title'), '我（用户）')
  assert.equal(await page.locator('.moderation-content .seat-tag').count(), 2, '纯文本记录人纪要也应渲染标签')
  assert.deepEqual(await page.locator('.vote-reason .seat-tag').evaluateAll((tags) => tags.map((tag) => tag.dataset.seatCode)), ['A', 'F'])

  await page.locator('#seat-tags-round').screenshot({ path: path.join(output, 'seat-tags-light.png') })
  await page.getByRole('button', { name: '切换为暗黑模式', exact: true }).click()
  await page.locator('#seat-tags-round').screenshot({ path: path.join(output, 'seat-tags-dark.png') })
  await page.getByRole('button', { name: '切换为明亮模式', exact: true }).click()

  const composer = page.getByLabel('向所选 AI 席位提问')
  await composer.fill('@A 请继续')
  await page.waitForFunction(() => document.querySelector('[aria-label="发送前上下文预览"]')?.textContent?.startsWith('A｜'))
  const leadingPreview = await page.getByLabel('发送前上下文预览').innerText()
  assert.equal(leadingPreview.split('；').filter(Boolean).length, 1, '@A 开头仍只点名席位 A')

  const allCodes = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J']
  await composer.fill('按 @A 的意见讨论')
  await page.waitForFunction((codes) => {
    const preview = document.querySelector('[aria-label="发送前上下文预览"]')?.textContent || ''
    return codes.every((code) => preview.includes(`${code}｜`))
  }, allCodes)
  await composer.fill('请评价【A】')
  await page.waitForFunction((codes) => {
    const preview = document.querySelector('[aria-label="发送前上下文预览"]')?.textContent || ''
    return codes.every((code) => preview.includes(`${code}｜`))
  }, allCodes)
  await composer.fill('')

  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ result: 'PASS', completeSeatTags: true, longCodesBeforeShortCodes: true, plainLettersUnchanged: true, mentionsUnchanged: true, codeBlocksExcluded: true, moderationAndVoteReasons: true, lightAndDarkScreenshots: true, consoleErrors: errors.length }, null, 2))
} finally {
  await context.close()
}
