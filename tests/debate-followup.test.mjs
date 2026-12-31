import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'debate-follow-up-chrome-profile')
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

async function readWorkspace(page) {
  return page.evaluate(async () => {
    const topicId = localStorage.getItem('aibs-active-topic')
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction(['topics', 'events'], 'readonly')
    const topicRequest = tx.objectStore('topics').get(topicId)
    const eventsRequest = tx.objectStore('events').index('by-topic').getAll(topicId)
    const [topic, events] = await Promise.all([
      new Promise((resolve, reject) => { topicRequest.onsuccess = () => resolve(topicRequest.result); topicRequest.onerror = () => reject(topicRequest.error) }),
      new Promise((resolve, reject) => { eventsRequest.onsuccess = () => resolve(eventsRequest.result); eventsRequest.onerror = () => reject(eventsRequest.error) }),
    ])
    db.close()
    return { topic, events: events.sort((a, b) => a.seq - b.seq) }
  })
}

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
    const roundId = 'debate-follow-up-round'
    const topic = {
      id: 'debate-follow-up-topic', projectId: 'project-default', title: '自由辩论补问测试', createdAt: now, updatedAt: now,
      selectedAgentIds: ['deepseek', 'kimi'], seatOrder: ['deepseek', 'kimi'], activeStage: 'debate', chairmanId: 'deepseek',
      contextBrief: { version: 1, text: '旧版共享纪要：D 建议先验证企业研发场景。', updatedAt: now, sourceRoundIds: [roundId], authorId: 'deepseek' },
      deliveries: { deepseek: { briefVersion: 1, lastEventSeq: 3, mode: 'debate', updatedAt: now } },
      rounds: [{
        id: roundId, prompt: '@D 评估商业化路径。', createdAt: now, stage: 'debate', attachments: [],
        answers: { deepseek: { status: 'done', error: '', url: '', text: 'D 原回答：先验证研发项目经验沉淀。', html: '<p>D 原回答：先验证研发项目经验沉淀。</p>' } },
        moderation: { chairmanId: 'deepseek', text: '旧版首席纪要', html: '<p>旧版首席纪要</p>', createdAt: now },
      }],
    }
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['topics', 'events'], 'readwrite')
      tx.objectStore('topics').put(topic)
      const events = tx.objectStore('events')
      events.put({ id: `${roundId}:user`, topicId: topic.id, seq: 1, createdAt: now, actorType: 'user', actorId: 'user', seatCode: 'I', stage: 'debate', kind: 'message', text: topic.rounds[0].prompt, roundId, references: [], contextVersion: 1, status: 'done' })
      events.put({ id: `${roundId}:deepseek`, topicId: topic.id, seq: 2, createdAt: now, actorType: 'agent', actorId: 'deepseek', seatCode: 'D', stage: 'debate', kind: 'answer', text: topic.rounds[0].answers.deepseek.text, html: topic.rounds[0].answers.deepseek.html, roundId, references: [`${roundId}:user`], contextVersion: 1, status: 'done' })
      events.put({ id: `${roundId}:moderation`, topicId: topic.id, seq: 3, createdAt: now, actorType: 'agent', actorId: 'deepseek', seatCode: 'D', stage: 'debate', kind: 'moderation', text: '旧版首席纪要', html: '<p>旧版首席纪要</p>', roundId, references: [`${roundId}:user`, `${roundId}:deepseek`], contextVersion: 1, status: 'done' })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    localStorage.setItem('aibs-active-topic', topic.id)
    localStorage.setItem('aibs-active-project', topic.projectId)
  })
  await page.reload()
  const round = page.locator('.discussion-round').first()
  await round.locator('.answer-card[data-agent="deepseek"] .answer-status.done').waitFor()

  await page.evaluate(() => {
    window.__debateFollowUpAsks = []
    window.__debateFollowUpSyntheses = []
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_ASK') {
        window.__debateFollowUpAsks.push(message)
        return Promise.resolve({
          ok: true,
          round: {
            id: 'external-debate-follow-up', prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [], stage: 'debate',
            answers: { kimi: { status: 'done', text: 'K 的补问观点：应补充验证成本。', html: '<p>K 的补问观点：应补充验证成本。</p>', error: '', url: '' } },
          },
        })
      }
      if (message.type === 'AIBS_SYNTHESIZE') {
        window.__debateFollowUpSyntheses.push(message)
        const text = '## 研究目标与当前问题\n评估商业化路径。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n新版首席纪要：已纳入 K 的补问观点。\n\n## 共识与核心分歧\n先验证，但需补充成本。\n\n## 下一步与所需证据\n验证研发场景与成本。'
        return Promise.resolve({
          ok: true,
          round: {
            id: 'external-debate-follow-up-chief', prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
            answers: { deepseek: { status: 'done', text, html: '<p>新版首席纪要：已纳入 K 的补问观点。</p>', error: '', url: '' } },
          },
        })
      }
      return original(message)
    }
  })

  await round.getByRole('button', { name: '补问 Kimi', exact: true }).click()
  await round.locator('.answer-card[data-agent="kimi"] .answer-status.done').waitFor({ timeout: 15000 })
  await round.locator('.moderation-content').getByText(/新版首席纪要：已纳入 K 的补问观点/).waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: '发送', exact: true }).waitFor({ timeout: 15000 })

  const asks = await page.evaluate(() => window.__debateFollowUpAsks)
  const syntheses = await page.evaluate(() => window.__debateFollowUpSyntheses)
  assert.equal(asks.length, 1, '补问只发送一次普通问题')
  assert.deepEqual(asks[0].agentIds, ['kimi'])
  assert.match(asks[0].prompt, /评估商业化路径/)
  assert.doesNotMatch(asks[0].prompt, /@D/, '补问不得保留原来的路由对象')
  assert.equal(syntheses.length, 1, '补问完成后首席只更新一次纪要')
  assert.equal(syntheses[0].chairmanId, 'deepseek')
  assert.match(syntheses[0].prompt, /K 的补问观点：应补充验证成本/, '首席必须读取补问原文')
  assert.equal(await page.locator('.discussion-round').count(), 1, '补问与首席纪要更新均不得新增讨论轮次')
  assert.match(await round.locator('.answer-card[data-agent="deepseek"] .answer-content').innerText(), /D 原回答/, '原席位回答不得改变')

  const stored = await readWorkspace(page)
  assert.equal(stored.topic.contextBrief.version, 2)
  assert.equal(stored.topic.contextBrief.authorId, 'deepseek')
  assert.equal(stored.topic.rounds[0].answers.kimi.status, 'done')
  assert.match(stored.topic.rounds[0].moderation.text, /已纳入 K 的补问观点/)
  assert.match(stored.events.find((event) => event.id === 'debate-follow-up-round:kimi')?.text || '', /K 的补问观点/)
  assert.match(stored.events.find((event) => event.id === 'debate-follow-up-round:moderation')?.text || '', /新版首席纪要/)
  await round.screenshot({ path: path.join(output, 'debate-follow-up-moderation.png') })

  await page.reload()
  const restoredRound = page.locator('.discussion-round').first()
  await restoredRound.locator('.answer-card[data-agent="kimi"] .answer-status.done').waitFor({ timeout: 15000 })
  await restoredRound.locator('.moderation-content').getByText(/新版首席纪要：已纳入 K 的补问观点/).waitFor()
  assert.equal(await restoredRound.locator('.answer-seat-placeholder[data-agent="kimi"]').count(), 0)
  assert.deepEqual(errors, [])

  console.log(JSON.stringify({
    result: 'PASS',
    followUpOnlyTargetsMissingSeat: true,
    chiefReadsFollowUpAnswer: true,
    sharedBriefVersionUpdated: true,
    noNewDiscussionRound: true,
    answerAndModerationPersistAfterReload: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
