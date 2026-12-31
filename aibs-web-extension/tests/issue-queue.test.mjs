import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'issue-queue-chrome-profile')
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

function recorderText(question, detail) {
  return `## 研究目标与当前问题\n${detail}\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n【A】和【B】分别给出了验证路径。\n\n## 共识与核心分歧\n需要先验证关键假设。\n\n## 下一步与所需证据\n- **待裁决：** ${question}`
}

async function readIssues(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topic = await new Promise((resolve, reject) => {
      const request = db.transaction('topics', 'readonly').objectStore('topics').get('issue-queue-topic')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return topic.minutes.issues
  })
}

async function assertLocatedSource(page, issueId, containerId) {
  await page.waitForFunction(({ id, parentId }) => {
    const target = document.querySelector(`[data-minutes-issue="${id}"]`)
    return target?.closest('.discussion-round, .answer-card')?.id === parentId
      || target?.closest('.discussion-round')?.id === parentId
  }, { id: issueId, parentId: containerId })
}

async function installIssueOptionMock(page) {
  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    window.__issueOptionPrompts = []
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_SYNTHESIZE' && String(message.prompt).includes('【选项提炼任务】')) {
        window.__issueOptionPrompts.push(message.prompt)
        const voteRound = String(message.prompt).includes('先开展十家客户访谈')
        return Promise.resolve({
          ok: true,
          round: {
            answers: {
              [message.chairmanId]: {
                status: 'done',
                text: voteRound
                  ? '- A. **开展客户访谈**：先完成十家客户访谈，再确定实验方案。\n- B. **运行付费测试**：先用小范围付费测试验证方案。'
                  : '- A. **聚焦研发部门**：先验证企业研发部门的付费意愿。\n- B. **验证通用用户**：先确认通用用户愿意付费，再进入企业市场。',
              },
            },
          },
        })
      }
      return original(message)
    }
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

  await page.evaluate(async ({ firstMinutes, secondMinutes }) => {
    const now = new Date().toISOString()
    const later = new Date(Date.now() + 1000).toISOString()
    const answer = (text) => ({ status: 'done', text, html: `<p>${text}</p>`, error: '', url: '' })
    const topic = {
      id: 'issue-queue-topic', projectId: 'project-default', title: '问题队列与逐项裁决', createdAt: now, updatedAt: now,
      selectedAgentIds: ['deepseek', 'kimi', 'google'], seatOrder: ['deepseek', 'kimi', 'google'], recorderSeat: 'A', activeStage: 'debate', deliveries: {},
      minutes: { summary: '', summaryEdited: false, issues: [], collectedModerationKeys: [], collectedAnnotationIds: [], collectorVersion: 1, updatedAt: '' },
      rounds: [
        {
          id: 'issue-round-1', prompt: '先验证哪个市场？', createdAt: now, stage: 'debate', attachments: [],
          seatCodes: { deepseek: 'A', kimi: 'B' },
          answers: { deepseek: answer('先聚焦企业研发部门，再验证付费意愿。'), kimi: answer('先验证通用用户，再进入企业市场。') },
          annotations: [{ id: 'queue-challenge-1', roundId: 'issue-round-1', agentId: 'deepseek', quote: '先聚焦企业研发部门', note: '研发部门是否愿意付费仍需论证', stance: 'challenge', createdAt: now, updatedAt: now }],
          moderation: { chairmanId: 'deepseek', seatCode: 'A', text: firstMinutes, html: '', createdAt: now },
        },
        {
          id: 'issue-round-2', prompt: '怎样设计第一轮实验？', createdAt: later, stage: 'debate', attachments: [],
          seatCodes: { deepseek: 'A', kimi: 'B' },
          answers: { deepseek: answer('先开展十家客户访谈。'), kimi: answer('先运行小范围付费测试。') },
          moderation: { chairmanId: 'deepseek', seatCode: 'A', text: secondMinutes, html: '', createdAt: later },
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
  }, {
    firstMinutes: recorderText('是否先聚焦企业研发部门？', '明确目标客户。'),
    secondMinutes: recorderText('是否先进行小范围付费测试？', '明确第一轮验证方式。'),
  })
  await page.reload()
  await page.locator('#issue-round-1').waitFor()
  await installIssueOptionMock(page)
  await page.getByRole('button', { name: '待裁决问题', exact: true }).click()
  await page.locator('.topic-issues-sheet').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.topic-issues-sheet').waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.querySelector('.issues-button small')?.textContent === '3')

  assert.equal(await page.locator('#issue-round-1-moderation .minutes-issue-bubble.pending').count(), 1, '记录人原文应生成待裁决气泡')
  const challengeCard = page.locator('#issue-round-1-deepseek')
  assert.equal(await challengeCard.locator('.minutes-issue-bubble.pending').count(), 1, '用户质疑原文应生成待裁决气泡')
  assert.equal(await challengeCard.locator('.answer-quote-bubble.challenge').count(), 0, '同一质疑不应重复显示普通批注气泡')
  assert.equal(await challengeCard.locator('.answer-quote-highlight.challenge.minutes-issue-highlight.pending').count(), 1, '质疑应复用原引用高亮')

  await page.keyboard.press('F3')
  let verdict = page.locator('.inline-issue-verdict')
  await verdict.waitFor()
  assert.equal(await verdict.getAttribute('aria-label'), '裁决 Q1')
  const verdictBounds = await verdict.boundingBox()
  assert.ok(verdictBounds && verdictBounds.y >= 0 && verdictBounds.y + verdictBounds.height <= 960, 'F3 裁决弹窗应完整位于可视区域内')
  assert.equal(await verdict.locator('.inline-issue-seat-option').count(), 2, '裁决窗口只展示本轮已回答席位')
  assert.equal(await verdict.locator('[data-seat-code="C"]').count(), 0, '本轮未回答的 C 席不得占用选项位置')
  const verdictLayout = await verdict.evaluate((dialog) => {
    const list = dialog.querySelector('.inline-issue-seat-options')
    const dialogStyle = getComputedStyle(dialog)
    const listStyle = getComputedStyle(list)
    const opinion = dialog.querySelector('.inline-issue-opinion').getBoundingClientRect()
    const footer = dialog.querySelector(':scope > footer').getBoundingClientRect()
    const bounds = dialog.getBoundingClientRect()
    return {
      dialogOverflow: dialogStyle.overflow,
      listOverflow: listStyle.overflowY,
      oneColumn: !listStyle.gridTemplateColumns.includes(' '),
      opinionVisible: opinion.top >= bounds.top && opinion.bottom <= bounds.bottom,
      footerVisible: footer.top >= bounds.top && footer.bottom <= bounds.bottom,
    }
  })
  assert.equal(verdictLayout.dialogOverflow, 'hidden', '整个裁决窗口不应再次滚动')
  assert.equal(verdictLayout.listOverflow, 'auto', '只有中间席位观点列表允许滚动')
  assert.ok(verdictLayout.oneColumn, '席位观点必须单栏排列')
  assert.ok(verdictLayout.opinionVisible, '其他意见必须固定可见')
  assert.ok(verdictLayout.footerVisible, '保存按钮必须固定可见')
  assert.equal(await verdict.locator('[data-seat-code="A"] .inline-issue-option-markdown').innerText(), '聚焦研发部门：先验证企业研发部门的付费意愿。')
  assert.equal(await verdict.locator('[data-seat-code="B"] .inline-issue-option-markdown').innerText(), '验证通用用户：先确认通用用户愿意付费，再进入企业市场。')
  assert.equal(await verdict.locator('[data-seat-code="A"] .inline-issue-option-markdown strong').innerText(), '聚焦研发部门', 'AI 选项应按 Markdown 渲染')
  assert.doesNotMatch(await verdict.locator('.inline-issue-seat-options').innerText(), /先开展十家客户访谈|先运行小范围付费测试/, '不得串用其他轮次的发言')
  assert.equal(await verdict.locator('.inline-issue-original[open]').count(), 0, '原始长发言默认收起，不直接充当选项')
  await verdict.screenshot({ path: path.join(output, 'verdict-seat-positions.png') })
  await verdict.locator('.inline-issue-option-markdown').evaluateAll((summaries) => {
    summaries.forEach((summary) => {
      summary.dataset.shortText = summary.textContent || ''
      summary.textContent = Array.from({ length: 36 }, (_, index) => `第 ${index + 1} 条长观点：需要完整展示依据、风险、验证路径和预期结果，不能因为窗口高度而遮挡其他意见或保存按钮。`).join('\n')
    })
  })
  await page.waitForFunction(() => {
    const list = document.querySelector('.inline-issue-seat-options')
    return list && list.scrollHeight > list.clientHeight
  })
  const fixedBeforeScroll = await verdict.evaluate((dialog) => {
    const opinion = dialog.querySelector('.inline-issue-opinion').getBoundingClientRect()
    const footer = dialog.querySelector(':scope > footer').getBoundingClientRect()
    return { opinionTop: opinion.top, opinionBottom: opinion.bottom, footerTop: footer.top, footerBottom: footer.bottom }
  })
  await verdict.locator('.inline-issue-seat-options').evaluate((list) => { list.scrollTop = list.scrollHeight })
  await page.waitForFunction(() => (document.querySelector('.inline-issue-seat-options')?.scrollTop || 0) > 0)
  const fixedAfterScroll = await verdict.evaluate((dialog) => {
    const opinion = dialog.querySelector('.inline-issue-opinion').getBoundingClientRect()
    const footer = dialog.querySelector(':scope > footer').getBoundingClientRect()
    return { opinionTop: opinion.top, opinionBottom: opinion.bottom, footerTop: footer.top, footerBottom: footer.bottom }
  })
  assert.deepEqual(fixedAfterScroll, fixedBeforeScroll, '长观点列表滚动时，其他意见和保存按钮不得移动')
  await verdict.screenshot({ path: path.join(output, 'verdict-long-positions.png') })
  await verdict.locator('.inline-issue-option-markdown').evaluateAll((summaries) => {
    summaries.forEach((summary) => { summary.textContent = summary.dataset.shortText || '' })
  })
  await verdict.locator('.inline-issue-seat-options').evaluate((list) => { list.scrollTop = 0 })
  await assertLocatedSource(page, 'recorder-issue-round-1-1', 'issue-round-1')
  await verdict.getByLabel('选择席位 A 的观点', { exact: true }).check()
  await verdict.getByLabel('选择席位 B 的观点', { exact: true }).check()
  await verdict.getByRole('button', { name: '保存裁决', exact: true }).click()
  await verdict.waitFor({ state: 'hidden' })
  await page.waitForFunction(async () => {
    const db = await new Promise((resolve) => { const request = indexedDB.open('aibs-workspace'); request.onsuccess = () => resolve(request.result) })
    const topic = await new Promise((resolve) => { const request = db.transaction('topics', 'readonly').objectStore('topics').get('issue-queue-topic'); request.onsuccess = () => resolve(request.result) })
    db.close()
    return topic?.minutes?.issues?.[0]?.status === 'decided'
  })
  let issues = await readIssues(page)
  assert.equal(issues[0].verdict.decision, 'adopt')
  assert.deepEqual(issues[0].verdict.selectedSeatCodes, ['A', 'B'], '允许多选并保存全部所选席位')
  assert.match(issues[0].verdict.note, /席位 A(?:（[^）]+）)?、B/)
  assert.ok(issues[0].aiOptions.options.A.includes('**聚焦研发部门**'), 'AI 摘要必须与问题一起持久化')

  await page.keyboard.press('F3')
  verdict = page.locator('.inline-issue-verdict')
  await verdict.waitFor()
  assert.equal(await verdict.getAttribute('aria-label'), '裁决 Q2')
  assert.match(await verdict.locator('blockquote').innerText(), /先聚焦企业研发部门/)
  await assertLocatedSource(page, 'challenge-queue-challenge-1', 'issue-round-1-deepseek')
  await page.screenshot({ path: path.join(output, 'issue-queue-f3-source.png') })

  await page.keyboard.press('F3')
  verdict = page.locator('.inline-issue-verdict')
  await verdict.waitFor()
  assert.equal(await verdict.getAttribute('aria-label'), '裁决 Q3')
  await assertLocatedSource(page, 'recorder-issue-round-2-1', 'issue-round-2')

  await page.keyboard.press('Shift+F3')
  verdict = page.locator('.inline-issue-verdict')
  await verdict.waitFor()
  assert.equal(await verdict.getAttribute('aria-label'), '裁决 Q2')
  await assertLocatedSource(page, 'challenge-queue-challenge-1', 'issue-round-1-deepseek')
  await verdict.getByRole('button', { name: '关闭逐项裁决', exact: true }).click()
  await verdict.waitFor({ state: 'hidden' })

  await page.getByRole('button', { name: '待裁决问题', exact: true }).click()
  const panel = page.locator('.topic-issues-sheet')
  await panel.waitFor()
  assert.equal(await panel.locator('.minutes-issue').count(), 3)
  assert.equal(await panel.getByLabel('问题 1 状态').inputValue(), 'decided')
  await panel.getByRole('button', { name: '直接裁决问题 2', exact: true }).click()
  verdict = panel.locator('.inline-issue-verdict')
  await verdict.waitFor()
  const opinion = '先补三家研发客户的付费访谈，再决定是否保留通用用户对照组。'
  await verdict.getByLabel('我的裁决意见').fill(opinion)
  await verdict.getByRole('button', { name: '保存裁决', exact: true }).click()
  await verdict.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.querySelector('.topic-issues-sheet .minutes-issue:nth-child(2) .minutes-issue-verdict')?.textContent.includes('付费访谈'))
  await panel.screenshot({ path: path.join(output, 'issue-queue-panel.png') })

  issues = await readIssues(page)
  assert.equal(issues.length, 3, '面板和主区域必须读写同一问题数据源')
  assert.equal(issues[1].id, 'challenge-queue-challenge-1')
  assert.equal(issues[1].status, 'decided')
  assert.equal(issues[1].verdict.decision, 'custom')
  assert.equal(issues[1].verdict.note, opinion)
  assert.equal(issues[2].status, 'pending-evidence')
  assert.equal(await page.locator('.issues-button small').innerText(), '1', '裁决后待处理数量应立即更新')

  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await page.reload()
  await page.locator('#issue-round-1').waitFor()
  assert.equal(await page.locator('.issues-button small').innerText(), '1')
  assert.equal(await page.locator('#issue-round-1-moderation .minutes-issue-bubble.decided').count(), 1)
  assert.equal(await page.locator('#issue-round-1-deepseek .minutes-issue-bubble.decided').count(), 1)
  assert.equal(await page.locator('#issue-round-2-moderation .minutes-issue-bubble.pending').count(), 1)

  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topic = await new Promise((resolve, reject) => {
      const request = db.transaction('topics', 'readonly').objectStore('topics').get('issue-queue-topic')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    topic.minutes.issues[0].voteRoundId = 'issue-round-2'
    await new Promise((resolve, reject) => {
      const tx = db.transaction('topics', 'readwrite')
      tx.objectStore('topics').put(topic)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  })
  await page.reload()
  await installIssueOptionMock(page)
  await page.locator('#issue-round-1-moderation .minutes-issue-bubble.decided').click()
  verdict = page.locator('.inline-issue-verdict')
  await verdict.waitFor()
  assert.match(await verdict.locator('.inline-issue-seat-section > span').innerText(), /投票与理由/)
  assert.equal(await verdict.locator('[data-seat-code="A"] .inline-issue-option-markdown').innerText(), '开展客户访谈：先完成十家客户访谈，再确定实验方案。', '已有投票时应优先提炼投票轮次观点')
  assert.equal(await verdict.locator('[data-seat-code="B"] .inline-issue-option-markdown').innerText(), '运行付费测试：先用小范围付费测试验证方案。')
  await verdict.locator('.inline-issue-summary-status').waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => window.__issueOptionPrompts.length), 1, '页面重载后，新投票轮次应重新提炼一次')
  await verdict.screenshot({ path: path.join(output, 'verdict-vote-positions.png') })

  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  console.log(JSON.stringify({
    result: 'PASS',
    independentIssueQueue: true,
    recorderSourceBubble: true,
    challengeSourceBubbleWithoutDuplication: true,
    f3Next: true,
    shiftF3Previous: true,
    decidedIssuesSkipped: true,
    sourceNavigation: true,
    immediateVerdictPersistence: true,
    panelAndMainContentShareData: true,
    sourceRoundSeatPositions: true,
    aiMarkdownSummariesInsteadOfRawOptions: true,
    multiSeatVerdictSaved: true,
    originalAnswersCollapsedForVerification: true,
    unansweredSeatsHidden: true,
    singleColumnWithFixedOpinionAndFooter: true,
    voteRoundPositionsPreferred: true,
    survivesReload: true,
    consoleErrors: errors.length,
    notFound: missing.length,
  }, null, 2))
} catch (error) {
  const currentPage = context.pages().at(-1)
  if (currentPage) await currentPage.screenshot({ path: path.join(output, 'issue-queue-failure.png'), fullPage: true })
  console.error('问题队列回归错误：', JSON.stringify({ errors, missing }))
  throw error
} finally {
  await context.close()
}
