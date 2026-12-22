import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'minute-issue-vote-chrome-profile')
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

function recorderText(includeIssue) {
  return `## 研究目标与当前问题\n验证 AI 头脑风暴的商业化方向。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n【A】建议先聚焦研发部门；【B】建议先验证付费意愿。\n\n## 共识与核心分歧\n共识是先做小范围验证，客户优先级仍有分歧。\n\n## 下一步与所需证据\n${includeIssue ? '待裁决：是否先聚焦企业研发部门？' : '暂无新的待裁决问题。'}`
}

async function readTopic(page) {
  return page.evaluate(async () => {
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
    db.close()
    return topic
  })
}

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

  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    window.__minuteTestAsks = []
    window.__minuteTestSyntheses = []
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_ASK') {
        window.__minuteTestAsks.push(message)
        const isVote = Object.values(message.promptByAgent || {}).some((prompt) => String(prompt).includes('【表决格式】'))
        return Promise.resolve({
          ok: true,
          round: {
            id: `answer-${window.__minuteTestAsks.length}`,
            prompt: message.prompt,
            createdAt: new Date().toISOString(),
            attachments: [],
            answers: Object.fromEntries(message.agentIds.map((agentId, index) => [agentId, {
              status: 'done',
              text: isVote
                ? `表决：${index === 0 ? '赞成' : '反对'}\n理由：${index === 0 ? '研发部门更符合经验沉淀的切入点。' : '仍需先证明通用用户愿意付费。'}`
                : `${agentId === 'deepseek' ? '【A】建议先聚焦企业研发部门。' : '【B】建议先验证通用用户的付费意愿。'}`,
              html: '',
              error: '',
              url: '',
            }])),
          },
        })
      }
      if (message.type === 'AIBS_SYNTHESIZE') {
        window.__minuteTestSyntheses.push(message)
        const includeIssue = window.__minuteTestSyntheses.length === 1
        return Promise.resolve({
          ok: true,
          round: {
            id: `minutes-${window.__minuteTestSyntheses.length}`,
            prompt: message.prompt,
            createdAt: new Date().toISOString(),
            attachments: [],
            answers: {
              [message.chairmanId]: { status: 'done', text: includeIssue ? `## 研究目标与当前问题\n验证 AI 头脑风暴的商业化方向。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n【A】建议先聚焦研发部门；【B】建议先验证付费意愿。\n\n## 共识与核心分歧\n共识是先做小范围验证，客户优先级仍有分歧。\n\n## 下一步与所需证据\n待裁决：是否先聚焦企业研发部门？` : `## 研究目标与当前问题\n验证 AI 头脑风暴的商业化方向。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n【A】建议先聚焦研发部门；【B】建议先验证付费意愿。\n\n## 共识与核心分歧\n共识是先做小范围验证，客户优先级仍有分歧。\n\n## 下一步与所需证据\n暂无新的待裁决问题。`, html: '', error: '', url: '' },
            },
          },
        })
      }
      return original(message)
    }
  })

  await page.getByLabel('向所选 AI 席位提问').fill('如何验证 AI 头脑风暴的商业化方向？')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const firstRound = page.locator('.discussion-round').first()
  await firstRound.locator('.moderation-summary').waitFor({ timeout: 15000 })
  assert.equal(await firstRound.locator('.answer-status.done').count(), 2)
  assert.equal(await page.locator('.minutes-button small').innerText(), '1', '各抒己见首轮后应自动形成一个问题')
  assert.equal(await page.evaluate(() => window.__minuteTestSyntheses.length), 1, '首轮不需要点击求同存异')

  await page.getByLabel('向所选 AI 席位提问').fill('这是尚未发送的其他问题草稿。')
  await page.getByRole('button', { name: '会议纪要', exact: true }).click()
  const panel = page.locator('.topic-minutes-sheet')
  await panel.waitFor()
  await panel.locator('details[aria-label="待裁决问题列表"] summary').click()
  assert.equal(await panel.locator('.minutes-issue').count(), 1)
  assert.equal(await panel.getByLabel('问题 1 标题').inputValue(), '是否先聚焦企业研发部门？')
  await panel.getByRole('button', { name: '问题 1 发起投票', exact: true }).click()
  await panel.waitFor({ state: 'hidden' })

  const voteRound = page.locator('.discussion-round[data-stage="vote"]').last()
  await voteRound.locator('.vote-choice.no').waitFor({ timeout: 15000 })
  await voteRound.locator('.moderation-summary').waitFor({ timeout: 15000 })
  assert.equal(await voteRound.locator('.user-question').innerText(), '是否先聚焦企业研发部门？')
  assert.match(await voteRound.locator('.vote-totals').innerText(), /赞成 1[\s\S]*反对 1[\s\S]*弃权 0/)
  assert.equal(await page.getByLabel('向所选 AI 席位提问').inputValue(), '这是尚未发送的其他问题草稿。', '逐题投票不得清空输入框草稿')
  assert.equal(await page.locator('.mode-switch-button').count(), 2, '底部只保留两种工作模式')
  assert.equal(await page.getByRole('button', { name: '切换到投票表决模式', exact: true }).count(), 0)
  assert.equal(await page.getByRole('button', { name: '切换到各抒己见模式', exact: true }).getAttribute('aria-pressed'), 'true', '投票动作不得切换原工作模式')
  assert.equal(await page.evaluate(() => window.__minuteTestAsks.length), 2)
  assert.equal(await page.evaluate(() => window.__minuteTestSyntheses.length), 2)
  const secondSynthesis = await page.evaluate(() => window.__minuteTestSyntheses[1].prompt)
  assert.match(secondSynthesis, /已有结构化问题清单/)
  assert.match(secondSynthesis, /是否先聚焦企业研发部门？/)

  await voteRound.getByLabel(/我的裁决/).selectOption('revise')
  await voteRound.getByLabel(/裁决说明/).fill('修改后采纳：先聚焦研发部门，同时保留通用用户访谈作为对照。')
  await voteRound.getByRole('button', { name: '保存裁决与成果', exact: true }).click()
  await voteRound.getByText(/已裁决 · /).waitFor()

  await page.waitForFunction(async () => {
    const topicId = localStorage.getItem('aibs-active-topic') || 'default'
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topic = await new Promise((resolve) => {
      const request = db.transaction('topics', 'readonly').objectStore('topics').get(topicId)
      request.onsuccess = () => resolve(request.result)
    })
    db.close()
    return topic?.minutes?.issues?.[0]?.verdict?.decision === 'revise'
  })
  const stored = await readTopic(page)
  const storedVoteRound = stored.rounds.find((round) => round.stage === 'vote')
  const storedIssue = stored.minutes.issues[0]
  assert.equal(stored.minutes.issues.length, 1, '后续记录人纪要不得重复添加同一问题')
  assert.equal(storedIssue.status, 'decided')
  assert.equal(storedIssue.voteRoundId, storedVoteRound.id)
  assert.equal(storedVoteRound.minutesIssueId, storedIssue.id)
  assert.equal(storedVoteRound.returnStage, 'think')
  assert.equal(storedIssue.verdict.decision, 'revise')
  assert.match(storedIssue.verdict.note, /保留通用用户访谈作为对照/)
  assert.match(storedVoteRound.conclusion.markdown, /修改后采纳/)

  await page.getByRole('button', { name: '会议纪要', exact: true }).click()
  await panel.waitFor()
  await panel.locator('details[aria-label="待裁决问题列表"] summary').click()
  assert.equal(await panel.getByLabel('问题 1 状态').inputValue(), 'decided')
  assert.match(await panel.locator('.minutes-issue-verdict').innerText(), /我的裁决：修改后采纳[\s\S]*保留通用用户访谈作为对照/)
  await panel.screenshot({ path: path.join(output, 'minute-issue-verdict.png') })
  await panel.getByRole('button', { name: '问题 1 查看投票与裁决', exact: true }).click()
  await panel.waitFor({ state: 'hidden' })
  await voteRound.waitFor()

  await voteRound.getByRole('button', { name: '返回讨论', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: '切换到各抒己见模式', exact: true }).getAttribute('aria-pressed'), 'true')

  await page.getByRole('button', { name: '会议纪要', exact: true }).click()
  await panel.locator('details[aria-label="待裁决问题列表"] summary').click()
  await panel.getByRole('button', { name: '添加问题', exact: true }).click()
  await panel.getByLabel('问题 2 标题').fill('是否先开展小范围付费测试？')
  await panel.getByRole('button', { name: '保存纪要', exact: true }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent === '保存纪要' && button.disabled))
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })

  await page.getByLabel('向所选 AI 席位提问').fill('/投票表决')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const picker = page.getByRole('dialog', { name: '选择表决问题', exact: true })
  await picker.waitFor()
  assert.equal(await picker.locator('.vote-issue-choice').count(), 2)
  await picker.screenshot({ path: path.join(output, 'vote-command-picker.png') })
  await picker.getByRole('button', { name: 'Q2 是否先开展小范围付费测试？ 发起投票', exact: true }).click()
  await picker.waitFor({ state: 'hidden' })
  const commandVoteRound = page.locator('.discussion-round[data-stage="vote"]').last()
  await commandVoteRound.locator('.vote-choice.no').waitFor({ timeout: 15000 })
  await commandVoteRound.locator('.moderation-summary').waitFor({ timeout: 15000 })
  assert.equal(await commandVoteRound.locator('.user-question').innerText(), '是否先开展小范围付费测试？')
  assert.equal(await page.getByLabel('向所选 AI 席位提问').inputValue(), '')
  assert.equal(await page.getByRole('button', { name: '切换到各抒己见模式', exact: true }).getAttribute('aria-pressed'), 'true')
  const afterCommand = await readTopic(page)
  assert.equal(afterCommand.rounds.filter((round) => round.stage === 'vote').length, 2)
  assert.equal(afterCommand.rounds.filter((round) => round.stage === 'vote')[1].returnStage, 'think')

  await page.reload()
  await page.locator('.vote-table').first().waitFor()
  assert.equal(await page.locator('.vote-table').count(), 2)
  assert.equal(await page.getByRole('button', { name: '切换到各抒己见模式', exact: true }).getAttribute('aria-pressed'), 'true')
  await page.getByRole('button', { name: '会议纪要', exact: true }).click()
  await panel.waitFor()
  await panel.locator('details[aria-label="待裁决问题列表"] summary').click()
  assert.equal(await panel.locator('.minutes-issue').count(), 2)
  assert.equal(await panel.getByLabel('问题 1 状态').inputValue(), 'decided')
  assert.match(await panel.locator('.minutes-issue-verdict').innerText(), /修改后采纳/)
  assert.equal(await panel.getByRole('button', { name: '问题 1 查看投票与裁决', exact: true }).count(), 1)

  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  console.log(JSON.stringify({
    result: 'PASS',
    freshTopicFirstThinkAutoMinutes: true,
    issueVoteLinkedToRound: true,
    slashVoteCommandOpensIssuePicker: true,
    twoWorkModesOnly: true,
    returnStagePreserved: true,
    voteResultsCollected: true,
    verdictWrittenBackToIssue: true,
    composerDraftPreserved: true,
    duplicateIssuePrevented: true,
    indexedDBReadBack: true,
    survivesReload: true,
    consoleErrors: errors.length,
    notFound: missing.length,
  }, null, 2))
} finally {
  await context.close()
}
