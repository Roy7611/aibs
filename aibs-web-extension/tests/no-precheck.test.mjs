import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const profile = path.join(root, 'test-results', 'no-precheck-profile')
await fs.rm(profile, { recursive: true, force: true })
const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: [`--disable-extensions-except=${path.join(root, 'dist-extension')}`, `--load-extension=${path.join(root, 'dist-extension')}`],
})

try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  // Obsolete persisted light states must not be replayed; current seats start as undetected.
  await page.evaluate(() => {
    localStorage.setItem('aibs-seat-status-v1', JSON.stringify({
      deepseek: { agentId: 'deepseek', ok: false, status: 'checking' },
      kimi: { agentId: 'kimi', ok: true, status: 'ready' },
    }))
    window.__diagnosisCalls = 0
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_DIAGNOSE') window.__diagnosisCalls += 1
      return original(message)
    }
  })
  await page.reload()
  await page.getByText('从一个值得想清楚的问题开始').waitFor()
  await page.evaluate(() => {
    window.__diagnosisCalls = 0
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_DIAGNOSE') window.__diagnosisCalls += 1
      return original(message)
    }
  })

  assert.equal(await page.getByRole('button', { name: '连线检测', exact: true }).count(), 1)
  assert.equal(await page.locator('.project-topic-add svg.lucide-message-square-plus').count(), 1, '项目右侧的新话题使用消息框加号图标')
  assert.equal(await page.locator('.project-add-button svg.lucide-plus').count(), 1, '新建项目仍保留普通加号图标')
  assert.equal(await page.locator('.seat-connection').count(), 0)
  assert.equal(await page.locator('.seat-status-dot').count(), 2, '仅已入会席位显示状态灯')
  assert.equal(await page.locator('.seat-status-dot.unchecked').count(), 2)
  assert.equal(await page.locator('.seat-status-dot.ready').count(), 0, '旧存储不得直接恢复为绿灯')
  const tabsBefore = await page.evaluate(async () => (await chrome.tabs.query({})).length)
  const doubao = page.locator('.seat-button[data-agent="doubao"]')
  await doubao.click()
  await page.waitForFunction(() => document.querySelector('.seat-button[data-agent="doubao"]')?.getAttribute('aria-pressed') === 'true')
  await page.waitForTimeout(600)

  assert.equal(await page.evaluate(() => window.__diagnosisCalls), 0, '加入席位不得发起自动连线检测')
  assert.equal(await page.locator('.seat-connection').count(), 0)
  assert.equal(await page.locator('.seat-status-dot').count(), 3, '新加入席位后才增加一个灰灯')
  assert.equal(await page.locator('.seat-status-dot.unchecked').count(), 3)
  assert.equal(await page.locator('.seat-status-dot.ready').count(), 0, '旧存储不得直接恢复为绿灯')
  assert.equal(await page.locator('.seat-strip').getByText(/正在.*检测|检测中|已连线|需处理/).count(), 0, '席位区域只显示状态灯，不显示长状态文字')
  assert.equal(await page.evaluate(async () => (await chrome.tabs.query({})).length), tabsBefore, '仅仅入会不得打开 AI 标签页')
  assert.equal(await doubao.getAttribute('aria-pressed'), 'true', '状态灯不得影响正常入会')
  for (const [agentId, nickname] of [['chatgpt', '阿吉'], ['claude', '阿徳']]) {
    const seat = page.locator(`.seat-button[data-agent="${agentId}"]`)
    await seat.click()
    await page.waitForFunction((id) => document.querySelector(`.seat-button[data-agent="${id}"]`)?.getAttribute('aria-pressed') === 'true', agentId)
    assert.match(await seat.locator('.seat-label small').innerText(), new RegExp(`·${nickname}(?:·|$)`), `${agentId} 新入会后使用默认昵称 ${nickname}`)
  }
  assert.equal(await page.evaluate(() => window.__diagnosisCalls), 0, '使用新默认昵称也不得触发自动检测')
  assert.equal(await page.evaluate(async () => (await chrome.tabs.query({})).length), tabsBefore, '新席位入会仍不得自动打开网页')

  const composer = page.getByLabel('向所选 AI 席位提问')
  await composer.fill('@B')
  await page.getByRole('listbox', { name: '选择回应席位' }).waitFor()
  await page.getByRole('option').click()
  assert.equal(await composer.inputValue(), '@B · 老K ', '提及菜单插入完整席位代号和昵称')

  const backgroundMentions = await worker.evaluate(() => {
    const available = ['deepseek', 'kimi', 'google']
    const seatCodes = { deepseek: 'A', kimi: 'B', google: 'C' }
    return [
      resolveMentionedAgents('@B 继续。', available, seatCodes),
      resolveMentionedAgents('@B · 老K 继续。', available, seatCodes),
      resolveMentionedAgents('`B · 老K` 继续。', available, seatCodes),
      resolveMentionedAgents('@B · 新K 继续。', available, seatCodes),
      resolveMentionedAgents('@老K 继续。', available, seatCodes),
      resolveMentionedAgents('按 @B · 老K 的意见讨论！', available, seatCodes),
    ]
  })
  assert.deepEqual(backgroundMentions, [
    ['kimi'], ['kimi'], ['kimi'], ['kimi'], null, null,
  ], '后台只按席位代号路由，完整昵称后缀可消费，裸昵称和句中引用不改路由')

  console.log(JSON.stringify({
    result: 'PASS',
    diagnoseButtonRestored: true,
    statusLightsOnlyForJoinedSeats: true,
    statusLightsPresentWithoutReplayingOldState: true,
    automaticDiagnosisCalls: 0,
    joiningOpensNoTabs: true,
    participationPreserved: true,
    defaultNicknames: { chatgpt: '阿吉', claude: '阿徳' },
    stableSeatMentionRouting: true,
    mentionMenuInsertsFullSeatNickname: true,
  }, null, 2))
} finally {
  await context.close()
}
