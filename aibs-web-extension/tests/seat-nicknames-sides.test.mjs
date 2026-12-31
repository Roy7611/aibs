import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'seat-nicknames-sides-chrome-profile')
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

async function readTopic(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topic = await new Promise((resolve, reject) => {
      const request = db.transaction('topics', 'readonly').objectStore('topics').get('seat-nicknames-topic')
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
  page.on('response', (response) => { if (response.status() === 404) notFound.push(response.url()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  await page.evaluate(async () => {
    const now = new Date().toISOString()
    const selectedAgentIds = ['deepseek', 'kimi']
    const topic = {
      id: 'seat-nicknames-topic', projectId: 'project-default', title: '昵称与阵营测试', createdAt: now, updatedAt: now,
      selectedAgentIds, seatOrder: selectedAgentIds, activeStage: 'think', recorderSeat: 'A', moderatorEnabled: true, deliveries: {},
      seatNicknames: { A: '老弟', B: '老K' }, seatSides: { A: 'red', B: 'blue' }, seatRoles: { A: '质疑者', B: '取证者' },
      minutes: {
        summary: '## 各方关键立场与依据\n\n`A·老弟` 保留质疑，`B·老K` 要求补充证据。',
        summaryEdited: true, issues: [], collectedModerationKeys: [], collectedAnnotationIds: [], collectorVersion: 2, updatedAt: now,
      },
      rounds: [
        {
          id: 'nickname-think-round', prompt: '独立思考。', createdAt: now, stage: 'think', seatCodes: { deepseek: 'A', kimi: 'B' }, seatSides: { deepseek: 'red', kimi: 'blue' },
          answers: { deepseek: { status: 'done', error: '', url: '', text: '`A·老弟` 的独立观点。', html: '<p><code>A·老弟</code> 的独立观点。</p>' } },
        },
        {
          id: 'nickname-debate-round', prompt: '围绕分歧辩论。', createdAt: now, stage: 'debate', seatCodes: { deepseek: 'A', kimi: 'B' }, seatSides: { deepseek: 'red', kimi: 'blue' },
          answers: {
            deepseek: { status: 'done', error: '', url: '', text: '`A·老弟` 回应【B】。', html: '<p><code>A·老弟</code> 回应【B】。</p>' },
            kimi: { status: 'done', error: '', url: '', text: '`B·老K` 要求取证。', html: '<p><code>B·老K</code> 要求取证。</p>' },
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
  await page.locator('#nickname-debate-round').waitFor()

  assert.equal(await page.getByRole('button', { name: '切换到各抒己见模式', exact: true }).getAttribute('aria-pressed'), 'true', '必须覆盖用户当前的各抒己见场景')
  assert.equal(await page.locator('.seat-button[data-agent="deepseek"] .seat-label strong').innerText(), 'DeepSeek')
  assert.equal(await page.locator('.seat-button[data-agent="deepseek"] .seat-label small').textContent(), 'A·老弟·质疑者')
  assert.equal(await page.locator('.seat-button[data-agent="kimi"] .seat-label small').textContent(), 'B·老K·取证者')
  assert.ok(await page.locator('.seat-button[data-agent="deepseek"]').evaluate((seat) => seat.classList.contains('side-red')), '席位保留红方颜色')
  assert.ok(await page.locator('.seat-button[data-agent="kimi"]').evaluate((seat) => seat.classList.contains('side-blue')), '席位保留蓝方颜色')
  for (const [agentId, side] of [['deepseek', 'red'], ['kimi', 'blue']]) {
    const seat = page.locator(`.seat-button[data-agent="${agentId}"]`)
    const badge = seat.locator('.seat-code-badge')
    assert.equal(await badge.innerText(), agentId === 'deepseek' ? 'A' : 'B')
    assert.equal(
      await badge.evaluate((element) => getComputedStyle(element).backgroundColor),
      await page.locator(`#nickname-debate-round .answer-card[data-agent="${agentId}"] .compact-seat-code`).evaluate((element) => getComputedStyle(element).color),
      `${side} 方席位代号必须使用对应的阵营底色`,
    )
    assert.equal(
      await seat.locator('.seat-member-copy').evaluate((element) => getComputedStyle(element).color),
      await seat.locator('.seat-label small').evaluate((element) => getComputedStyle(element).color),
      '昵称和角色保持普通文字颜色',
    )
  }
  assert.equal(await page.locator('.seat-strip .seat-check').count(), 0, '席位卡不显示重复的入会勾图标')
  assert.equal(await page.locator('#nickname-think-round .seat-tag.red, #nickname-think-round .seat-tag.blue').count(), 0, '各抒己见不展示阵营')
  const debate = page.locator('#nickname-debate-round')
  assert.equal(await debate.locator('code.seat-tag[data-seat-code="A"]').getAttribute('title'), '席位 A · 老弟 · 红方')
  assert.equal(await debate.locator('.seat-tag[data-seat-code="B"]').first().getAttribute('title'), '席位 B · 老K · 蓝方')
  assert.ok(await debate.locator('code.seat-tag[data-seat-code="A"]').evaluate((tag) => tag.classList.contains('red')))
  assert.ok(await debate.locator('code.seat-tag[data-seat-code="B"]').evaluate((tag) => tag.classList.contains('blue')))
  await page.locator('.topbar').screenshot({ path: path.join(output, 'seat-nicknames-topbar.png') })

  await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).click()
  await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).getAttribute('aria-pressed'), 'true')
  await page.getByRole('button', { name: '席位与角色', exact: true }).click()
  await page.getByLabel('席位 A 的昵称').fill('小证')
  await page.getByLabel('席位 B 的昵称').fill('小K')
  await page.getByLabel('席位 A 的辩论阵营').selectOption('blue')
  await page.getByLabel('席位 B 的辩论阵营').selectOption('red')
  await page.getByRole('dialog').screenshot({ path: path.join(output, 'seat-nicknames-config.png') })
  await page.getByRole('button', { name: '保存席位设置', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })

  const saved = await readTopic(page)
  assert.equal(saved.seatNicknames.A, '小证')
  assert.equal(saved.seatNicknames.B, '小K')
  assert.equal(saved.seatRoles.A, '质疑者')
  assert.equal(saved.seatSides.A, 'blue')
  assert.equal(saved.seatSides.B, 'red')
  assert.equal(saved.rounds[1].seatSides.deepseek, 'red', '历史轮次保留原红方')
  assert.equal(saved.rounds[1].seatSides.kimi, 'blue', '历史轮次保留原蓝方')
  assert.equal(await page.locator('.seat-button[data-agent="deepseek"] .seat-label small').textContent(), 'A·小证·质疑者')
  assert.equal(await debate.locator('code.seat-tag[data-seat-code="A"]').innerText(), 'A·老弟', '历史 Markdown 原文不被改名重写')
  assert.equal(await debate.locator('.seat-tag[data-seat-code="B"]').first().innerText(), 'B·小K', '旧【B】标记按当前昵称显示')
  assert.ok(await debate.locator('code.seat-tag[data-seat-code="A"]').evaluate((tag) => tag.classList.contains('red')), '历史正文仍按轮次快照显示红方')

  await page.getByRole('button', { name: '会议纪要', exact: true }).click()
  await page.locator('.minutes-vditor [contenteditable="true"]:visible').waitFor({ timeout: 15000 })
  const minutesTag = page.locator('.minutes-vditor .seat-tag[data-seat-code="A"]').first()
  await minutesTag.waitFor({ timeout: 10000 })
  assert.match(await minutesTag.innerText(), /A·老弟/)
  assert.ok(await minutesTag.evaluate((tag) => tag.classList.contains('blue')), 'Vditor 仅增强当前阵营颜色')
  assert.equal(await page.locator('.minutes-vditor font').count(), 0, '不写入私有 font 标签')
  await page.locator('.topic-minutes-sheet').screenshot({ path: path.join(output, 'seat-nicknames-minutes.png') })
  await page.keyboard.press('Escape')

  await page.reload()
  await page.locator('#nickname-debate-round').waitFor()
  await page.getByRole('button', { name: '席位与角色', exact: true }).click()
  assert.equal(await page.getByLabel('席位 A 的昵称').inputValue(), '小证')
  assert.equal(await page.getByLabel('席位 A 的角色').inputValue(), '质疑者')
  assert.equal(await page.getByLabel('席位 A 的辩论阵营').inputValue(), 'blue')
  await page.getByLabel('席位 B 的辩论阵营').selectOption('')
  await page.getByRole('button', { name: '保存席位设置', exact: true }).click()
  const neutral = await readTopic(page)
  assert.equal(neutral.seatSides.A, 'blue', '其他席位的阵营设置不受影响')
  assert.equal(neutral.seatSides.B, undefined, '恢复中立后不再保存红蓝方')
  assert.equal(await page.locator('.seat-button[data-agent="kimi"].side-red, .seat-button[data-agent="kimi"].side-blue').count(), 0)
  assert.equal(await page.locator('.seat-button[data-agent="kimi"] .seat-code-badge').evaluate((badge) => getComputedStyle(badge).color), await page.locator('.seat-button[data-agent="kimi"] .seat-label small').evaluate((label) => getComputedStyle(label).color), '中立席位使用普通灰色文字')
  await page.getByRole('button', { name: '席位与角色', exact: true }).click()
  assert.equal(await page.getByLabel('席位 B 的辩论阵营').inputValue(), '', '重新打开后仍应显示中立')
  assert.deepEqual(errors, [])
  assert.deepEqual(notFound, [])

  console.log(JSON.stringify({
    result: 'PASS', defaultNicknames: true, twoLineSeats: true, nicknamesPersist: true,
    rolesBoundToSeats: true, thinkHasNoSides: true, debateRedBlueTags: true,
    historicalSideSnapshots: true, markdownSourcePreserved: true, vditorEnhancement: true,
    consoleErrors: errors.length, notFound: notFound.length,
  }, null, 2))
} finally {
  await context.close()
}
