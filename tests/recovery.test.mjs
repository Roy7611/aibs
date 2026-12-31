import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'recovery-chrome-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

const prompt = 'AI+中医是否可行？有没有商业价值和变现可能？'
const topicId = 'recovery-topic'
const deepseekHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Recovered D</title></head><body>
<div class="ds-markdown"><h3>可行性：已有实践</h3><p><strong>D 已恢复回答：</strong>先验证合规边界。</p></div>
<textarea placeholder="Message DeepSeek"></textarea><div role="button" class="ds-button ds-button--primary ds-button--filled ds-button--circle ds-button--disabled"></div>
<script>window.__sendCount=0;document.querySelector('[role=button]').addEventListener('click',()=>window.__sendCount++);</script>
</body></html>`
const googleHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Recovered G</title></head><body>
<div class="CKgc1d" data-scope-id="turn"><div class="mZJni" jsname="KFl8ub" id="answer"><p>[突显文字开始]</p><h3>AI+中医具有可行性</h3><p>G 新回答：先验证商业模式。</p><p>[突显文字结束]</p></div></div>
<textarea class="ITIRGe"></textarea><button data-xid="input-plate-send-button" aria-label="发送" disabled></button>
<script>
window.__sendCount=0;document.querySelector('[data-xid=input-plate-send-button]').addEventListener('click',()=>window.__sendCount++);
</script></body></html>`

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 960 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})
const errors = []
try {
  await context.route('https://chat.deepseek.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: deepseekHtml }))
  await context.route('https://www.google.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: googleHtml }))
  const dPage = await context.newPage()
  await dPage.goto('https://chat.deepseek.com/a/chat/s/recovered')
  const gPage = await context.newPage()
  await gPage.goto('https://www.google.com/search?udm=50&q=recovered')

  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  const latestGoogle = await page.evaluate(async () => {
    const tab = (await chrome.tabs.query({ url: 'https://www.google.com/search*' })).find((item) => item.url.includes('q=recovered'))
    return chrome.tabs.sendMessage(tab.id, { type: 'AIBS_READ_LATEST' })
  })
  assert.equal(latestGoogle.ok, true)
  assert.equal(latestGoogle.generating, false)
  assert.match(latestGoogle.text, /G 新回答：先验证商业模式/)
  assert.match(latestGoogle.html, /<h3>AI\+中医具有可行性<\/h3>/, '应读取精确正文节点中的标题 HTML')
  assert.doesNotMatch(latestGoogle.text, /突显文字/)
  assert.doesNotMatch(latestGoogle.html, /突显文字/)

  await page.evaluate(async ({ prompt, topicId }) => {
    const recoveredAt = new Date().toISOString()
    const localAt = new Date(Date.now() - 22).toISOString()
    const tabs = await chrome.tabs.query({})
    const tabIds = {
      deepseek: tabs.find((tab) => tab.url.includes('chat.deepseek.com')).id,
      google: tabs.find((tab) => tab.url.includes('www.google.com/search')).id,
    }
    const dirtyGoogleHtml = '<div><table><tbody><tr><th></th><td></td></tr></tbody></table><button>分享</button><div aria-hidden="true">隐藏界面数据</div></div>'
    const session = {
      id: 'session-recovery', tabIds, rounds: [],
      activeRound: {
        id: 'round-recovery', prompt, createdAt: recoveredAt, attachments: [],
        answers: {
          deepseek: { status: 'running', text: '', html: '', error: '', url: '' },
          google: { status: 'done', text: '“AI+中医”在技术上可行。\n一、 为什么具有可行性？\n先验证合规与商业模式。', html: dirtyGoogleHtml, error: '', url: '' },
        },
      },
    }
    const stored = await chrome.storage.local.get('aibs-workspaces')
    await chrome.storage.local.set({ 'aibs-workspaces': { ...(stored['aibs-workspaces'] || {}), [topicId]: session } })
    const error = 'A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received'
    const topic = {
      id: topicId, projectId: 'project-default', title: prompt, createdAt: localAt, updatedAt: localAt,
      selectedAgentIds: ['deepseek', 'google'], seatOrder: ['deepseek', 'google'], activeStage: 'think', deliveries: {},
      rounds: [{
        id: 'local-recovery', prompt, createdAt: localAt, stage: 'think', attachments: [],
        answers: {
          deepseek: { status: 'error', text: '', html: '', error, url: '' },
          google: { status: 'error', text: '', html: '', error, url: '' },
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
      events.put({ id: 'local-recovery:user', topicId, seq: 1, createdAt: localAt, actorType: 'user', actorId: 'user', seatCode: 'I', stage: 'think', kind: 'message', text: prompt, roundId: 'local-recovery', references: [], contextVersion: 0, status: 'done' })
      for (const [seq, agentId] of [[2, 'deepseek'], [3, 'google']]) {
        events.put({ id: `local-recovery:${agentId}`, topicId, seq, createdAt: localAt, actorType: 'agent', actorId: agentId, seatCode: agentId === 'deepseek' ? 'D' : 'G', stage: 'think', kind: 'answer', text: error, html: '', roundId: 'local-recovery', references: ['local-recovery:user'], contextVersion: 0, status: 'error' })
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    localStorage.setItem('aibs-active-topic', topicId)
  }, { prompt, topicId })

  await page.reload({ waitUntil: 'domcontentloaded' })
  try {
    await page.locator('.answer-card[data-agent="deepseek"] .answer-status.done').waitFor({ timeout: 15000 })
  } catch (error) {
    console.log('恢复失败页面：', await page.locator('body').innerText())
    console.log('恢复失败状态：', JSON.stringify(await page.evaluate((id) => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId: id }), topicId)))
    await page.screenshot({ path: path.join(output, 'recovery-initial-failure.png'), fullPage: true })
    throw error
  }
  await page.locator('.answer-card[data-agent="google"] .answer-status.done').waitFor({ timeout: 15000 })
  assert.equal(await page.locator('.discussion-round').count(), 1)
  assert.equal(await page.locator('.answer-error').count(), 0)
  assert.match(await page.locator('.answer-card[data-agent="deepseek"] .answer-content').innerText(), /D 已恢复回答/)
  assert.match(await page.locator('.answer-card[data-agent="google"] .answer-content').innerText(), /先验证合规与商业模式/)
  assert.equal(await page.locator('.answer-card[data-agent="google"] .answer-content table').count(), 0)
  assert.equal(await page.locator('.answer-card[data-agent="google"] .answer-content button').count(), 0)
  assert.ok(await page.locator('.answer-card[data-agent="google"] .answer-content h3').count() > 0)
  assert.equal(await dPage.evaluate(() => window.__sendCount), 0, '恢复不得重新发送 DeepSeek 问题')
  assert.equal(await gPage.evaluate(() => window.__sendCount), 0, '恢复不得重新发送 Google 问题')

  const state = await page.evaluate((id) => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId: id }), topicId)
  assert.equal(state.session.activeRound, null)
  assert.equal(state.session.rounds.length, 1)
  assert.equal(state.session.rounds[0].answers.deepseek.status, 'done')

  const dCard = page.locator('.answer-card[data-agent="deepseek"]')
  const gCard = page.locator('.answer-card[data-agent="google"]')
  const dReadingButton = dCard.locator('.answer-read-button')
  const gReadingButton = gCard.locator('.answer-read-button')
  await dReadingButton.click()
  assert.equal(await dCard.evaluate((card) => card.classList.contains('reading')), true)
  assert.equal(await dReadingButton.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await page.locator('.answers-grid > *').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-agent'))), ['deepseek', 'google'])
  assert.equal(await dCard.locator('.answer-content').evaluate((node) => getComputedStyle(node).fontSize), '17px')
  const contentWidth = await dCard.locator('.answer-content').evaluate((node) => node.getBoundingClientRect().width)
  const focusedCardWidth = await dCard.evaluate((node) => node.getBoundingClientRect().width)
  assert.ok(contentWidth >= focusedCardWidth - 4, '聚焦正文必须铺满卡片可用宽度，不得再限制为窄栏')
  const dFocused = await dCard.boundingBox()
  const gCompact = await gCard.boundingBox()
  assert.ok(dFocused && gCompact)
  assert.ok(Math.abs(dFocused.y - gCompact.y) < 2, '聚焦后两张卡必须留在同一排')
  assert.ok(dFocused.width > gCompact.width * 3, '当前卡应占满剩余宽度，其他卡收成窄条')
  assert.equal(await gCard.locator('.answer-content').isVisible(), false, '窄条不得继续占用正文空间')
  await page.screenshot({ path: path.join(output, 'reading-focus-d.png'), fullPage: true })

  await gReadingButton.click()
  assert.equal(await dReadingButton.getAttribute('aria-pressed'), 'true')
  assert.equal(await gReadingButton.getAttribute('aria-pressed'), 'true')
  const dMulti = await dCard.boundingBox()
  const gMulti = await gCard.boundingBox()
  assert.ok(dMulti && gMulti)
  assert.ok(Math.abs(dMulti.y - gMulti.y) < 2, '多席横读必须保持同一排')
  assert.ok(Math.abs(dMulti.width - gMulti.width) < 2, '多张阅读卡应平分剩余宽度')
  assert.equal(await gCard.locator('.answer-content').isVisible(), true)
  await page.screenshot({ path: path.join(output, 'reading-multi.png'), fullPage: true })

  await dReadingButton.click()
  assert.equal(await dReadingButton.getAttribute('aria-pressed'), 'false')
  assert.equal(await gReadingButton.getAttribute('aria-pressed'), 'true')
  assert.equal(await dCard.locator('.answer-content').isVisible(), false)
  assert.equal(await gCard.locator('.answer-content').isVisible(), true)
  await gReadingButton.click()
  assert.equal(await page.locator('.answer-card.reading').count(), 0)
  assert.equal(await page.locator('.answers-grid.has-reading').count(), 0)

  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.answer-card[data-agent="deepseek"] .answer-status.done').waitFor({ timeout: 15000 })
  assert.equal(await page.locator('.discussion-round').count(), 1)
  assert.equal(await page.locator('.answer-error').count(), 0)
  assert.equal(await page.locator('.answer-card[data-agent="google"] .answer-content table').count(), 0)
  const repairedEvents = await page.evaluate(async (id) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const events = await new Promise((resolve, reject) => {
      const request = db.transaction('events', 'readonly').objectStore('events').index('by-topic').getAll(id)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return events
  }, topicId)
  for (const [agentId, seq] of [['deepseek', 2], ['google', 3]]) {
    const event = repairedEvents.find((item) => item.id === `local-recovery:${agentId}`)
    assert.equal(event.status, 'done')
    assert.equal(event.seq, seq)
    assert.doesNotMatch(event.text, /asynchronous response/)
  }

  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    window.__chiefPrompts = []
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_SYNTHESIZE') {
        window.__chiefPrompts.push(message.prompt)
        return Promise.resolve({
          ok: true,
          round: {
            id: `chief-context-${window.__chiefPrompts.length}`, prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
            answers: {
              [message.chairmanId]: {
                status: 'done',
                text: '## 研究目标与当前问题\n验证 AI+中医。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\nD：先验证合规边界。\n\n## 共识与核心分歧\n需继续验证。\n\n## 下一步与所需证据\n合规证据。',
                html: '<p>记录人纪要</p>', error: '', url: '',
              },
            },
          },
        })
      }
      if (message.type !== 'AIBS_ASK') return original(message)
      window.__lastAsk = message
      const agentId = message.agentIds[0]
      return Promise.resolve({
        ok: true,
        round: {
          id: 'round-context-check', prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
          answers: { [agentId]: { status: 'done', text: '上下文检查回答', html: '<p>上下文检查回答</p>', error: '', url: '' } },
        },
      })
    }
  })
  await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).click()
  await page.getByLabel('向所选 AI 席位提问').fill('@B 请评价 D 的方案。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.discussion-round').last().locator('.answer-status.done').waitFor({ timeout: 15000 })
  const sentPrompt = await page.evaluate(() => window.__lastAsk.promptByAgent.google)
  const chiefPrompts = await page.evaluate(() => window.__chiefPrompts)
  assert.equal(chiefPrompts.length, 2, '首次辩论前建立记录人纪要，回答后滚动更新')
  assert.match(chiefPrompts[0], /D 已恢复回答/)
  assert.doesNotMatch(chiefPrompts[0], /asynchronous response|本次回答失败/)
  if (sentPrompt.includes('【记录人共享纪要】')) {
    assert.match(sentPrompt, /暂不可用。不要虚构其他席位观点/, '记录人尚未返回时立即发送，并明确禁止虚构他人观点')
  } else {
    assert.match(sentPrompt, /记录人 `A·老弟`的共享纪要 v1/)
    assert.match(sentPrompt, /D：先验证合规边界/)
  }
  assert.doesNotMatch(sentPrompt, /D 已恢复回答|asynchronous response|本次回答失败/)

  const firstRound = page.locator('.discussion-round').first()
  const roundCountBeforeReconcile = await page.locator('.discussion-round').count()
  await firstRound.getByRole('button', { name: '求同存异', exact: true }).click()
  await firstRound.locator('.moderation-summary').waitFor({ timeout: 15000 })
  const reconciledPrompts = await page.evaluate(() => window.__chiefPrompts)
  assert.equal(reconciledPrompts.length, 3, '求同存异应单独调用记录人，不新增普通讨论轮次')
  assert.match(reconciledPrompts[2], /D 已恢复回答/)
  assert.match(reconciledPrompts[2], /“AI\+中医”在技术上可行/)
  assert.match(reconciledPrompts[2], /## 共识[\s\S]*## 核心分歧/)
  assert.equal(await page.locator('.discussion-round').count(), roundCountBeforeReconcile)
  assert.match(await firstRound.locator('.moderation-content').innerText(), /记录人纪要/)
  await firstRound.screenshot({ path: path.join(output, 'round-reconcile.png') })

  async function selectQuote(text) {
    await firstRound.locator('.answer-card[data-agent="deepseek"] .answer-content').evaluate((element, target) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      let node = walker.nextNode()
      while (node && !(node.textContent || '').includes(target)) node = walker.nextNode()
      if (!node) throw new Error(`找不到待引用文字：${target}`)
      const start = (node.textContent || '').indexOf(target)
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + target.length)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
    }, text)
    await page.locator('.selection-toolbar').waitFor()
  }

  const quote = '先验证合规边界。'
  await selectQuote(quote)
  await page.getByRole('button', { name: '添加到对话框', exact: true }).click()
  await firstRound.locator('.answer-annotation.quote').waitFor()
  assert.match(await page.locator('.composer-quote').innerText(), /先验证合规边界/)
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '向所选 AI 席位提问')
  assert.equal(await page.locator('.composer-quote').evaluate((element) => !!element.closest('.composer')), true, '引用条应位于输入框容器内')
  assert.equal(await page.locator('.composer-quote > span').evaluate((element) => getComputedStyle(element).whiteSpace), 'nowrap')
  assert.equal(await page.getByLabel('向所选 AI 席位提问').getAttribute('placeholder'), '针对引用内容输入你的回答、意见或追问…')
  await page.getByLabel('向所选 AI 席位提问').fill('我的回答是：先锁定一个细分客户群。')
  assert.equal(await page.getByLabel('向所选 AI 席位提问').inputValue(), '我的回答是：先锁定一个细分客户群。')
  await page.locator('.composer').screenshot({ path: path.join(output, 'compact-quote-composer.png') })
  await page.getByLabel('向所选 AI 席位提问').fill('')
  await page.getByRole('button', { name: '移除对 DeepSeek 的引用', exact: true }).click()
  assert.equal(await page.locator('.composer-quote').count(), 0)

  await selectQuote(quote)
  const roundsBeforeOpinion = await page.locator('.discussion-round').count()
  await page.getByRole('button', { name: '反对', exact: true }).click()
  await firstRound.locator('.answer-annotation.disagree').waitFor()
  assert.equal(await firstRound.locator('.answer-annotation.quote').count(), 0, '同一处引用转为反对时应合并记录')
  assert.equal(await firstRound.locator('.answer-annotation').count(), 1, '同一处原文不得重复生成多条引用')
  assert.equal(await firstRound.locator('.answer-quote-bubble.disagree').getAttribute('data-icon'), 'thumbs-down')
  assert.equal(await page.locator('.discussion-round').count(), roundsBeforeOpinion, '赞同／反对只记录，不得新增 AI 讨论轮次')
  assert.equal(await page.locator('.composer-quote').count(), 0, '赞同／反对不得自动进入发送输入框')
  await firstRound.locator('.answer-quote-bubble').click()
  const note = '三台车无法暴露拥堵，建议至少模拟十台。'
  await page.getByLabel('批注内容').fill(note)
  await page.screenshot({ path: path.join(output, 'annotation-editor.png'), fullPage: true })
  const roundsBeforeNote = await page.locator('.discussion-round').count()
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await firstRound.locator('.answer-annotation.disagree').waitFor()
  assert.match(await firstRound.locator('.answer-annotation.disagree').innerText(), /三台车无法暴露拥堵/)
  assert.equal(await page.locator('.discussion-round').count(), roundsBeforeNote, '仅保存批注不得调用 AI 或新增轮次')

  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.answer-card[data-agent="deepseek"] .answer-status.done').first().waitFor({ timeout: 15000 })
  const persistedFirstRound = page.locator('.discussion-round').first()
  await persistedFirstRound.locator('.answer-annotation.disagree').waitFor()
  assert.match(await persistedFirstRound.locator('.answer-annotation.disagree').innerText(), /三台车无法暴露拥堵/)
  await page.getByRole('button', { name: '切换到各抒己见模式', exact: true }).click()
  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    chrome.runtime.sendMessage = (message) => {
      if (message.type !== 'AIBS_ASK') return original(message)
      window.__quoteAsk = message
      return Promise.resolve({
        ok: true,
        round: {
          id: 'round-quote-check', prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
          answers: { deepseek: { status: 'done', text: '已收到引用和批注', html: '<p>已收到引用和批注</p>', error: '', url: '' } },
        },
      })
    }
  })
  await persistedFirstRound.locator('.answer-annotation').getByRole('button', { name: '加入对话框', exact: true }).click()
  assert.match(await page.locator('.composer-quote.disagree').getAttribute('title'), /三台车无法暴露拥堵/, '紧凑显示仍保留完整批注')
  assert.match(await page.getByLabel('向所选 AI 席位提问').inputValue(), /^@A · 老弟 我对上述观点表示反对/)
  const roundsBeforeQuoteSend = await page.locator('.discussion-round').count()
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.discussion-round').last().locator('.answer-status.done').waitFor({ timeout: 15000 })
  const quoteAsk = await page.evaluate(() => window.__quoteAsk)
  assert.match(quoteAsk.prompt, /【I 的引用 1｜`A·老弟`｜反对】/)
  assert.match(quoteAsk.prompt, /先验证合规边界/)
  assert.match(quoteAsk.prompt, /【I 的批注】\n三台车无法暴露拥堵，建议至少模拟十台/)
  assert.match(quoteAsk.prompt, /【I 的本轮发言】\n@A · 老弟 我对上述观点表示反对/)
  assert.match(quoteAsk.promptByAgent.deepseek, /先验证合规边界/)
  assert.equal(await page.locator('.discussion-round').count(), roundsBeforeQuoteSend + 1)
  assert.equal(await page.locator('.discussion-round').last().locator('.user-question').innerText(), '@A · 老弟 我对上述观点表示反对。')
  assert.equal(await page.locator('.composer-quote').count(), 0)
  await page.screenshot({ path: path.join(output, 'annotations-flow.png'), fullPage: true })

  const roundsBeforeEnter = await page.locator('.discussion-round').count()
  await page.getByLabel('向所选 AI 席位提问').fill('@A 默认回车发送测试')
  await page.getByLabel('向所选 AI 席位提问').press('Enter')
  await page.waitForFunction((count) => document.querySelectorAll('.discussion-round').length === count + 1 && document.querySelector('.discussion-round:last-child .answer-status.done'), roundsBeforeEnter, { timeout: 15000 })
  assert.equal(await page.getByLabel('向所选 AI 席位提问').inputValue(), '', '默认 Enter 应立即发送')

  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByLabel('发送快捷键', { exact: true }).selectOption('ctrl-enter')
  await page.keyboard.press('Escape')
  const roundsBeforeCtrl = await page.locator('.discussion-round').count()
  await page.getByLabel('向所选 AI 席位提问').fill('@A Ctrl 回车发送测试')
  await page.getByLabel('向所选 AI 席位提问').press('Enter')
  assert.equal(await page.locator('.discussion-round').count(), roundsBeforeCtrl, 'Ctrl 模式下单独 Enter 只能换行')
  assert.match(await page.getByLabel('向所选 AI 席位提问').inputValue(), /\n$/)
  await page.getByLabel('向所选 AI 席位提问').press('Control+Enter')
  await page.waitForFunction((count) => document.querySelectorAll('.discussion-round').length === count + 1 && document.querySelector('.discussion-round:last-child .answer-status.done'), roundsBeforeCtrl, { timeout: 15000 })
  await page.getByRole('button', { name: '设置', exact: true }).click()
  assert.equal(await page.getByLabel('发送快捷键', { exact: true }).inputValue(), 'ctrl-enter')
  assert.equal(await page.evaluate(() => localStorage.getItem('aibs-send-shortcut')), 'ctrl-enter')
  await page.keyboard.press('Escape')
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({
    result: 'PASS',
    orphanRoundRecoveredWithoutResend: true,
    localErrorRoundMergedByPromptAndTime: true,
    latestAnswerReadCapability: true,
    googleShellAndEmptyTableRemoved: true,
    readingModeAndFixedSeatOrder: true,
    recoveryPersistsAfterReload: true,
    staleErrorEventsReplaced: true,
    failedEventsExcludedFromPrompt: true,
    reconcileUsesChiefWithoutNewRound: true,
    quoteAnnotationPersistenceAndRouting: true,
    configurableSendShortcut: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
