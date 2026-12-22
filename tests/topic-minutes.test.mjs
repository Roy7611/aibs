import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'topic-minutes-chrome-profile')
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

const recorderText = (goal, question, elsewhere = false) => `## 研究目标与当前问题\n${goal}\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n【A】主张先验证研发场景。\n\n## 共识与核心分歧\n各方同意先验证。${elsewhere ? `\n2. **待裁决**：${question}` : ''}\n\n## 下一步与所需证据\n${elsewhere ? '暂无。' : `- **待裁决：** ${question}`}`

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

  await page.evaluate(async ({ firstText, secondText }) => {
    const now = new Date().toISOString()
    const secondNow = new Date(Date.now() + 1000).toISOString()
    const answer = { status: 'done', error: '', url: '', text: '先锁定企业研发部门，再验证付费意愿。', html: '<p>先锁定企业研发部门，再验证付费意愿。</p>' }
    const topic = {
      id: 'topic-minutes-test', projectId: 'project-default', title: 'AI 头脑风暴商业化验证', createdAt: now, updatedAt: now,
      selectedAgentIds: ['deepseek'], seatOrder: ['deepseek'], recorderSeat: 'A', activeStage: 'debate', chairmanId: 'deepseek', deliveries: {},
      minutes: {
        summary: '', summaryEdited: false,
        collectedModerationKeys: [`minutes-round-1:${now}`, `minutes-round-2:${secondNow}`],
        collectedAnnotationIds: [], collectorVersion: 1, updatedAt: '',
        issues: [{
          id: 'recorder-minutes-round-1-1', title: '是否先聚焦企业研发部门？', description: '', sourceType: 'recorder', sourceLabel: '记录人【A】· 第 1 轮', status: 'pending-evidence', roundId: 'minutes-round-1', createdAt: now, updatedAt: now,
          evidence: Array.from({ length: 30 }, (_, index) => ({ id: `seed-evidence-${index + 1}`, level: 'fact', claim: `事实 ${index + 1}`, reference: `参考文献 ${index + 1}`, excerpt: '', verification: 'unverified' })),
        }],
      },
      rounds: [
        {
          id: 'minutes-round-1', prompt: '先服务哪些客户？', createdAt: now, stage: 'debate', attachments: [], answers: { deepseek: answer },
          annotations: [{ id: 'minutes-challenge-1', roundId: 'minutes-round-1', agentId: 'deepseek', quote: '先锁定企业研发部门', note: '研发部门是否愿意付费仍需论证', stance: 'challenge', createdAt: now, updatedAt: now }],
          moderation: { chairmanId: 'deepseek', seatCode: 'A', text: firstText, html: '', createdAt: now },
        },
        {
          id: 'minutes-round-2', prompt: '如何设计验证？', createdAt: secondNow, stage: 'debate', attachments: [], answers: { deepseek: answer },
          moderation: { chairmanId: 'deepseek', seatCode: 'A', text: secondText, html: '', createdAt: secondNow },
        },
      ],
    }
    const emptyTopic = {
      id: 'topic-minutes-empty', projectId: 'project-default', title: '独立空议题', createdAt: now, updatedAt: now,
      selectedAgentIds: ['deepseek'], seatOrder: ['deepseek'], recorderSeat: 'A', activeStage: 'think', deliveries: {}, rounds: [],
    }
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['topics'], 'readwrite')
      tx.objectStore('topics').put(topic)
      tx.objectStore('topics').put(emptyTopic)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    localStorage.setItem('aibs-active-topic', topic.id)
    localStorage.setItem('aibs-active-project', topic.projectId)
  }, {
    firstText: recorderText('明确目标客户。', '是否先聚焦企业研发部门？'),
    secondText: `${recorderText('设计可执行的付费验证。', '是否先进行小范围付费测试？', true)}\n\n${Array.from({ length: 80 }, (_, index) => `第 ${index + 1} 段补充论证：用于验证长纪要内部滚动时，正文标题和编辑器工具栏应保持固定。`).join('\n\n')}`,
  })
  await page.reload()
  await page.getByRole('button', { name: '会议纪要', exact: true }).click()
  const panel = page.locator('.topic-minutes-sheet')
  await panel.waitFor()
  const summaryEditor = panel.getByRole('textbox', { name: '纪要正文', exact: true })
  await summaryEditor.waitFor()
  assert.match(await summaryEditor.innerText(), /设计可执行的付费验证。/, '打开会议纪要时应直接显示已自动采集的最新内容')
  const issueDetails = panel.locator('details[aria-label="待裁决问题列表"]')
  const referenceDetails = panel.locator('details[aria-label="引用和参考文献"]')
  assert.equal(await issueDetails.evaluate((element) => element.open), false, '问题列表应默认折叠')
  assert.equal(await referenceDetails.evaluate((element) => element.open), false, '参考文献应默认折叠')
  assert.equal(await panel.locator('.minutes-vditor .vditor-wysiwyg').isVisible(), true, '正文应使用 Vditor 所见即所得模式')
  assert.ok(await panel.locator('.minutes-vditor h2').count() >= 5, 'Markdown 标题应直接格式化显示')
  assert.doesNotMatch(await panel.locator('[data-slot="sheet-description"]').innerText(), /IndexedDB|仅保存/, '副标题不应包含存储实现说明')
  const summaryRatio = await panel.evaluate((element) => {
    const body = element.querySelector('.topic-minutes-body').getBoundingClientRect()
    const summary = element.querySelector('.minutes-summary-section').getBoundingClientRect()
    return summary.height / body.height
  })
  assert.ok(summaryRatio > 0.65, `正文区域应占据主要空间：${summaryRatio}`)
  await panel.screenshot({ path: path.join(output, 'topic-minutes-vditor.png') })
  assert.equal(await panel.getByRole('button', { name: '同步记录人纪要', exact: true }).count(), 0, '打开时自动显示最新记录人纪要，不应提供手动同步按钮')
  const fixedPositionsBefore = await panel.evaluate((element) => {
    const heading = element.querySelector('.minutes-summary-section .minutes-section-heading').getBoundingClientRect()
    const toolbar = element.querySelector('.minutes-vditor .vditor-toolbar').getBoundingClientRect()
    return { headingTop: heading.top, toolbarTop: toolbar.top }
  })
  const editorScrollTop = await summaryEditor.evaluate((element) => {
    element.scrollTop = 240
    return element.scrollTop
  })
  assert.ok(editorScrollTop > 0, `长正文应在 Vditor 内部滚动，实际滚动距离：${editorScrollTop}`)
  await page.waitForTimeout(120)
  const fixedPositionsAfter = await panel.evaluate((element) => {
    const heading = element.querySelector('.minutes-summary-section .minutes-section-heading').getBoundingClientRect()
    const toolbar = element.querySelector('.minutes-vditor .vditor-toolbar').getBoundingClientRect()
    return { headingTop: heading.top, toolbarTop: toolbar.top }
  })
  assert.ok(Math.abs(fixedPositionsAfter.headingTop - fixedPositionsBefore.headingTop) <= 1, '滚动正文时纪要正文标题应保持固定')
  assert.ok(Math.abs(fixedPositionsAfter.toolbarTop - fixedPositionsBefore.toolbarTop) <= 1, '滚动正文时 Vditor 工具栏应保持固定')
  await panel.screenshot({ path: path.join(output, 'topic-minutes-sticky-toolbar.png') })
  await summaryEditor.evaluate((element) => { element.scrollTop = 0 })
  assert.equal(await panel.locator('.minutes-issue').count(), 3, '应采集两个记录人问题和一个用户质疑')
  await issueDetails.locator('summary').click()
  assert.equal(await panel.getByLabel('问题 1 标题').inputValue(), '是否先聚焦企业研发部门？')
  assert.equal(await panel.getByLabel('问题 2 标题').inputValue(), '研发部门是否愿意付费仍需论证')
  assert.equal(await panel.getByLabel('问题 3 标题').inputValue(), '是否先进行小范围付费测试？')

  await summaryEditor.fill('我修改后的议题纪要：先验证研发场景，再决定是否扩大客户范围。')
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent === '保存纪要' && !button.disabled))
  await panel.getByRole('button', { name: '添加问题', exact: true }).click()
  assert.equal(await panel.locator('.minutes-issue').count(), 4)
  await panel.getByLabel('问题 4 标题').fill('是否安排第一轮客户访谈？')
  const firstIssue = panel.locator('.minutes-issue').first()
  await firstIssue.getByRole('button', { name: '添加证据', exact: true }).click()
  await panel.getByLabel('问题 1 证据 1 内容').fill('三家研发组织已有持续复盘记录。')
  await panel.getByLabel('问题 1 证据 1 参考文献').fill('《研发组织访谈记录》，2026-12-20，内部资料。')
  await panel.getByLabel('问题 1 证据 1 原文摘录').fill('每周固定进行项目复盘，并保存决策依据。')
  await panel.getByLabel('问题 1 证据 1 核验状态').selectOption('verified')
  await referenceDetails.locator('summary').click()
  const expandedLayout = await panel.evaluate((element) => {
    const headingTop = element.querySelector('.minutes-summary-section .minutes-section-heading').getBoundingClientRect().top
    const toolbarTop = element.querySelector('.minutes-vditor .vditor-toolbar').getBoundingClientRect().top
    const sections = [...element.querySelectorAll('.minutes-collapsible')].map((section) => {
      section.scrollTop = 160
      return { open: section.open, scrollTop: section.scrollTop, overflowY: getComputedStyle(section).overflowY }
    })
    return { headingTop, toolbarTop, sections }
  })
  assert.ok(Math.abs(expandedLayout.headingTop - fixedPositionsBefore.headingTop) <= 1, '展开辅助区时纪要正文标题不得移动')
  assert.ok(Math.abs(expandedLayout.toolbarTop - fixedPositionsBefore.toolbarTop) <= 1, '展开辅助区时 Vditor 工具栏不得移动')
  assert.ok(expandedLayout.sections.every((section) => section.open && section.scrollTop > 0 && section.overflowY === 'auto'), '两个辅助区展开后应各自内部滚动')
  await panel.screenshot({ path: path.join(output, 'topic-minutes-expanded-sections.png') })
  assert.match(await panel.locator('.minutes-references').innerText(), /\[1\][\s\S]*研发组织访谈记录[\s\S]*关联 Q1 · 事实 · 已核验/)
  await panel.getByRole('button', { name: '保存纪要', exact: true }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent === '保存纪要' && button.disabled))

  const stored = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topic = await new Promise((resolve, reject) => {
      const request = db.transaction('topics', 'readonly').objectStore('topics').get('topic-minutes-test')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return topic.minutes
  })
  assert.equal(stored.summaryEdited, true)
  assert.equal(stored.collectorVersion, 2, '旧纪要应完成一次补扫并记录新版采集器')
  assert.equal(stored.summary, '## 我修改后的议题纪要：先验证研发场景，再决定是否扩大客户范围。\n', 'Vditor 编辑后的 Markdown 原文应完整保存')
  assert.equal(stored.issues.length, 4)
  assert.equal(stored.issues[0].evidence[0].verification, 'verified')
  assert.equal(stored.issues[3].title, '是否安排第一轮客户访谈？')

  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await page.reload()
  await page.getByRole('button', { name: '会议纪要', exact: true }).click()
  await panel.waitFor()
  await summaryEditor.waitFor()
  assert.equal(await issueDetails.evaluate((element) => element.open), false, '重新打开后仍应默认折叠问题列表')
  assert.equal((await summaryEditor.innerText()).trim(), '我修改后的议题纪要：先验证研发场景，再决定是否扩大客户范围。', '重新打开时应保留已经保存的手工修改')
  await issueDetails.locator('summary').click()
  assert.equal(await panel.locator('.minutes-issue').count(), 4, '刷新后不得重复采集或丢失手动问题')
  assert.equal(await panel.getByLabel('问题 1 证据 1 内容').inputValue(), '三家研发组织已有持续复盘记录。')
  assert.equal(await panel.getByLabel('问题 4 标题').inputValue(), '是否安排第一轮客户访谈？')
  await panel.screenshot({ path: path.join(output, 'topic-minutes-restored.png') })

  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await page.locator('.topic-select').filter({ hasText: '独立空议题' }).click()
  await page.getByRole('button', { name: '会议纪要', exact: true }).click()
  await panel.waitFor()
  await summaryEditor.waitFor()
  assert.equal(await panel.locator('.minutes-issue').count(), 0, '其他议题不得混入当前议题纪要')
  assert.equal((await summaryEditor.innerText()).trim(), '')

  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  console.log(JSON.stringify({
    result: 'PASS',
    vditorWysiwyg: true,
    auxiliarySectionsCollapsedByDefault: true,
    conciseSubtitle: true,
    recorderIssuesCollected: 2,
    challengeIssuesCollected: 1,
    manualIssueEditing: true,
    structuredEvidenceEditing: true,
    referencesGenerated: true,
    indexedDBReadBack: true,
    survivesReloadWithoutDuplication: true,
    topicIsolation: true,
    consoleErrors: errors.length,
    notFound: missing.length,
  }, null, 2))
} catch (error) {
  console.error('Vditor 回归现场：', JSON.stringify({ errors, missing }))
  const currentPage = context.pages().at(-1)
  if (currentPage) await currentPage.screenshot({ path: path.join(output, 'topic-minutes-failure.png') })
  throw error
} finally {
  await context.close()
}
