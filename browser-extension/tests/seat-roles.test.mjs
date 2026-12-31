import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'seat-roles-chrome-profile')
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
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()
  await page.locator('.topbar').screenshot({ path: path.join(output, 'seat-neutral-default.png') })

  await page.getByRole('button', { name: '席位与角色', exact: true }).click()
  assert.equal(await page.getByLabel('席位 A 的当前 AI').inputValue(), 'deepseek')
  assert.equal(await page.getByLabel('席位 B 的当前 AI').inputValue(), 'kimi')
  assert.equal(await page.getByLabel('席位 A 的角色').inputValue(), '')
  assert.equal(await page.getByLabel('席位 A 的昵称').inputValue(), '老弟')
  assert.equal(await page.getByLabel('席位 B 的昵称').inputValue(), '老K')
  assert.equal(await page.getByLabel('席位 A 的辩论阵营').inputValue(), '', '未设置时必须是中立')
  assert.equal(await page.getByLabel('席位 B 的辩论阵营').inputValue(), '', '未设置时必须是中立')
  assert.equal(await page.locator('.seat-button.selected.side-red, .seat-button.selected.side-blue').count(), 0, '中立席位不得自动分红蓝')
  assert.equal(await page.getByLabel('指定席位 A 为记录人').isChecked(), true)
  await page.getByLabel('席位 A 的辩论阵营').selectOption('red')
  await page.getByLabel('席位 B 的辩论阵营').selectOption('blue')
  await page.getByLabel('席位 A 的角色').fill('质疑者')
  await page.getByLabel('席位 B 的角色').fill('取证者')
  await page.getByLabel('指定席位 B 为记录人').check()
  await page.getByRole('button', { name: '保存席位设置', exact: true }).click()
  assert.match(await page.locator('.seat-button[data-agent="deepseek"] .seat-label').textContent(), /DeepSeek[\s\S]*A·老弟·质疑者/)
  assert.match(await page.locator('.seat-button[data-agent="kimi"] .seat-label').textContent(), /Kimi[\s\S]*B·老K·取证者/)

  await page.evaluate(() => {
    window.__seatRoleAsks = []
    window.__seatRoleSyntheses = []
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_SYNTHESIZE') {
        window.__seatRoleSyntheses.push(message)
        const text = '## 研究目标与当前问题\n记录人整理的共享纪要。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n【A】保留质疑。\n\n## 共识与核心分歧\n仍需取证。\n\n## 下一步与所需证据\n补充证据。'
        return Promise.resolve({
          ok: true,
          round: {
            id: `recorder-${window.__seatRoleSyntheses.length}`, prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
            answers: { [message.chairmanId]: { status: 'done', text, html: '<p>记录人整理的共享纪要</p>', error: '', url: '' } },
          },
        })
      }
      if (message.type !== 'AIBS_ASK') return Promise.resolve({ ok: true })
      window.__seatRoleAsks.push(message)
      return Promise.resolve({
        ok: true,
        round: {
          id: `seat-${window.__seatRoleAsks.length}`, prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
          answers: Object.fromEntries(message.agentIds.map((agentId) => [agentId, { status: 'done', text: `${agentId} 的席位观点`, html: `<p>${agentId} 的席位观点</p>`, error: '', url: '' }])),
        },
      })
    }
  })

  await page.getByLabel('向所选 AI 席位提问').fill('@A 请先质疑方案。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.answer-status.done').waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: '发送', exact: true }).waitFor({ timeout: 15000 })
  let asks = await page.evaluate(() => window.__seatRoleAsks)
  assert.equal(asks.length, 1)
  assert.deepEqual(asks[0].agentIds, ['deepseek'])
  const firstPrompt = asks[0].promptByAgent.deepseek
  assert.match(firstPrompt, /席位 `A·老弟`。你的讨论角色是“质疑者”/)
  assert.match(firstPrompt, /`B·老K`=席位 B，昵称“老K”，角色“取证者”，会议记录人/)
  assert.doesNotMatch(firstPrompt, /DeepSeek|Kimi|Google AI/)

  await page.getByRole('button', { name: '席位与角色', exact: true }).click()
  await page.getByLabel('席位 A 的当前 AI').selectOption('google')
  assert.equal(await page.getByLabel('席位 A 的角色').inputValue(), '质疑者')
  assert.equal(await page.getByLabel('指定席位 B 为记录人').isChecked(), true)
  await page.getByRole('dialog').screenshot({ path: path.join(output, 'seat-roles.png') })
  await page.getByRole('button', { name: '保存席位设置', exact: true }).click()
  const swapped = await readTopic(page)
  assert.equal(swapped.seatRoles.A, '质疑者')
  assert.equal(swapped.seatRoles.B, '取证者')
  assert.equal(swapped.seatNicknames.A, '老弟')
  assert.equal(swapped.seatNicknames.B, '老K')
  assert.equal(swapped.seatSides.A, 'red')
  assert.equal(swapped.seatSides.B, 'blue')
  assert.equal(swapped.rounds[0].seatSides.deepseek, 'red')
  assert.equal(swapped.rounds[0].seatSides.kimi, 'blue')
  assert.equal(swapped.recorderSeat, 'B')
  assert.deepEqual(swapped.selectedAgentIds, ['google', 'kimi'])
  assert.deepEqual(swapped.seatOrder, ['google', 'kimi'])
  assert.equal(swapped.deliveries.google, undefined)
  assert.equal(swapped.rounds[0].seatCodes.deepseek, 'A')
  assert.match(await page.locator('.seat-button[data-agent="google"] .seat-label').textContent(), /Google AI[\s\S]*A·老弟·质疑者/)

  await page.getByLabel('向所选 AI 席位提问').fill('@A 接手后继续。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.discussion-round').nth(1).locator('.answer-status.done').waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: '发送', exact: true }).waitFor({ timeout: 15000 })
  asks = await page.evaluate(() => window.__seatRoleAsks)
  assert.deepEqual(asks[1].agentIds, ['google'])
  const handoffPrompt = asks[1].promptByAgent.google
  assert.match(handoffPrompt, /你的讨论角色是“质疑者”/)
  assert.match(handoffPrompt, /【独立上下文】/)
  assert.match(handoffPrompt, /deepseek 的席位观点/, '换入的 AI 必须接手同席位历史')
  assert.doesNotMatch(handoffPrompt, /DeepSeek|Kimi|Google AI/)

  await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).click()
  await page.getByLabel('向所选 AI 席位提问').fill('@A 请根据记录人纪要继续质疑。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.discussion-round').nth(2).locator('.moderation-summary').waitFor({ timeout: 15000 })
  const syntheses = await page.evaluate(() => window.__seatRoleSyntheses)
  assert.equal(syntheses.length, 3, '三轮有效回答都应由指定记录人在后台整理')
  asks = await page.evaluate(() => window.__seatRoleAsks)
  const debatePrompt = asks[2].promptByAgent.google
  assert.match(debatePrompt, /【本轮辩论阵营】[\s\S]*`A·老弟`=红方/)
  assert.match(debatePrompt, /`B·老K`=蓝方/)
  assert.doesNotMatch(debatePrompt, /DeepSeek|Kimi|Google AI/)
  for (const synthesis of syntheses) {
    assert.equal(synthesis.chairmanId, 'kimi', '记录人必须始终是用户指定的 B 席位当前 AI')
    assert.match(synthesis.prompt, /记录人，席位 `B·老K`/)
    assert.match(synthesis.prompt, /`A·老弟`=席位 A，昵称“老弟”，角色“质疑者”，红方/)
  }
  const debated = await readTopic(page)
  assert.equal(debated.contextBrief.authorId, 'kimi')
  assert.equal(debated.contextBrief.authorSeat, 'B')
  assert.equal(debated.recorderSeat, 'B')
  assert.match(await page.locator('.moderator-toggle').innerText(), /记录人 · B/)

  await page.reload()
  await page.locator('.discussion-round').nth(2).locator('.moderation-summary').waitFor()
  await page.getByRole('button', { name: '席位与角色', exact: true }).click()
  assert.equal(await page.getByLabel('席位 A 的当前 AI').inputValue(), 'google')
  assert.equal(await page.getByLabel('席位 A 的角色').inputValue(), '质疑者')
  assert.equal(await page.getByLabel('席位 B 的角色').inputValue(), '取证者')
  assert.equal(await page.getByLabel('席位 A 的昵称').inputValue(), '老弟')
  assert.equal(await page.getByLabel('席位 A 的辩论阵营').inputValue(), 'red')
  assert.equal(await page.getByLabel('指定席位 B 为记录人').isChecked(), true)
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: '席位与角色', exact: true }).click()
  await page.getByLabel('席位 A 的当前 AI').selectOption('deepseek')
  await page.getByLabel('席位 B 的当前 AI').selectOption('google')
  await page.getByRole('button', { name: '保存席位设置', exact: true }).click()
  const reassigned = await readTopic(page)
  assert.deepEqual(reassigned.selectedAgentIds, ['deepseek', 'google'])
  assert.deepEqual(reassigned.seatOrder, ['deepseek', 'google'])
  assert.equal(reassigned.seatRoles.A, '质疑者')
  assert.equal(reassigned.seatRoles.B, '取证者')
  assert.equal(reassigned.recorderSeat, 'B')
  assert.equal(reassigned.deliveries.deepseek, undefined, '多席换入的 AI 不得沿用其他席位游标')
  assert.equal(reassigned.deliveries.google, undefined, '换到其他席位的 AI 也必须清除旧游标')
  assert.equal(reassigned.rounds[0].seatCodes.deepseek, 'A', '历史轮次席位快照不得被换人改写')

  await page.getByRole('button', { name: '新话题', exact: true }).click()
  await page.getByRole('button', { name: '创建话题', exact: true }).click()
  await page.getByText('从一个值得想清楚的问题开始').waitFor()
  await page.getByRole('button', { name: '席位与角色', exact: true }).click()
  assert.equal(await page.getByLabel('席位 A 的当前 AI').inputValue(), 'deepseek')
  assert.equal(await page.getByLabel('席位 A 的角色').inputValue(), '', '角色按话题隔离')
  assert.equal(await page.getByLabel('指定席位 A 为记录人').isChecked(), true)
  assert.deepEqual(errors, [])

  console.log(JSON.stringify({
    result: 'PASS',
    positionalSeats: true,
    rolesBoundToSeats: true,
    userDesignatedRecorder: true,
    seatHistoryHandoffAfterSwap: true,
    modelNamesHiddenFromPrompts: true,
    persistenceAndTopicIsolation: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
