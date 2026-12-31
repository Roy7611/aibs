import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const profile = path.join(root, 'test-results', 'context-brief-chrome-profile')
await fs.rm(profile, { recursive: true, force: true })

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 900 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})
const errors = []
try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  await page.evaluate(async () => {
    const topicId = localStorage.getItem('aibs-active-topic') || 'default'
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topic = await new Promise((resolve, reject) => {
      const request = db.transaction('topics', 'readonly').objectStore('topics').get(topicId)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    topic.contextBrief = { version: 7, text: '旧程序纪要绝不能作为共享上下文发送', updatedAt: new Date().toISOString(), sourceRoundIds: [] }
    topic.rounds = [{ id: 'legacy-program-round', prompt: '旧独立问题', createdAt: new Date().toISOString(), stage: 'think', attachments: [], answers: { deepseek: { status: 'done', text: '旧独立回答', html: '<p>旧独立回答</p>', error: '', url: '' } } }]
    await new Promise((resolve, reject) => {
      const tx = db.transaction('topics', 'readwrite')
      tx.objectStore('topics').put(topic)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  })
  await page.reload()
  await page.locator('.discussion-round').waitFor()

  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    window.__contextAsks = []
    window.__contextSyntheses = []
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_SYNTHESIZE') {
        window.__contextSyntheses.push(message)
        return Promise.resolve({
          ok: true,
          round: {
            id: `chief-${window.__contextSyntheses.length}`, prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
            answers: { [message.chairmanId]: { status: 'done', text: '## 研究目标与当前问题\n首席亲笔纪要。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n仅保留已核实立场。\n\n## 共识与核心分歧\n暂无。\n\n## 下一步与所需证据\n继续验证。', html: '<p>首席亲笔纪要</p>', error: '', url: '' } },
          },
        })
      }
      if (message.type !== 'AIBS_ASK') return original(message)
      window.__contextAsks.push(message)
      return Promise.resolve({
        ok: true,
        round: {
          id: `stub-${window.__contextAsks.length}`, prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
          answers: Object.fromEntries(message.agentIds.map((agentId) => [agentId, { status: 'done', text: `${agentId} 的独立观点`, html: `<p>${agentId} 的独立观点</p>`, error: '', url: '' }])),
        },
      })
    }
  })

  const googleSeat = page.locator('.seat-button[data-agent="google"]')
  await googleSeat.focus()
  await googleSeat.press('Enter')
  await page.waitForFunction(() => document.querySelector('.seat-button[data-agent="google"]')?.getAttribute('aria-pressed') === 'true')
  await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.mode-switch-button[aria-label="切换到自由辩论模式"]')?.getAttribute('aria-pressed') === 'true')
  await page.getByLabel('向所选 AI 席位提问').fill('@C 请基于记录人纪要回答。')
  await page.waitForFunction(() => document.querySelector('[aria-label="发送前上下文预览"]')?.textContent?.includes('C｜等待记录人纪要'))
  assert.doesNotMatch(await page.getByLabel('发送前上下文预览').innerText(), /旧程序纪要绝不能/)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.discussion-round').last().locator('.moderation-summary').waitFor({ timeout: 15000 })

  const ask = await page.evaluate(() => window.__contextAsks.at(-1))
  assert.match(ask.promptByAgent.google, /首席亲笔纪要|记录人共享纪要[\s\S]*暂不可用。不要虚构其他席位观点/, '纪要已就绪则使用；仍在后台整理则明确说明且不得阻塞本轮')
  assert.match(ask.promptByAgent.google, /席位 `C·老哥`/)
  assert.match(ask.promptByAgent.google, /`A·老弟`=席位 A，昵称“老弟”/)
  assert.doesNotMatch(ask.promptByAgent.google, /Google AI|DeepSeek|Kimi/, '发送给 AI 的上下文不得透露席位对应的具体模型')
  assert.doesNotMatch(ask.promptByAgent.google, /旧程序纪要绝不能|旧独立回答/)
  const syntheses = await page.evaluate(() => window.__contextSyntheses)
  assert.equal(syntheses.length, 2)
  assert.match(syntheses[0].prompt, /旧独立回答/)
  assert.match(syntheses[0].prompt, /【本轮各方原文】\n`A·老弟`：\n旧独立回答/, '记录人只看到匿名席位原文')
  assert.doesNotMatch(syntheses[0].prompt, /旧程序纪要绝不能/)
  assert.match(syntheses[1].prompt, /首席亲笔纪要/)
  assert.doesNotMatch(syntheses[1].prompt, /旧程序纪要绝不能/)
  assert.deepEqual(errors, [])

  console.log(JSON.stringify({ result: 'PASS', legacyProgramBriefNeverSent: true, chiefAuthoredContextOnly: true, originalsRetainedForChief: true, consoleErrors: errors.length }, null, 2))
} finally {
  await context.close()
}
