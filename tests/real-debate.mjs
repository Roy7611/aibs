import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const output = path.join(root, 'test-results')
await fs.mkdir(output, { recursive: true })
const extensionId = 'fenkbcngmbbdpcandmdffhikjhngjdfl'
const reuseTopicId = process.env.AIBS_TOPIC_ID || ''
const readOnly = process.env.AIBS_READ_ONLY === '1'
const browser = await chromium.connectOverCDP(process.env.AIBS_CDP || 'http://127.0.0.1:9223')
const context = browser.contexts()[0]
const errors = []
const workspace = await context.newPage()
workspace.on('pageerror', (error) => errors.push(error.message))
workspace.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })

async function send(question) {
  const composer = workspace.getByLabel('向所选 AI 席位提问')
  await composer.fill(question)
  await workspace.getByRole('button', { name: '发送', exact: true }).click()
  await workspace.waitForFunction(() => document.querySelector('textarea[aria-label="向所选 AI 席位提问"]')?.disabled)
  await workspace.waitForFunction(() => document.querySelector('textarea[aria-label="向所选 AI 席位提问"]') && !document.querySelector('textarea[aria-label="向所选 AI 席位提问"]').disabled, null, { timeout: 300000 })
}

async function currentRound() {
  return workspace.locator('.discussion-round').last().evaluate((round) => ({
    id: round.id,
    stage: round.getAttribute('data-stage'),
    question: round.querySelector('.user-question')?.textContent || '',
    answers: Object.fromEntries([...round.querySelectorAll('.answer-card')].map((card) => [card.getAttribute('data-agent'), {
      status: card.querySelector('.answer-status')?.textContent?.trim() || '',
      text: card.querySelector('.answer-content')?.textContent?.trim() || '',
      error: card.querySelector('.answer-error')?.textContent?.trim() || '',
    }])),
    moderation: round.querySelector('.moderation-content')?.textContent?.trim() || '',
    notice: document.querySelector('.workspace-notice')?.textContent?.trim() || '',
  }))
}

try {
  await workspace.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  let topicId = ''
  let diagnosis
  let think = null
  if (reuseTopicId) {
    topicId = reuseTopicId
    await workspace.evaluate((id) => localStorage.setItem('aibs-active-topic', id), topicId)
    await workspace.reload()
    await workspace.getByLabel('向所选 AI 席位提问').waitFor()
  } else {
    await workspace.getByRole('button', { name: '新话题', exact: true }).click()
    await workspace.getByText('从一个值得想清楚的问题开始').waitFor()
    topicId = await workspace.evaluate(() => localStorage.getItem('aibs-active-topic'))
  }
  diagnosis = await workspace.evaluate((id) => chrome.runtime.sendMessage({
    type: 'AIBS_DIAGNOSE', topicId: id, agentIds: ['deepseek', 'kimi'],
  }), topicId)
  console.log(JSON.stringify({ step: 'diagnosis', topicId, diagnosis }, null, 2))
  assert.equal(diagnosis.ok, true, `真实网页未就绪：${JSON.stringify(diagnosis)}`)

  if (!reuseTopicId) {
    const thinkQuestion = '研发四向车调度原型时，应先优化任务分配还是路径规划？请独立选择其一，给出两条理由和一项验证指标，控制在250字内。'
    await send(thinkQuestion)
    think = await currentRound()
    assert.equal(Object.keys(think.answers).length, 2)
    assert.ok(Object.values(think.answers).every((answer) => answer.text && !answer.error), JSON.stringify(think))
  }
  const previousRoundCount = await workspace.locator('.discussion-round').count()
  const previousModerationCount = await workspace.locator('.moderation-summary').count()

  await workspace.getByRole('button', { name: '切换到自由辩论模式', exact: true }).click()
  await workspace.getByText('记录人 老弟 · 会议纪要', { exact: true }).waitFor()
  const debateQuestion = process.env.AIBS_DEBATE_QUESTION || '请针对对方上一轮的选择和理由进行回应：指出一个你不同意的点和一条依据；若对方改变了你的判断，请明确说明。不要重复自己的原答案，控制在220字内。'
  if (!readOnly) await send(debateQuestion)
  const debate = await currentRound()
  assert.equal(Object.keys(debate.answers).length, 2)
  assert.ok(Object.values(debate.answers).every((answer) => answer.text && !answer.error), JSON.stringify(debate))
  assert.ok(debate.moderation, `未生成主持小结：${debate.notice}`)
  for (const heading of ['研究目标与当前问题', '用户确认与裁决', '各方关键立场与依据', '共识与核心分歧', '下一步与所需证据']) assert.ok(debate.moderation.includes(heading), `记录人纪要缺少“${heading}”：${debate.moderation}`)
  assert.ok(!debate.moderation.includes('本轮没有新增信息'), `主持小结出现前后矛盾：${debate.moderation}`)

  const stored = await workspace.evaluate(async (id) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topic = await new Promise((resolve, reject) => {
      const request = db.transaction('topics', 'readonly').objectStore('topics').get(id)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const events = await new Promise((resolve, reject) => {
      const request = db.transaction('events', 'readonly').objectStore('events').index('by-topic').getAll(id)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return { rounds: topic.rounds.length, moderationEvents: events.filter((event) => event.id.endsWith(':moderation')).length }
  }, topicId)
  assert.deepEqual(stored, { rounds: previousRoundCount + (readOnly ? 0 : 1), moderationEvents: previousModerationCount + (readOnly ? 0 : 1) })
  await workspace.locator('.moderation-summary').last().scrollIntoViewIfNeeded()
  await workspace.screenshot({ path: path.join(output, `real-debate-moderation${reuseTopicId ? '-followup' : ''}.png`), fullPage: false })
  const result = { result: 'PASS', topicId, diagnosis, think, debate, stored, consoleErrors: errors }
  await fs.writeFile(path.join(output, `real-debate-result${reuseTopicId ? '-followup' : ''}.json`), JSON.stringify(result, null, 2), 'utf8')
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  const snapshot = await currentRound().catch(() => null)
  await workspace.screenshot({ path: path.join(output, 'real-debate-failure.png'), fullPage: false }).catch(() => {})
  console.error(JSON.stringify({ result: 'FAIL', error: error instanceof Error ? error.message : String(error), snapshot, consoleErrors: errors }, null, 2))
  process.exitCode = 1
} finally {
  await browser.close()
}
