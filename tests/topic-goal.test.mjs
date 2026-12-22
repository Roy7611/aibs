import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist')
const profile = path.join(root, 'test-results', 'topic-goal-chrome-profile')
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
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  const goal = 'AI 是否能帮助根治癌症'
  await page.evaluate(async (title) => {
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
    topic.title = title
    await new Promise((resolve, reject) => {
      const tx = db.transaction('topics', 'readwrite')
      tx.objectStore('topics').put(topic)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  }, goal)
  await page.reload()
  await page.locator('.conversation-title-copy strong').filter({ hasText: goal }).waitFor()

  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    window.__goalAsks = []
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_SYNTHESIZE') {
        return Promise.resolve({
          ok: true,
          round: {
            id: `chief-${Date.now()}-${Math.random()}`, prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
            answers: { [message.chairmanId]: { status: 'done', text: '## 研究目标与当前问题\n记录人纪要。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n暂无。\n\n## 共识与核心分歧\n暂无。\n\n## 下一步与所需证据\n继续验证。', html: '<p>记录人纪要</p>', error: '', url: '' } },
          },
        })
      }
      if (message.type !== 'AIBS_ASK') return original(message)
      window.__goalAsks.push(message)
      return Promise.resolve({
        ok: true,
        round: {
          id: `stub-${window.__goalAsks.length}`, prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
          answers: Object.fromEntries(message.agentIds.map((agentId) => [agentId, { status: 'done', text: `${agentId} 的回答`, html: `<p>${agentId} 的回答</p>`, error: '', url: '' }])),
        },
      })
    }
  })

  async function ask(question, mode = 'think') {
    if (mode === 'debate') await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).click()
    const expectedCount = await page.evaluate(() => window.__goalAsks.length + 1)
    if (mode === 'vote') {
      await page.getByRole('button', { name: '会议纪要', exact: true }).click()
      const panel = page.locator('.topic-minutes-sheet')
      await panel.locator('details[aria-label="待裁决问题列表"] summary').click()
      await panel.getByRole('button', { name: '添加问题', exact: true }).click()
      const issueNumber = await panel.locator('.minutes-issue').count()
      await panel.getByLabel(`问题 ${issueNumber} 标题`).fill(question)
      await panel.getByRole('button', { name: '保存纪要', exact: true }).click()
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent === '保存纪要' && button.disabled))
      await page.keyboard.press('Escape')
      await panel.waitFor({ state: 'hidden' })
      await page.getByLabel('向所选 AI 席位提问').fill('/投票表决')
      await page.getByRole('button', { name: '发送', exact: true }).click()
      const picker = page.getByRole('dialog', { name: '选择表决问题', exact: true })
      await picker.locator('.vote-issue-choice').filter({ hasText: question }).click()
      await picker.waitFor({ state: 'hidden' })
    } else {
      await page.getByLabel('向所选 AI 席位提问').fill(question)
      await page.getByRole('button', { name: '发送', exact: true }).click()
    }
    await page.waitForFunction((count) => window.__goalAsks.length >= count, expectedCount)
    await page.getByRole('button', { name: '发送', exact: true }).waitFor({ timeout: 15000 })
  }

  const genericQuestion = '你们各自发表意见和看法'
  await ask(genericQuestion)
  await page.locator('.discussion-round').nth(0).waitFor()
  await ask('继续分析最关键的验证步骤')
  await page.locator('.discussion-round').nth(1).waitFor()
  await ask('请比较各方方案', 'debate')
  await page.locator('.discussion-round').nth(2).locator('.moderation-summary').waitFor()
  await ask('是否赞成先开展小规模验证', 'vote')
  await page.locator('.discussion-round').nth(3).waitFor()
  await ask('下一轮是否继续补充验证证据', 'vote')
  await page.locator('.discussion-round').nth(4).waitFor()

  const asks = await page.evaluate(() => window.__goalAsks)
  assert.equal(asks.length, 5)
  for (const [index, message] of asks.entries()) {
    for (const agentId of message.agentIds) {
      const packet = message.promptByAgent[agentId]
      assert.ok(packet.includes(message.prompt), `第 ${index + 1} 轮 ${agentId} 仍应收到本轮问题`)
      if (index === 0) assert.ok(packet.includes(`【研究目标】\n${goal}`), `${agentId} 首次入题应收到研究目标`)
      else assert.doesNotMatch(packet, /【席位代号】|固定席位|【研究目标】/, `${agentId} 续问不得重复固定说明和研究目标`)
    }
  }
  const followUp = asks[1].promptByAgent.deepseek
  assert.equal(followUp, '【I（用户）的本轮问题】\n继续分析最关键的验证步骤', '连续独立追问只发送本轮新问题')
  assert.doesNotMatch(followUp, /deepseek 的回答|【独立上下文】|【回答要求】/, '不得把席位自己的旧回答和固定要求重复发回')
  assert.match(asks[4].promptByAgent.deepseek, /【记录人 `A·老弟`的共享纪要/)
  assert.doesNotMatch(asks[4].promptByAgent.deepseek, /【共享纪要引用】/)
  assert.notEqual(asks[0].promptByAgent.deepseek, genericQuestion, '独立首轮不得只发送泛化问题')
  assert.match(asks[0].promptByAgent.deepseek, /【研究目标】[\s\S]*【I（用户）的本轮问题】/)
  assert.deepEqual(errors, [])

  console.log(JSON.stringify({
    result: 'PASS',
    independentFirstRoundIncludesTopicGoal: true,
    topicGoalPersistsWithoutResending: true,
    continuousThinkSkipsRepeatedSetup: true,
    ownAnswerNotEchoedBack: true,
    updatedRecorderBriefSentInFull: true,
    originalQuestionPreserved: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
