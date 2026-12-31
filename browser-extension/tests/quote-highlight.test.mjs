import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'quote-highlight-chrome-profile')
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
const quote = '1. 目标客户：先锁定细分客户群。'
const readingQuote = '你更偏“AI 风险过滤”还是“实践试错结果”？'
const note = '先按企业研发部门验证，暂不扩大到所有行业。'

try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  await page.evaluate(async ({ sourceQuote, focusQuote }) => {
    const now = new Date().toISOString()
    const topic = {
      id: 'quote-highlight-topic', projectId: 'project-default', title: '引用高亮与批注关联测试', createdAt: now, updatedAt: now,
      selectedAgentIds: ['deepseek'], seatOrder: ['deepseek'], activeStage: 'think', chairmanId: 'deepseek', deliveries: {},
      rounds: [{
        id: 'quote-source-round', prompt: '如何确定目标客户？', createdAt: now, stage: 'think', attachments: [],
        answers: {
          deepseek: {
            status: 'done', error: '', url: '', text: `${sourceQuote}\n先验证一个细分场景，再逐步扩展。\n${focusQuote}`,
            html: `<p><strong>1. 目标客户：</strong>先锁定细分客户群。</p><p>先验证一个细分场景，再逐步扩展。</p><p>你更偏<strong>“AI 风险过滤”</strong>还是<strong>“实践试错结果”</strong>？</p>`,
          },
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
      events.put({ id: 'quote-source-round:user', topicId: topic.id, seq: 1, createdAt: now, actorType: 'user', actorId: 'user', seatCode: 'I', stage: 'think', kind: 'message', text: topic.rounds[0].prompt, roundId: 'quote-source-round', references: [], contextVersion: 0, status: 'done' })
      events.put({ id: 'quote-source-round:deepseek', topicId: topic.id, seq: 2, createdAt: now, actorType: 'agent', actorId: 'deepseek', seatCode: 'D', stage: 'think', kind: 'answer', text: topic.rounds[0].answers.deepseek.text, html: topic.rounds[0].answers.deepseek.html, roundId: 'quote-source-round', references: ['quote-source-round:user'], contextVersion: 0, status: 'done' })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    localStorage.setItem('aibs-active-topic', topic.id)
    localStorage.setItem('aibs-active-project', topic.projectId)
  }, { sourceQuote: quote, focusQuote: readingQuote })
  await page.reload()

  const sourceCard = page.locator('#quote-source-round-deepseek')
  await sourceCard.locator('.answer-content').waitFor()
  await sourceCard.locator('.answer-content p').first().evaluate((element) => {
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
  assert.equal(await page.locator('.selection-toolbar > button').count(), 9)
  assert.deepEqual(await page.locator('.selection-toolbar > button').allInnerTexts(), ['添加到对话框', '开新话题', '赞同', '反对', '质疑', '批注', '追问', '解释', '求证'])
  const stanceColors = await page.locator('.selection-toolbar').evaluate((toolbar) => ({
    disagree: getComputedStyle(toolbar.querySelector('button.disagree')).color,
    challenge: getComputedStyle(toolbar.querySelector('button.challenge')).color,
  }))
  assert.notEqual(stanceColors.challenge, stanceColors.disagree, '质疑必须使用不同于反对的独立颜色')
  assert.equal(await page.getByRole('button', { name: '更多研究操作', exact: true }).count(), 0)
  const activeHighlightCount = () => page.locator('.selection-highlight').count()
  assert.ok(await activeHighlightCount() > 0, '菜单出现时必须显示原文选区的临时高亮')
  const highlightCount = await activeHighlightCount()
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  assert.equal(await activeHighlightCount(), highlightCount, '浏览器原生选区消失后，临时高亮仍应保留')
  await page.screenshot({ path: path.join(output, 'selection-active-highlight.png') })
  await page.locator('.selection-toolbar').screenshot({ path: path.join(output, 'selection-toolbar-simple.png') })
  await page.getByRole('button', { name: '添加到对话框', exact: true }).click()
  assert.equal(await activeHighlightCount(), 0, '完成引用操作后应清除临时选区高亮')

  const highlight = sourceCard.locator('.answer-quote-highlight')
  const bubble = sourceCard.locator('.answer-quote-bubble')
  await highlight.first().waitFor()
  await sourceCard.locator('.answer-annotation.quote').waitFor()
  assert.equal((await highlight.allInnerTexts()).join(''), quote, '跨 strong 与普通文本的完整句子应持续高亮')
  assert.equal(await bubble.count(), 1)
  assert.equal(await bubble.getAttribute('data-icon'), 'comment')
  assert.equal(await bubble.locator('svg').count(), 1)
  assert.equal(await bubble.getAttribute('title'), '点击添加或编辑批注')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '向所选 AI 席位提问')
  assert.equal(await page.locator('.composer-quote').count(), 1)

  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_SYNTHESIZE') {
        return Promise.resolve({
          ok: true,
          round: {
            id: 'quote-reply-minutes', prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
            answers: { [message.chairmanId]: { status: 'done', text: '## 研究目标与当前问题\n收窄研发场景。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n【A】继续分析。\n\n## 共识与核心分歧\n暂无。\n\n## 下一步与所需证据\n继续验证。', html: '', error: '', url: '' } },
          },
        })
      }
      if (message.type !== 'AIBS_ASK') return original(message)
      window.__quoteHighlightAsk = message
      return Promise.resolve({
        ok: true,
        round: {
          id: 'quote-reply-round', prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [], stage: 'think',
          answers: { deepseek: { status: 'done', text: '收到，我会按细分研发场景继续分析。', html: '<p>收到，我会按细分研发场景继续分析。</p>', error: '', url: '' } },
        },
      })
    }
  })
  await page.getByLabel('向所选 AI 席位提问').fill('这个定义还需要进一步收窄。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.discussion-round').last().locator('.answer-status.done').waitFor({ timeout: 15000 })
  await page.locator('.discussion-round').last().locator('.moderation-summary').waitFor({ timeout: 15000 })
  assert.equal(await page.locator('.composer-quote').count(), 0, '发送并完成自动纪要后应清空输入框引用')
  assert.equal((await sourceCard.locator('.answer-quote-highlight').allInnerTexts()).join(''), quote, '发送后原回答高亮不得消失')
  assert.match(await page.evaluate(() => window.__quoteHighlightAsk.prompt), /1\. 目标客户：先锁定细分客户群。/)

  await bubble.click()
  await page.getByLabel('批注内容').fill(note)
  await page.getByLabel('批注内容').press('Shift+Enter')
  assert.equal(await page.getByLabel('批注内容').inputValue(), `${note}\n`)
  await page.getByLabel('批注内容').fill(note)
  await page.getByLabel('批注内容').press('Enter')
  await sourceCard.locator('.answer-annotation').waitFor()
  const annotationCard = sourceCard.locator('.answer-annotation')
  assert.match(await annotationCard.innerText(), new RegExp(note))
  assert.match(await annotationCard.locator('header span').innerText(), /批注/)
  assert.doesNotMatch(await annotationCard.locator('header span').innerText(), /记录/)
  assert.equal(await annotationCard.locator('.annotation-source > span').innerText(), '原文')
  assert.equal(await annotationCard.locator('.annotation-note > span').innerText(), '批注')
  assert.equal(await annotationCard.getByRole('button', { name: '编辑', exact: true }).locator('svg').count(), 1)
  await sourceCard.locator('.answer-annotations').screenshot({ path: path.join(output, 'annotation-card-labelled.png') })
  await sourceCard.getByRole('button', { name: '收起批注', exact: true }).click()
  assert.equal(await sourceCard.locator('.answer-annotation').count(), 0, '收起后应隐藏该席位的全部批注')
  assert.equal(await sourceCard.getByRole('button', { name: '展开批注', exact: true }).getAttribute('aria-expanded'), 'false')
  await sourceCard.getByRole('button', { name: '展开批注', exact: true }).click()
  assert.equal(await sourceCard.locator('.answer-annotation').count(), 1, '展开后应恢复该席位的批注')
  assert.match(await sourceCard.locator('.answer-quote-bubble').getAttribute('title'), new RegExp(note))
  assert.equal(await sourceCard.locator('.answer-quote-bubble.has-note').count(), 1)
  await page.waitForTimeout(200)

  await page.reload()
  const restoredCard = page.locator('#quote-source-round-deepseek')
  const restoredHighlight = restoredCard.locator('.answer-quote-highlight')
  const restoredBubble = restoredCard.locator('.answer-quote-bubble')
  await restoredHighlight.first().waitFor()
  assert.equal((await restoredHighlight.allInnerTexts()).join(''), quote, '刷新后应从本地记录恢复原文高亮')
  assert.match(await restoredBubble.getAttribute('title'), new RegExp(note), '刷新后应恢复批注内容')
  await restoredCard.getByRole('button', { name: '原文出处', exact: true }).click()
  assert.match(await restoredHighlight.first().getAttribute('class'), /source-located/, '原文出处应定位并强调对应高亮')
  await restoredBubble.click()
  assert.equal(await page.getByLabel('批注内容').inputValue(), note, '刷新后的气泡应继续打开同一条批注')
  await page.getByRole('button', { name: '关闭批注编辑', exact: true }).click()
  await restoredCard.screenshot({ path: path.join(output, 'quote-highlight-restored.png') })

  await restoredCard.locator('.answer-content p').first().evaluate((element) => {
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
  await page.getByRole('button', { name: '批注', exact: true }).click()
  assert.equal(await page.locator('.annotation-composer-editor blockquote').innerText(), quote, '已有高亮仍可选择，且批注图标不得混入新引用')
  const roundsBeforeNoteJoin = await page.locator('.discussion-round').count()
  await page.getByLabel('批注内容').fill('请解释这条建议的依据和适用边界。')
  await page.getByRole('button', { name: '保存并加入对话框', exact: true }).click()
  assert.equal(await page.getByLabel('向所选 AI 席位提问').inputValue(), '@A 请解释这条建议的依据和适用边界。')
  assert.equal(await page.locator('.discussion-round').count(), roundsBeforeNoteJoin, '批注加入对话框不得自动发送')
  await page.getByRole('button', { name: '移除对 DeepSeek 的引用', exact: true }).click()

  const roundsBeforeAgree = await page.locator('.discussion-round').count()
  await restoredCard.locator('.answer-content p').nth(1).evaluate((element) => {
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
  await page.getByRole('button', { name: '赞同', exact: true }).click()
  const agreeBubble = restoredCard.locator('.answer-quote-bubble.agree')
  await agreeBubble.waitFor()
  assert.equal(await agreeBubble.getAttribute('data-icon'), 'thumbs-up')
  assert.equal(await page.locator('.discussion-round').count(), roundsBeforeAgree)
  assert.equal(await page.locator('.composer-quote').count(), 0)

  await agreeBubble.click()
  await page.getByRole('button', { name: '删除', exact: true }).click()
  await restoredCard.locator('.answer-annotation.agree').waitFor({ state: 'detached' })
  assert.equal(await restoredCard.locator('.answer-quote-highlight.agree').count(), 0)
  assert.equal(await restoredCard.locator('.answer-quote-bubble.agree').count(), 0)
  assert.equal(await page.locator('.discussion-round').count(), roundsBeforeAgree, '删除批注不得调用 AI 或新增轮次')
  await page.waitForTimeout(200)
  await page.reload()
  await page.locator('#quote-source-round-deepseek .answer-content').waitFor()
  assert.equal(await page.locator('#quote-source-round-deepseek .answer-annotation.agree').count(), 0, '删除后刷新不得恢复批注')

  const roundsBeforeChallenge = await page.locator('.discussion-round').count()
  const challengeCard = page.locator('#quote-source-round-deepseek')
  await challengeCard.locator('.answer-content p').nth(1).evaluate((element) => {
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
  await page.getByRole('button', { name: '质疑', exact: true }).click()
  const challengeAnnotation = challengeCard.locator('.answer-annotation.challenge')
  await challengeAnnotation.waitFor()
  assert.match(await challengeAnnotation.locator('header span').innerText(), /质疑/)
  assert.equal(await challengeCard.locator('.answer-quote-bubble.challenge').count(), 0, '质疑进入问题队列后不再显示重复的普通气泡')
  const challengeIssueBubble = challengeCard.locator('.minutes-issue-bubble.pending')
  await challengeIssueBubble.waitFor()
  assert.match(await challengeIssueBubble.getAttribute('data-minutes-issue'), /^challenge-/)
  assert.equal(await challengeCard.locator('.answer-quote-highlight.challenge.minutes-issue-highlight.pending').count(), 1)
  assert.equal(await page.locator('.discussion-round').count(), roundsBeforeChallenge, '质疑只保存记录，不得自动调用 AI')
  assert.equal(await page.locator('.composer-quote').count(), 0, '质疑默认不得自动加入输入框')
  await challengeAnnotation.screenshot({ path: path.join(output, 'annotation-challenge-yellow.png') })
  await page.reload()
  await page.locator('#quote-source-round-deepseek .answer-annotation.challenge').waitFor()
  assert.equal(await page.locator('#quote-source-round-deepseek .answer-quote-highlight.challenge').count(), 1, '刷新后应恢复质疑高亮')

  const readingCard = page.locator('#quote-source-round-deepseek')
  await readingCard.getByRole('button', { name: '整栏阅读', exact: true }).click()
  assert.match(await readingCard.getAttribute('class'), /reading/)
  const drag = await readingCard.locator('.answer-content p').last().evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0)
    const first = rects[0]
    const last = rects[rects.length - 1]
    return {
      startX: first.left + 2,
      startY: first.top + first.height / 2,
      endX: last.right - 2,
      endY: last.top + last.height / 2,
    }
  })
  await page.mouse.move(drag.startX, drag.startY)
  await page.mouse.down()
  await page.mouse.move(drag.endX, drag.endY, { steps: 24 })
  await page.mouse.up()
  await page.locator('.selection-toolbar').waitFor()
  assert.ok(await readingCard.locator('.selection-highlight').count() > 0, '整栏阅读中真实拖选后必须显示原文高亮')
  await readingCard.screenshot({ path: path.join(output, 'reading-selection-active.png') })
  await page.getByRole('button', { name: '赞同', exact: true }).click()
  await readingCard.locator('.answer-annotation.agree').waitFor()
  assert.equal(await readingCard.locator('.answer-quote-bubble.agree').count(), 1)
  await readingCard.locator('.answer-annotation.agree').getByRole('button', { name: '原文出处', exact: true }).click()
  assert.match(await readingCard.locator('.answer-quote-highlight.agree').first().getAttribute('class'), /source-located/)
  await readingCard.getByRole('button', { name: '退出整栏', exact: true }).click()
  assert.equal(await readingCard.locator('.answer-annotation.agree').count(), 1, '退出整栏后赞同批注仍应保留')
  assert.equal((await readingCard.locator('.answer-quote-highlight.agree').allInnerTexts()).join(''), readingQuote)

  assert.deepEqual(errors, [])
  console.log(JSON.stringify({
    result: 'PASS',
    activeSelectionHighlight: true,
    persistentHighlight: true,
    crossInlineQuote: true,
    composerFocus: true,
    survivesSend: true,
    survivesReload: true,
    bubbleReopensSavedNote: true,
    collapsibleAnnotations: true,
    mouseupOutsideContent: true,
    readingMouseSelection: true,
    readingAgreePersisted: true,
    challengeMenuAndColor: true,
    challengePersistedWithoutSending: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
