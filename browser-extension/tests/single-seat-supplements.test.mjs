import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'single-seat-supplements-chrome-profile')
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
const notFound = []

async function readTopic(page, id) {
  return page.evaluate(async (topicId) => {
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
  }, id)
}

async function selectText(page, locator) {
  await locator.evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    const content = element.closest('.answer-content')
    content.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
  })
  await page.locator('.selection-toolbar').waitFor()
}

try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('response', (response) => { if (response.status() === 404) notFound.push(response.url()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  await page.evaluate(async () => {
    const now = new Date().toISOString()
    const answer = (text) => ({ status: 'done', text, html: `<p>${text}</p>`, error: '', url: '' })
    const topic = {
      id: 'single-seat-topic', projectId: 'project-default', title: '单席补充与话题分支测试', createdAt: now, updatedAt: now,
      selectedAgentIds: ['deepseek', 'kimi'], seatOrder: ['deepseek', 'kimi'], activeStage: 'think', recorderSeat: 'A', moderatorEnabled: true, deliveries: {},
      seatNicknames: { A: '老弟', B: '老K' }, seatRoles: { A: '质疑者', B: '规划者' }, seatSides: { A: 'red', B: 'blue' },
      rounds: [{
        id: 'single-seat-round', prompt: '怎样验证会议产品的首轮价值？', createdAt: now, stage: 'think',
        seatCodes: { deepseek: 'A', kimi: 'B' },
        answers: {
          deepseek: answer('先验证单席追问能否帮助研究者完善原观点。'),
          kimi: answer('先观察用户是否愿意保存并引用讨论结果。'),
        },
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
      events.put({ id: 'single-seat-round:user', topicId: topic.id, seq: 1, createdAt: now, actorType: 'user', actorId: 'user', seatCode: 'I', stage: 'think', kind: 'message', text: topic.rounds[0].prompt, roundId: 'single-seat-round', references: [], contextVersion: 0, status: 'done' })
      events.put({ id: 'single-seat-round:deepseek', topicId: topic.id, seq: 2, createdAt: now, actorType: 'agent', actorId: 'deepseek', seatCode: 'A', stage: 'think', kind: 'answer', text: topic.rounds[0].answers.deepseek.text, html: topic.rounds[0].answers.deepseek.html, roundId: 'single-seat-round', references: ['single-seat-round:user'], contextVersion: 0, status: 'done' })
      events.put({ id: 'single-seat-round:kimi', topicId: topic.id, seq: 3, createdAt: now, actorType: 'agent', actorId: 'kimi', seatCode: 'B', stage: 'think', kind: 'answer', text: topic.rounds[0].answers.kimi.text, html: topic.rounds[0].answers.kimi.html, roundId: 'single-seat-round', references: ['single-seat-round:user'], contextVersion: 0, status: 'done' })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    localStorage.setItem('aibs-active-topic', topic.id)
    localStorage.setItem('aibs-active-project', topic.projectId)
  })
  await page.reload()
  const sourceCard = page.locator('#single-seat-round-deepseek')
  await sourceCard.locator('.answer-card-body > .answer-content').waitFor()

  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    window.__supplementRequests = []
    window.__holdSupplement = false
    window.__failNextSupplement = false
    const response = (message, index) => ({
      ok: true,
      round: {
        id: `single-seat-result-${index}`, prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [], stage: 'think',
        answers: { [message.chairmanId]: { status: 'done', text: `第 ${index} 条单席补充结果`, html: `<p>第 ${index} 条单席补充结果</p>`, error: '', url: '' } },
      },
    })
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_NEW') return Promise.resolve({ ok: true })
      if (message.type !== 'AIBS_SYNTHESIZE') return original(message)
      window.__supplementRequests.push(message)
      const index = window.__supplementRequests.length
      if (window.__holdSupplement) {
        return new Promise((resolve) => {
          window.__releaseSupplement = () => resolve(response(message, index))
        })
      }
      if (window.__failNextSupplement) {
        window.__failNextSupplement = false
        return Promise.resolve({ ok: false, error: '模拟网页暂时失败', round: { id: `single-seat-error-${index}`, prompt: message.prompt, createdAt: new Date().toISOString(), answers: { [message.chairmanId]: { status: 'error', text: '', html: '', error: '模拟网页暂时失败', url: '' } } } })
      }
      return Promise.resolve(response(message, index))
    }
  })

  await selectText(page, sourceCard.locator('.answer-card-body > .answer-content p'))
  await page.evaluate(() => { window.__holdSupplement = true })
  await page.getByRole('button', { name: '追问', exact: true }).click()
  await page.waitForFunction(() => window.__supplementRequests.length === 1)
  await sourceCard.locator('.answer-supplement.followup.running').waitFor()
  assert.equal(await page.locator('.discussion-round').count(), 1, '单席追问不得新增会议轮次')
  assert.equal(await page.getByLabel('向所选 AI 席位提问').isDisabled(), false, '等待单席补充时主输入框仍应可用')
  assert.match(await sourceCard.locator('.answer-card-body > .answer-content').innerText(), /先验证单席追问能否帮助研究者完善原观点。/)
  let request = await page.evaluate(() => window.__supplementRequests[0])
  assert.equal(request.chairmanId, 'deepseek')
  assert.equal(request.topicId, 'single-seat-topic::supplement:single-seat-round:deepseek')
  assert.match(request.prompt, /【本次追问指令】/)
  assert.doesNotMatch(request.prompt, /先观察用户是否愿意保存并引用讨论结果。/, '单席任务不得携带另一席回答')
  await page.evaluate(() => { window.__holdSupplement = false; window.__releaseSupplement() })
  await sourceCard.locator('.answer-supplement.followup.done').waitFor()

  for (const [action, className, instruction] of [['解释', 'explain', '【本次解释指令】'], ['求证', 'verify', '【本次求证指令】']]) {
    await selectText(page, sourceCard.locator('.answer-card-body > .answer-content p'))
    await page.getByRole('button', { name: action, exact: true }).click()
    await sourceCard.locator(`.answer-supplement.${className}.done`).waitFor()
  }
  assert.equal(await page.locator('.discussion-round').count(), 1)
  assert.deepEqual(await sourceCard.locator('.answer-supplement').evaluateAll((items) => items.map((item) => item.dataset.supplementKind)), ['followup', 'explain', 'verify'])
  assert.equal(await page.evaluate(() => window.__supplementRequests.length), 3)
  assert.equal(await page.evaluate(() => window.__supplementRequests.every((item) => item.chairmanId === 'deepseek')), true)
  assert.equal(await page.evaluate(() => window.__supplementRequests.filter((item) => item.chairmanId === 'kimi').length), 0, '不得请求另一席位')
  const verifyRequest = await page.evaluate(() => window.__supplementRequests[2])
  assert.match(verifyRequest.prompt, /搜索并核验/)
  assert.match(verifyRequest.prompt, /【事实】【推断】【猜测】/)
  assert.match(verifyRequest.prompt, /【此前追问】/, '连续补充应携带此前单席结果')

  await sourceCard.getByRole('button', { name: '收起单席补充', exact: true }).click()
  assert.equal(await sourceCard.locator('.answer-supplement').count(), 0)
  await sourceCard.getByRole('button', { name: '展开单席补充', exact: true }).click()
  assert.equal(await sourceCard.locator('.answer-supplement').count(), 3)
  await page.screenshot({ path: path.join(output, 'single-seat-supplements.png') })

  await page.reload()
  const restoredCard = page.locator('#single-seat-round-deepseek')
  await restoredCard.locator('.answer-supplement').first().waitFor()
  assert.equal(await restoredCard.locator('.answer-supplement').count(), 3, '刷新后必须保留全部补充')
  assert.match(await restoredCard.locator('.answer-card-body > .answer-content').innerText(), /先验证单席追问能否帮助研究者完善原观点。/)

  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    window.__supplementRequests = []
    window.__failNextSupplement = false
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_NEW') return Promise.resolve({ ok: true })
      if (message.type !== 'AIBS_SYNTHESIZE') return original(message)
      window.__supplementRequests.push(message)
      const index = window.__supplementRequests.length
      if (window.__failNextSupplement) {
        window.__failNextSupplement = false
        return Promise.resolve({ ok: true, round: { id: `single-seat-error-${index}`, prompt: message.prompt, createdAt: new Date().toISOString(), answers: { [message.chairmanId]: { status: 'error', text: '', html: '', error: '模拟网页暂时失败', url: '' } } } })
      }
      return Promise.resolve({ ok: true, round: { id: `single-seat-retry-${index}`, prompt: message.prompt, createdAt: new Date().toISOString(), answers: { [message.chairmanId]: { status: 'done', text: '失败后的独立重试已成功', html: '<p>失败后的独立重试已成功</p>', error: '', url: '' } } } })
    }
  })

  const verifySupplement = restoredCard.locator('.answer-supplement.verify')
  await selectText(page, verifySupplement.locator('.answer-supplement-content p'))
  await page.getByRole('button', { name: '赞同', exact: true }).click()
  await restoredCard.locator('.answer-annotation.agree').waitFor()
  let stored = await readTopic(page, 'single-seat-topic')
  const verifyId = await verifySupplement.getAttribute('id')
  const supplementAnnotation = stored.rounds[0].annotations.find((item) => item.stance === 'agree')
  assert.equal(supplementAnnotation.supplementId, verifyId, '补充回答批注必须关联对应补充段')
  assert.equal(await page.evaluate(() => window.__supplementRequests.length), 0, '记录态度不得调用 AI')
  assert.equal(await page.locator('.discussion-round').count(), 1)

  await page.evaluate(() => { window.__failNextSupplement = true })
  await selectText(page, restoredCard.locator('.answer-card-body > .answer-content p'))
  await page.getByRole('button', { name: '追问', exact: true }).click()
  const failedSupplement = restoredCard.locator('.answer-supplement.followup.error')
  await failedSupplement.waitFor()
  assert.equal(await page.locator('.discussion-round').count(), 1)
  await failedSupplement.getByRole('button', { name: '重试追问', exact: true }).click()
  await restoredCard.locator('.answer-supplement.followup.done').last().getByText('失败后的独立重试已成功').waitFor()
  assert.equal(await restoredCard.locator('.answer-supplement').count(), 4, '重试应更新失败补充而不是重复追加')
  assert.equal(await page.locator('.discussion-round').count(), 1)

  const requestCountBeforeBranch = await page.evaluate(() => window.__supplementRequests.length)
  await selectText(page, restoredCard.locator('.answer-card-body > .answer-content p'))
  await page.getByRole('button', { name: '开新话题', exact: true }).click()
  await page.getByText('从一个值得想清楚的问题开始').waitFor()
  assert.equal(await page.locator('.composer-quote').count(), 1, '子话题应带入选中原文')
  assert.equal(await page.getByLabel('向所选 AI 席位提问').inputValue(), '', '创建子话题不得自动发送')
  assert.equal(await page.evaluate(() => window.__supplementRequests.length), requestCountBeforeBranch, '创建子话题不得调用 AI')
  assert.equal(await page.locator('.topic-row.topic-branch').count(), 1)
  assert.equal(await page.getByRole('button', { name: '来源话题', exact: true }).count(), 1)
  const allTopics = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topics = await new Promise((resolve, reject) => {
      const request = db.transaction('topics', 'readonly').objectStore('topics').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return topics
  })
  const branch = allTopics.find((topic) => topic.parentTopicId === 'single-seat-topic')
  assert.ok(branch)
  assert.equal(branch.rounds.length, 0)
  assert.equal(branch.activeStage, 'think')
  assert.deepEqual(branch.selectedAgentIds, ['deepseek', 'kimi'])
  assert.deepEqual(branch.seatRoles, { A: '质疑者', B: '规划者' })
  assert.equal(branch.branchFrom.roundId, 'single-seat-round')
  assert.equal(branch.branchFrom.agentId, 'deepseek')
  assert.match(branch.branchFrom.quote, /先验证单席追问/)
  assert.equal(allTopics.find((topic) => topic.id === 'single-seat-topic').rounds[0].annotations.some((item) => item.id === branch.id), false)
  await page.screenshot({ path: path.join(output, 'single-seat-branch-topic.png') })

  await page.getByRole('button', { name: '来源话题', exact: true }).click()
  await page.locator('#single-seat-round-deepseek').waitFor()
  assert.equal(await page.locator('.conversation-title-copy strong').innerText(), '单席补充与话题分支测试')
  assert.equal(await page.locator('.discussion-round').count(), 1)
  assert.match(await page.locator('#single-seat-round-deepseek').getAttribute('class'), /source-located/, '返回来源话题应定位原回答卡片')

  stored = await readTopic(page, 'single-seat-topic')
  assert.equal(stored.rounds.length, 1)
  assert.equal(stored.rounds[0].answers.deepseek.text, '先验证单席追问能否帮助研究者完善原观点。')
  assert.equal(stored.rounds[0].answers.kimi.text, '先观察用户是否愿意保存并引用讨论结果。')
  assert.equal(stored.rounds[0].answers.deepseek.supplements.length, 4)
  assert.deepEqual(errors, [], `浏览器错误：${errors.join('\n')}`)
  assert.deepEqual(notFound, [], `资源 404：${notFound.join('\n')}`)
  console.log('single-seat supplements: passed')
} finally {
  await context.close()
}
