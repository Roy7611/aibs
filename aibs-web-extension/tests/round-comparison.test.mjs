import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'round-comparison-chrome-profile')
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
const originalMinutes = '## 研究目标与当前问题\n这份原纪要必须保持不变。'
const comparisonText = '## 共识\n- 三方都同意先明确调度目标。\n- 三方都建议通过实验验证。\n\n## 观点对照\n| 比较维度 | `A·老弟` | `B·老K` | `C·老哥` |\n| --- | --- | --- | --- |\n| 核心路径 | 先明确核心约束 | 先定义问题边界 | 先建立文献基线 |\n| 算法策略 | 约束驱动与搜索 | 分层组合算法 | 按场景选择算法 |\n| 验证方式 | 车辆与道岔实验 | 小规模样例 | 对比经典基线 |\n| 主要风险 | 忽略换向成本 | 指标不统一 | 实验范围过大 |\n\n## 核心分歧\n- 起步路径不同：约束建模、问题定义或文献基线；需统一首轮成果。\n- 算法优先级不同；需在相同任务集上比较。\n\n## 待裁决\n- 待裁决：第一阶段优先交付哪一种可验证成果？'
const comparisonHtml = '<h2>共识</h2><ul><li>三方都同意先明确调度目标。</li><li>三方都建议通过实验验证。</li></ul><h2>观点对照</h2><table><thead><tr><th>比较维度</th><th><code>A·老弟</code></th><th><code>B·老K</code></th><th><code>C·老哥</code></th></tr></thead><tbody><tr><td>核心路径</td><td>先明确核心约束</td><td>先定义问题边界</td><td>先建立文献基线</td></tr><tr><td>算法策略</td><td>约束驱动与搜索</td><td>分层组合算法</td><td>按场景选择算法</td></tr><tr><td>验证方式</td><td>车辆与道岔实验</td><td>小规模样例</td><td>对比经典基线</td></tr><tr><td>主要风险</td><td>忽略换向成本</td><td>指标不统一</td><td>实验范围过大</td></tr></tbody></table><h2>核心分歧</h2><ul><li>起步路径不同：约束建模、问题定义或文献基线；需统一首轮成果。</li><li>算法优先级不同；需在相同任务集上比较。</li></ul><h2>待裁决</h2><ul><li>待裁决：第一阶段优先交付哪一种可验证成果？</li></ul>'

async function readTopic(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topic = await new Promise((resolve, reject) => {
      const request = db.transaction('topics', 'readonly').objectStore('topics').get('comparison-topic')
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

  await page.evaluate(async (minutesText) => {
    const now = new Date().toISOString()
    const selectedAgentIds = ['deepseek', 'kimi', 'google']
    const answer = (text) => ({ status: 'done', text, html: `<p>${text}</p>`, error: '', url: '' })
    const topic = {
      id: 'comparison-topic', projectId: 'project-default', title: '四向车调度系统研究', createdAt: now, updatedAt: now,
      selectedAgentIds, seatOrder: selectedAgentIds, activeStage: 'think', recorderSeat: 'A', moderatorEnabled: true, deliveries: {},
      seatNicknames: { A: '老弟', B: '老K', C: '老哥' }, seatSides: { A: 'red', B: 'blue', C: 'red' }, seatRoles: { A: '质疑者', B: '规划者', C: '取证者' },
      minutes: { summary: minutesText, summaryEdited: false, issues: [], collectedModerationKeys: [], collectedAnnotationIds: [], collectorVersion: 2, updatedAt: now },
      rounds: [{
        id: 'comparison-round', prompt: '研究四向车调度系统，应该怎么开始？', createdAt: now, stage: 'think',
        seatCodes: { deepseek: 'A', kimi: 'B', google: 'C' },
        answers: {
          deepseek: answer('先明确换向成本与道岔约束，再用车辆实验验证。'),
          kimi: answer('先定义问题边界和统一指标，再组合分层算法。'),
          google: answer('先建立文献与经典算法基线，再选择适配场景。'),
        },
        moderation: { chairmanId: 'deepseek', seatCode: 'A', text: minutesText, html: '<h2>研究目标与当前问题</h2><p>这份原纪要必须保持不变。</p>', createdAt: now },
      }],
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
  }, originalMinutes)
  await page.reload()
  await page.locator('#comparison-round').waitFor()
  assert.equal(await page.locator('.round-comparison').count(), 0)
  assert.equal(await page.locator('.moderation-summary').count(), 1)

  await page.evaluate(({ text, html }) => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    window.__comparisonRequests = []
    window.__resolveComparison = null
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_SYNTHESIZE') {
        window.__comparisonRequests.push(message)
        return new Promise((resolve) => {
          window.__resolveComparison = () => resolve({
            ok: true,
            round: {
              id: 'comparison-recorder-result', prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
              answers: { [message.chairmanId]: { status: 'done', text, html, error: '', url: '' } },
            },
          })
        })
      }
      return original(message)
    }
  }, { text: comparisonText, html: comparisonHtml })

  await page.locator('#comparison-round').getByRole('button', { name: '求同存异', exact: true }).click()
  await page.waitForFunction(() => window.__comparisonRequests.length === 1)
  await page.locator('.comparison-pending').waitFor()
  assert.equal(await page.getByLabel('向所选 AI 席位提问').isDisabled(), false, '对照整理不得阻塞继续提问')
  const request = await page.evaluate(() => window.__comparisonRequests[0])
  assert.equal(request.topicId, 'comparison-topic::comparison:comparison-round')
  assert.match(request.prompt, /【求同存异任务】/)
  assert.match(request.prompt, /\| 比较维度 \| `A·老弟` \| `B·老K` \| `C·老哥` \|/)
  assert.match(request.prompt, /先明确换向成本与道岔约束/)
  assert.match(request.prompt, /先定义问题边界和统一指标/)
  assert.match(request.prompt, /先建立文献与经典算法基线/)
  assert.doesNotMatch(request.prompt, /【记录人纪要任务】|这份原纪要必须保持不变/)

  await page.evaluate(() => window.__resolveComparison())
  const board = page.locator('.round-comparison')
  await board.waitFor({ timeout: 15000 })
  assert.ok(await page.locator('#comparison-round .answers-grid').evaluate((answers) => {
    const round = answers.closest('.discussion-round')
    const comparison = round?.querySelector('.round-comparison')
    const moderation = round?.querySelector('.moderation-summary')
    return !!comparison && !!moderation
      && !!(answers.compareDocumentPosition(comparison) & Node.DOCUMENT_POSITION_FOLLOWING)
      && !!(comparison.compareDocumentPosition(moderation) & Node.DOCUMENT_POSITION_FOLLOWING)
  }), '观点对照必须位于本轮回答之后、会议纪要之前')
  const headers = await board.locator('.comparison-table thead th').allInnerTexts()
  assert.deepEqual(headers, ['比较维度', 'A·老弟', 'B·老K', 'C·老哥'])
  assert.equal(await board.locator('.comparison-table tbody tr').count(), 4)
  assert.equal(await board.locator('h2').allInnerTexts().then((items) => items.join('|')), '共识|观点对照|核心分歧|待裁决')
  assert.match(await board.locator('h2[data-comparison-section="difference"] + ul').innerText(), /起步路径不同/)
  assert.match(await board.locator('h2[data-comparison-section="verdict"] + ul').innerText(), /待裁决：/)
  assert.equal(await board.locator('.comparison-table').evaluate((table) => getComputedStyle(table).tableLayout), 'fixed')
  assert.match(await page.locator('.moderation-content').innerText(), /研究目标与当前问题\s*这份原纪要必须保持不变。/)
  await board.screenshot({ path: path.join(output, 'round-comparison.png') })

  const comparisonIssue = '第一阶段优先交付哪一种可验证成果？'
  const inlineIssueHighlight = board.locator('.minutes-issue-highlight.pending')
  await inlineIssueHighlight.waitFor()
  assert.equal(await inlineIssueHighlight.innerText(), comparisonIssue)
  assert.equal(await board.locator('.minutes-issue-bubble.pending').count(), 1)
  await board.locator('h2[data-comparison-section="difference"] + ul li').first().evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    const content = element.closest('.answer-content')
    content.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
  })
  await board.locator('.selection-toolbar').waitFor()
  assert.deepEqual(await board.locator('.selection-toolbar > button').allInnerTexts(), ['添加到对话框', '开新话题', '赞同', '反对', '质疑', '批注', '追问', '解释', '求证'])
  await board.getByRole('button', { name: '赞同', exact: true }).click()
  await board.locator('.answer-quote-highlight.agree').waitFor()
  const recorderCard = page.locator('#comparison-round-deepseek')
  await recorderCard.locator('.answer-annotation.agree').waitFor()
  await recorderCard.getByRole('button', { name: '原文出处', exact: true }).click()
  await page.waitForFunction(() => !!document.querySelector('.round-comparison .answer-quote-highlight.source-located'))

  const stored = await readTopic(page)
  assert.equal(stored.rounds[0].moderation.text, originalMinutes)
  assert.equal(stored.rounds[0].comparison.text, comparisonText)
  assert.equal(stored.rounds[0].comparison.seatCode, 'A')
  assert.equal(stored.minutes.collectorVersion, 5)
  assert.equal(stored.minutes.issues.length, 1)
  assert.equal(stored.minutes.issues[0].id, 'comparison-comparison-round-1')
  assert.equal(stored.minutes.issues[0].title, comparisonIssue)
  assert.equal(stored.minutes.issues[0].roundId, 'comparison-round')
  assert.match(stored.minutes.issues[0].sourceLabel, /求同存异【A】· 第 1 轮/)
  assert.equal(stored.minutes.issues[0].sourceQuote, comparisonIssue)
  const comparisonAnnotation = stored.rounds[0].annotations.find((item) => item.source === 'comparison')
  assert.ok(comparisonAnnotation, '对照区域选中的原文应保存来源')
  assert.match(comparisonAnnotation.quote, /起步路径不同/)

  const minutesBoard = page.locator('.moderation-summary')
  const minutesQuote = '这份原纪要必须保持不变。'
  await minutesBoard.scrollIntoViewIfNeeded()
  await page.waitForTimeout(700)
  await minutesBoard.locator('.moderation-content p').filter({ hasText: minutesQuote }).evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    const content = element.closest('.answer-content')
    content.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
  })
  await minutesBoard.locator('.selection-toolbar').waitFor()
  assert.deepEqual(await minutesBoard.locator('.selection-toolbar > button').allInnerTexts(), ['添加到对话框', '开新话题', '赞同', '反对', '质疑', '批注'])
  await minutesBoard.getByRole('button', { name: '批注', exact: true }).click()
  const minutesNote = '这句纪要需要保留人工判断。'
  await page.getByLabel('批注内容').fill(minutesNote)
  await page.locator('.annotation-composer-editor').getByRole('button', { name: '保存', exact: true }).click()
  await minutesBoard.locator('.answer-quote-highlight.note').waitFor()
  assert.equal(await minutesBoard.locator('.answer-quote-highlight.note').innerText(), minutesQuote)
  assert.equal(await minutesBoard.locator('.answer-quote-bubble.note.has-note').count(), 1)
  await page.getByRole('button', { name: '关闭提示', exact: true }).click()
  await minutesBoard.evaluate((element) => element.scrollIntoView({ behavior: 'instant', block: 'center' }))
  await minutesBoard.screenshot({ path: path.join(output, 'round-moderation-annotations.png') })

  const storedMinutes = await readTopic(page)
  assert.equal(storedMinutes.rounds[0].moderation.text, originalMinutes, '批注不得改写纪要原文')
  const minutesAnnotation = storedMinutes.rounds[0].annotations.find((item) => item.source === 'minutes')
  assert.ok(minutesAnnotation, '纪要批注应保存到所属轮次')
  assert.equal(minutesAnnotation.quote, minutesQuote)
  assert.equal(minutesAnnotation.note, minutesNote)
  assert.equal(minutesAnnotation.stance, 'note')
  assert.equal(await board.locator('.answer-quote-highlight.note').count(), 0, '纪要批注不得误标到观点对照')

  const minutesAnnotationCard = recorderCard.locator('.answer-annotation.note').filter({ hasText: minutesQuote })
  await minutesAnnotationCard.getByRole('button', { name: '原文出处', exact: true }).click()
  await page.waitForFunction(() => !!document.querySelector('.moderation-summary .answer-quote-highlight.source-located'))
  await minutesBoard.locator('.answer-quote-bubble.note').click()
  assert.equal(await page.getByLabel('批注内容').inputValue(), minutesNote)
  await page.getByRole('button', { name: '关闭批注编辑', exact: true }).click()

  await page.getByRole('button', { name: '待裁决问题', exact: true }).click()
  const issuesPanel = page.locator('.topic-issues-sheet')
  await issuesPanel.waitFor()
  assert.equal(await issuesPanel.getByLabel('问题 1 标题').inputValue(), comparisonIssue)
  assert.equal(await issuesPanel.getByRole('button', { name: '问题 1 发起投票', exact: true }).isEnabled(), true)
  await page.keyboard.press('Escape')
  await issuesPanel.waitFor({ state: 'hidden' })

  await board.locator('.minutes-issue-bubble.pending').click()
  const inlineVerdict = page.locator('.inline-issue-verdict')
  await inlineVerdict.waitFor()
  await inlineVerdict.screenshot({ path: path.join(output, 'inline-issue-verdict.png') })
  assert.equal(await inlineVerdict.locator('.inline-issue-seat-options button').count(), 3)
  assert.deepEqual(await inlineVerdict.locator('.inline-issue-seat-options strong').allInnerTexts(), ['A', 'B', 'C'])
  await inlineVerdict.getByTitle('采纳席位 B 的观点').click()
  await inlineVerdict.waitFor({ state: 'hidden' })
  await board.locator('.minutes-issue-bubble.decided').waitFor()
  const seatVerdict = await readTopic(page)
  assert.equal(seatVerdict.minutes.issues[0].status, 'decided')
  assert.equal(seatVerdict.minutes.issues[0].verdict.decision, 'adopt')
  assert.match(seatVerdict.minutes.issues[0].verdict.note, /B（老K）/)

  await board.locator('.minutes-issue-bubble.decided').click()
  await inlineVerdict.waitFor()
  const customOpinion = '先交付一个小规模可运行 Demo，同时保留统一指标验证。'
  await inlineVerdict.getByLabel('我的裁决意见').fill(customOpinion)
  await inlineVerdict.getByRole('button', { name: '保存意见', exact: true }).click()
  await inlineVerdict.waitFor({ state: 'hidden' })
  const customVerdict = await readTopic(page)
  assert.equal(customVerdict.minutes.issues[0].verdict.decision, 'custom')
  assert.equal(customVerdict.minutes.issues[0].verdict.note, customOpinion)

  await page.reload()
  await page.locator('.round-comparison .comparison-table').waitFor()
  assert.equal(await page.locator('.moderation-summary').count(), 1)
  assert.equal(await page.locator('.round-comparison').count(), 1)
  assert.equal(await page.locator('.round-comparison .answer-quote-highlight.agree').count(), 1)
  assert.equal(await page.locator('.moderation-summary .answer-quote-highlight.note').count(), 1)
  assert.equal(await page.locator('.moderation-summary .answer-quote-bubble.note.has-note').count(), 1)
  assert.equal(await page.locator('.round-comparison .minutes-issue-highlight.decided').count(), 1)
  assert.equal(await page.locator('.round-comparison .minutes-issue-bubble.decided').count(), 1)
  await page.getByRole('button', { name: '待裁决问题', exact: true }).click()
  await issuesPanel.waitFor()
  assert.match(await issuesPanel.locator('.minutes-issue-verdict').innerText(), /我的裁决：[\s\S]*先交付一个小规模可运行 Demo/)
  await page.keyboard.press('Escape')
  await issuesPanel.waitFor({ state: 'hidden' })
  const restored = await readTopic(page)
  assert.equal(restored.minutes.issues.length, 1, '反复采集不得重复添加同一个待裁决问题')
  assert.equal(restored.minutes.issues[0].verdict.decision, 'custom')
  assert.equal(restored.minutes.issues[0].verdict.note, customOpinion)
  assert.equal(restored.rounds[0].moderation.text, originalMinutes)
  assert.equal(restored.rounds[0].annotations.find((item) => item.source === 'minutes')?.note, minutesNote)
  assert.deepEqual(errors, [])
  assert.deepEqual(notFound, [])

  console.log(JSON.stringify({
    result: 'PASS',
    threeSeatColumns: true,
    consensusAndDifferencesSeparated: true,
    compactFourPartComparison: true,
    independentRecorderSession: true,
    nonBlocking: true,
    minutesUnchanged: true,
    comparisonIssuesCollected: true,
    comparisonSelectionMenu: true,
    comparisonSourceNavigation: true,
    minutesSelectionMenu: true,
    minutesAnnotationSaved: true,
    minutesSourceNavigation: true,
    minutesOriginalUnchanged: true,
    inlineIssueAnchors: true,
    oneClickSeatVerdict: true,
    customInlineVerdict: true,
    verdictSyncedToMinutes: true,
    duplicateIssuesPrevented: true,
    voteEntryEnabled: true,
    persistedAfterReload: true,
    consoleErrors: errors.length,
    http404: notFound.length,
  }, null, 2))
} catch (error) {
  const currentPage = context.pages().at(-1)
  if (currentPage) await currentPage.screenshot({ path: path.join(output, 'round-comparison-failure.png'), fullPage: true })
  console.error('求同存异对照回归错误：', JSON.stringify({ errors, notFound }))
  throw error
} finally {
  await context.close()
}
