import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'background-recorder-chrome-profile')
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

function recorderText(version) {
  return `## 研究目标与当前问题\n后台整理第 ${version} 版。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n保留第 ${version} 轮各方观点。\n\n## 共识与核心分歧\n继续验证。\n\n## 下一步与所需证据\n待裁决：第 ${version} 轮是否需要补充证据？`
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

  await page.evaluate((firstRecorderText) => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    window.__backgroundAsks = []
    window.__backgroundSyntheses = []
    window.__backgroundRecorderResolvers = []
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_ASK') {
        window.__backgroundAsks.push(message)
        return Promise.resolve({
          ok: true,
          round: {
            id: `background-answer-${window.__backgroundAsks.length}`,
            prompt: message.prompt,
            createdAt: new Date().toISOString(),
            attachments: [],
            answers: Object.fromEntries(message.agentIds.map((agentId, index) => [agentId, {
              status: 'done', text: `第 ${window.__backgroundAsks.length} 轮席位 ${index + 1} 的回答。`, html: '', error: '', url: '',
            }])),
          },
        })
      }
      if (message.type === 'AIBS_SYNTHESIZE') {
        window.__backgroundSyntheses.push(message)
        const version = window.__backgroundSyntheses.length
        return new Promise((resolve) => {
          window.__backgroundRecorderResolvers.push(() => resolve({
            ok: true,
            round: {
              id: `background-recorder-${version}`,
              prompt: message.prompt,
              createdAt: new Date().toISOString(),
              attachments: [],
              answers: {
                [message.chairmanId]: {
                  status: 'done',
                  text: version === 1 ? firstRecorderText : firstRecorderText.replaceAll('1', String(version)),
                  html: '', error: '', url: '',
                },
              },
            },
          }))
        })
      }
      return original(message)
    }
  }, recorderText(1))

  const composer = page.getByLabel('向所选 AI 席位提问')
  await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).click()
  await composer.fill('第一轮：判断目标客户。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const firstRound = page.locator('.discussion-round').first()
  await firstRound.locator('.answer-status.done').first().waitFor({ timeout: 15000 })
  await firstRound.locator('.moderation-pending').waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: '发送', exact: true }).waitFor({ timeout: 15000 })
  assert.equal(await composer.isDisabled(), false, '记录人整理期间输入框必须可用')
  assert.match(await firstRound.locator('.moderation-pending').innerText(), /后台整理.*继续开会/)

  const topicId = await page.evaluate(() => localStorage.getItem('aibs-active-topic') || 'default')
  const firstSynthesis = await page.evaluate(() => window.__backgroundSyntheses[0])
  assert.equal(firstSynthesis.topicId, `${topicId}::recorder`, '记录人必须使用独立后台会话')
  assert.equal(firstSynthesis.projectName, '我的项目', '记录人后台会话也必须同步所属项目')
  assert.equal(await page.evaluate(() => window.__backgroundAsks[0].topicId), topicId)
  assert.equal(await page.evaluate(() => window.__backgroundAsks[0].projectName), '我的项目', '普通发问必须传递所属项目')

  await composer.fill('第二轮：记录人尚未完成也要继续讨论。')
  await page.screenshot({ path: path.join(output, 'background-recorder-nonblocking.png'), fullPage: true })
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const secondRound = page.locator('.discussion-round').nth(1)
  await secondRound.locator('.answer-status.done').first().waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: '发送', exact: true }).waitFor({ timeout: 15000 })
  assert.equal(await page.evaluate(() => window.__backgroundAsks.length), 2, '第一位记录人未返回时仍应发送第二轮')
  assert.equal(await page.evaluate(() => window.__backgroundSyntheses.length), 1, '第二位记录人任务应排队，不得并发覆盖')
  assert.match(await page.evaluate(() => window.__backgroundAsks[1].promptByAgent.deepseek), /记录人共享纪要[\s\S]*暂不可用。不要虚构其他席位观点/)

  await page.evaluate(() => window.__backgroundRecorderResolvers[0]())
  await firstRound.locator('.moderation-summary').waitFor({ timeout: 15000 })
  await page.waitForFunction(() => window.__backgroundSyntheses.length === 2, { timeout: 15000 })
  assert.equal(await composer.isDisabled(), false, '后台接续整理第二轮时输入框仍应可用')
  await page.evaluate(() => window.__backgroundRecorderResolvers[1]())
  await secondRound.locator('.moderation-summary').waitFor({ timeout: 15000 })
  await page.locator('.moderation-pending').waitFor({ state: 'hidden', timeout: 15000 })

  const stored = await page.evaluate(async () => {
    const id = localStorage.getItem('aibs-active-topic') || 'default'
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
    db.close()
    return topic
  })
  assert.equal(stored.rounds.length, 2)
  assert.match(stored.rounds[0].moderation.text, /后台整理第 1 版/)
  assert.match(stored.rounds[1].moderation.text, /后台整理第 2 版/)
  assert.equal(stored.contextBrief.version, 2)
  assert.deepEqual(stored.minutes.issues.map((issue) => issue.title), [
    '第 1 轮是否需要补充证据？',
    '第 2 轮是否需要补充证据？',
  ], '后台纪要完成后应自动形成可投票的结构化问题')
  assert.ok(stored.minutes.issues.every((issue) => issue.sourceType === 'recorder'))
  assert.deepEqual(errors, [])

  console.log(JSON.stringify({
    result: 'PASS',
    composerUnlockedWhileRecorderPending: true,
    nextRoundSentBeforeRecorderFinished: true,
    recorderUsesIndependentSession: true,
    recorderJobsQueuedPerTopic: true,
    missingBriefDoesNotBlockOrFabricate: true,
    moderationWrittenBackToCorrectRounds: true,
    contextBriefAdvancedSequentially: true,
    recorderIssuesAutomaticallyStructured: true,
    consoleErrors: errors.length,
  }, null, 2))
} catch (error) {
  const currentPage = context.pages().at(-1)
  if (currentPage) await currentPage.screenshot({ path: path.join(output, 'background-recorder-failure.png'), fullPage: true })
  console.error('后台记录人回归错误：', JSON.stringify({ errors }))
  throw error
} finally {
  await context.close()
}
