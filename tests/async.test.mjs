import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'async-chrome-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

const deepseekHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Async D</title></head><body>
<main id="conversation"></main><textarea placeholder="Message DeepSeek"></textarea>
<div class="ds-button ds-button--primary ds-button--filled ds-button--circle ds-button--disabled" role="button"></div>
<script>
window.__prompts=[];
const input=document.querySelector('textarea'),send=document.querySelector('[role=button]');
input.addEventListener('input',()=>send.classList.toggle('ds-button--disabled',!input.value));
send.addEventListener('click',()=>{
  if(send.classList.contains('ds-button--disabled'))return;
  const prompt=input.value;window.__prompts.push(prompt);input.value='';
  const answer=document.createElement('div');answer.className='ds-markdown';document.querySelector('#conversation').append(answer);
  send.classList.add('ds-button--disabled');
  setTimeout(()=>{answer.innerHTML='<p>D 正在流式回答</p>'},200);
  setTimeout(()=>{answer.innerHTML='<p>D 已完成：'+prompt+'</p>';send.classList.remove('ds-button--disabled')},1200);
});
</script></body></html>`
const kimiHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Async K retry</title></head><body>
<main id="conversation"></main><button data-testid="project-selector-trigger">我的项目</button><div class="chat-input-editor" role="textbox" contenteditable="true"></div>
<div class="send-button-container disabled"></div>
<script>
window.__prompts=[];
const input=document.querySelector('.chat-input-editor'),send=document.querySelector('.send-button-container');
input.addEventListener('input',()=>send.classList.toggle('disabled',!input.innerText.trim()));
send.addEventListener('click',()=>{
  if(send.classList.contains('disabled'))return;
  const prompt=input.innerText;window.__prompts.push(prompt);input.innerText='';send.classList.add('disabled','stop');
  if(window.__prompts.length===1)return;
  const answer=document.createElement('div');answer.className='markdown-container';document.querySelector('#conversation').append(answer);
  setTimeout(()=>{answer.innerHTML='<p>K 重试完成：'+prompt+'</p>';send.classList.remove('disabled','stop')},350);
});
</script></body></html>`

const qwenHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock Qwen</title></head><body>
<main id="conversation"></main><div role="textbox" data-slate-editor="true" contenteditable="true"></div><button aria-label="发送消息" disabled></button>
<script>
window.__prompts=[];
const input=document.querySelector('[role=textbox]'),send=document.querySelector('[aria-label="发送消息"]');
let editorValue='';
function renderEditor(value){editorValue=value;input.innerText=value;send.disabled=!value.trim()}
input.addEventListener('beforeinput',event=>{if(event.inputType!=='insertText')return;event.preventDefault();renderEditor(event.data||'')});
send.addEventListener('click',()=>{
  const prompt=editorValue.trim();if(!prompt)return;window.__prompts.push(prompt);renderEditor('');
  const card=document.createElement('div');card.className='answer-common-card undefined';
  const answer=document.createElement('div');answer.className='qk-markdown qk-markdown-react qk-markdown-complete';answer.id='qk-markdown-react';
  card.append(answer);document.querySelector('#conversation').append(card);
  setTimeout(()=>{answer.innerHTML='<div class="qk-md-paragraph"><strong class="qk-md-strong"><span class="qk-md-text complete">Q 已收回真实结构回答：</span></strong>'+prompt+'</div><div class="qk-md-paragraph qk-md-has-multi-modal"><div data-qianwen-card="doc_common_card" data-message-id="doc-1" data-exposure-extra="{&quot;format&quot;:&quot;docx&quot;}"><div class="title-gmVvaF">无标题</div><div class="tag-Mxltl4">已排版</div><div class="description-O1zSt4">创建于 12-19 18:15</div><img alt="整页文档预览"></div></div>'},400);
});
</script></body></html>`

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 900 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})
const errors = []
try {
  await context.route('https://chat.deepseek.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: deepseekHtml }))
  await context.route('https://www.kimi.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: kimiHtml }))
  await context.route('https://www.qianwen.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: qwenHtml }))
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  const dPage = await context.newPage()
  await dPage.goto('https://chat.deepseek.com/')
  const kPage = await context.newPage()
  await kPage.goto('https://www.kimi.com/')
  const qPage = await context.newPage()
  await qPage.goto('https://www.qianwen.com/chat/cf2cdfe6c758463ebeaf7e766128ed81')
  await page.bringToFront()

  await page.getByLabel('向所选 AI 席位提问').fill('验证各席位独立异步回答。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const asyncDCard = page.locator('.answer-card[data-agent="deepseek"]')
  const asyncKCard = page.locator('.answer-card[data-agent="kimi"]')
  await asyncDCard.locator('.answer-status.streaming').waitFor({ timeout: 10000 })
  assert.match(await asyncDCard.locator('.answer-status.streaming').innerText(), /回答中/)
  assert.match(await asyncDCard.locator('.answer-content').innerText(), /D 正在流式回答/)
  try {
    await asyncKCard.locator('.answer-status.thinking').waitFor({ timeout: 20000 })
  } catch (error) {
    console.log('K 等待阶段页面：', await page.locator('body').innerText())
    console.log('K 等待阶段状态：', JSON.stringify(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId: localStorage.getItem('aibs-active-topic') }))))
    console.log('K 页面问题：', await kPage.evaluate(() => window.__prompts))
    await page.screenshot({ path: path.join(output, 'async-k-thinking-failure.png'), fullPage: true })
    throw error
  }
  assert.match(await asyncKCard.locator('.answer-status.thinking').innerText(), /思考中/)
  assert.match(await asyncKCard.locator('.answer-waiting').innerText(), /等待首个回答/)
  try {
    await page.locator('.answer-card[data-agent="deepseek"] .answer-status.done').waitFor({ timeout: 15000 })
  } catch (error) {
    console.log('异步测试页面：', await page.locator('body').innerText())
    console.log('异步测试状态：', JSON.stringify(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId: localStorage.getItem('aibs-active-topic') }))))
    console.log('D 页面问题：', await dPage.evaluate(() => window.__prompts))
    throw error
  }
  await page.locator('.answer-card[data-agent="kimi"] .answer-status.running').waitFor({ timeout: 5000 })
  assert.match(await page.locator('.answer-card[data-agent="deepseek"] .answer-content').innerText(), /D 已完成/)
  assert.equal(await page.getByRole('button', { name: '结束等待', exact: true }).count(), 1)
  assert.equal(await page.locator('.answer-card[data-agent="kimi"] .answer-status.done').count(), 0)

  await page.locator('.answer-card[data-agent="kimi"]').getByRole('button', { name: '移出本轮', exact: true }).click()
  await page.getByRole('button', { name: '发送', exact: true }).waitFor({ timeout: 10000 })
  assert.match(await page.locator('.answer-card[data-agent="kimi"] .answer-error').innerText(), /已移出本轮/)
  assert.match(await page.locator('.answer-card[data-agent="deepseek"] .answer-content').innerText(), /D 已完成/)
  assert.equal(await page.locator('.discussion-round').count(), 1)

  const failedKimiCard = page.locator('.answer-card[data-agent="kimi"]')
  const retryButton = failedKimiCard.getByRole('button', { name: '重问一次 Kimi', exact: true })
  const lookAgainButton = failedKimiCard.getByRole('button', { name: '再看一次 Kimi', exact: true })
  assert.equal(await retryButton.count(), 1)
  assert.equal(await lookAgainButton.count(), 1)
  assert.equal(await failedKimiCard.locator('.answer-status.error').count(), 0, '失败卡片头部不再显示需处理')
  assert.equal(await failedKimiCard.locator('.answer-error .retry-agent-button').count(), 1, '重问按钮位于错误条内')
  assert.equal(await failedKimiCard.locator('.answer-actions .retry-agent-button').count(), 0, '底部操作区不再重复显示重问')
  assert.equal(await page.locator('.answer-card[data-agent="deepseek"]').getByRole('button', { name: /重问一次|再看一次/ }).count(), 0, '只有失败卡片显示异常处理按钮')
  await page.mouse.move(0, 0)
  await page.waitForTimeout(200)
  const actionStyles = await failedKimiCard.locator('.answer-error button').evaluateAll((buttons) => buttons.map((element) => ({
    color: getComputedStyle(element).color,
    background: getComputedStyle(element).backgroundColor,
    border: getComputedStyle(element).borderColor,
  })))
  assert.equal(actionStyles.length, 2)
  assert.deepEqual(actionStyles[0], actionStyles[1], '再看一次和重问一次必须共用同一套红色按钮样式')
  assert.equal(actionStyles[0].color, 'rgb(255, 250, 250)', '异常按钮使用浅色文字')
  const [retryRed, retryGreen, retryBlue] = actionStyles[0].background.match(/\d+/g)?.map(Number) || []
  assert.ok(retryRed > 120 && retryRed > retryGreen * 2 && retryRed > retryBlue * 1.5, `异常按钮应使用实心红底，实际为 ${actionStyles[0].background}`)
  await page.screenshot({ path: path.join(output, 'retry-failed-card.png'), fullPage: true })
  await page.getByRole('button', { name: '切换为暗黑模式', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await page.waitForTimeout(200)
  const darkActionStyles = await failedKimiCard.locator('.answer-error button').evaluateAll((buttons) => buttons.map((element) => getComputedStyle(element).backgroundColor))
  assert.equal(darkActionStyles[0], darkActionStyles[1], '暗黑模式下两个异常按钮也应保持一致')
  const [red, green, blue] = darkActionStyles[0].match(/\d+/g)?.map(Number) || []
  assert.ok(red > 120 && red > green * 2 && red > blue * 1.5, `暗黑模式异常按钮应保持红色，实际为 ${darkActionStyles[0]}`)
  await page.screenshot({ path: path.join(output, 'retry-failed-card-dark.png'), fullPage: true })
  await page.getByRole('button', { name: '切换为明亮模式', exact: true }).click()
  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    window.__retryRequests = []
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_OPEN_TAB' || message.type === 'AIBS_ASK') {
        window.__retryRequests.push({ type: message.type, agentId: message.agentId, agentIds: message.agentIds })
      }
      return original(message)
    }
  })
  await retryButton.click()
  await page.waitForFunction(() => window.__retryRequests?.some((message) => message.type === 'AIBS_ASK'), undefined, { timeout: 15000 })
  const retryRequests = await page.evaluate(() => window.__retryRequests)
  assert.deepEqual(retryRequests.map((message) => message.type), ['AIBS_OPEN_TAB', 'AIBS_ASK'], '重问前必须先打开对应 AI 网页')
  assert.equal(retryRequests[0].agentId, 'kimi')
  assert.deepEqual(retryRequests[1].agentIds, ['kimi'], '重问只能包含当前失败席位')
  const kimiIsVisible = await page.evaluate(async () => (await chrome.tabs.query({ active: true })).some((tab) => tab.url?.includes('www.kimi.com')))
  assert.equal(kimiIsVisible, true, '发送重问时对应 AI 网页必须处于可见活动标签页')
  await failedKimiCard.locator('.answer-status.done').waitFor({ timeout: 15000 })
  assert.match(await failedKimiCard.locator('.answer-content').innerText(), /K 重试完成/)
  assert.equal(await page.locator('.discussion-round').count(), 1, '重问不得新增讨论轮次')
  assert.equal(await dPage.evaluate(() => window.__prompts.length), 1, '重问 K 不得重新询问 D')
  assert.equal(await kPage.evaluate(() => window.__prompts.length), 2, '重问只向 K 再发送一次')
  assert.equal(await failedKimiCard.getByRole('button', { name: '重问一次 Kimi', exact: true }).count(), 0, '成功后重问按钮消失')
  await page.getByRole('button', { name: '发送', exact: true }).waitFor({ timeout: 10000 })

  await page.getByRole('button', { name: '收起第 1 轮回答', exact: true }).click()
  const firstRound = page.locator('.discussion-round').first()
  const firstRoundCards = firstRound.locator('.answer-card')
  assert.ok(await firstRoundCards.count() >= 2, '本轮应保留全部席位卡片')
  assert.equal(await firstRoundCards.evaluateAll((cards) => cards.every((card) => card.classList.contains('collapsed'))), true, '轮次按钮应收起全部回答卡片')
  assert.equal(await firstRound.locator('.collapsed-round-summary').count(), 0, '不得再显示整轮收起提示条')
  assert.equal(await firstRound.locator('.answers-grid').isVisible(), true, '收起后仍保留多栏卡片')
  await page.screenshot({ path: path.join(output, 'retry-collapsed-light.png'), fullPage: true })
  await page.getByRole('button', { name: '切换为暗黑模式', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  const darkCollapsedBackground = await firstRound.locator('.answer-card.collapsed .answer-card-body').first().evaluate((element) => getComputedStyle(element).backgroundColor)
  const darkSidebarBackground = await page.locator('.topic-sidebar').evaluate((element) => getComputedStyle(element).backgroundColor)
  assert.equal(darkCollapsedBackground, darkSidebarBackground, '暗黑主题收起卡片使用对应正文底色')
  await page.screenshot({ path: path.join(output, 'retry-collapsed-dark.png'), fullPage: true })
  await page.getByRole('button', { name: '切换为明亮模式', exact: true }).click()
  await page.getByRole('button', { name: '展开第 1 轮回答', exact: true }).click()
  assert.equal(await firstRoundCards.evaluateAll((cards) => cards.every((card) => !card.classList.contains('collapsed'))), true, '轮次按钮应展开全部回答卡片')

  await page.getByLabel('向所选 AI 席位提问').fill('@A 单席继续下一轮。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  try {
    await page.locator('.discussion-round').nth(1).locator('.answer-card[data-agent="deepseek"] .answer-status.done').waitFor({ timeout: 15000 })
  } catch (error) {
    console.log('第二轮页面：', await page.locator('body').innerText())
    console.log('第二轮状态：', JSON.stringify(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId: localStorage.getItem('aibs-active-topic') }))))
    throw error
  }
  assert.equal(await page.locator('.discussion-round').count(), 2)
  assert.equal(await dPage.evaluate(() => window.__prompts.length), 2)
  assert.equal(await kPage.evaluate(() => window.__prompts.length), 2, '重试后的 K 不得收到未指定的下一轮问题')

  const followUpRound = page.locator('.discussion-round').nth(1)
  await followUpRound.getByRole('button', { name: '只看已答', exact: true }).click()
  assert.equal(await followUpRound.locator('.answer-seat-placeholder').count(), 0, '只看已答应收起本轮未提问席位')
  assert.equal(await followUpRound.locator('.answer-card').count(), 1, '只看已答应保留已回答席位')
  assert.equal(await followUpRound.locator('.answers-grid').evaluate((element) => element.style.getPropertyValue('--answer-count')), '1', '收起后已回答席位应占满可用栏宽')
  await followUpRound.screenshot({ path: path.join(output, 'round-answer-only.png') })
  await followUpRound.getByRole('button', { name: '显示全部席位', exact: true }).click()
  const kimiPlaceholder = followUpRound.locator('.answer-seat-placeholder[data-agent="kimi"]')
  await kimiPlaceholder.getByRole('button', { name: '补问 Kimi', exact: true }).waitFor()
  await kimiPlaceholder.screenshot({ path: path.join(output, 'follow-up-placeholder.png') })
  await kimiPlaceholder.getByRole('button', { name: '补问 Kimi', exact: true }).click()
  await followUpRound.locator('.answer-card[data-agent="kimi"] .answer-status.done').waitFor({ timeout: 15000 })
  assert.equal(await page.locator('.discussion-round').count(), 2, '补问不得新增讨论轮次')
  assert.equal(await dPage.evaluate(() => window.__prompts.length), 2, '补问 K 不得重新询问 D')
  assert.equal(await kPage.evaluate(() => window.__prompts.length), 3, '补问只向 K 发送一次')
  const followUpPrompt = await kPage.evaluate(() => window.__prompts[2])
  assert.match(followUpPrompt, /单席继续下一轮/)
  assert.doesNotMatch(followUpPrompt, /@A/, '补问时应去掉原来的路由对象')
  assert.equal(await followUpRound.locator('.answer-seat-placeholder[data-agent="kimi"]').count(), 0)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.discussion-round').nth(1).locator('.answer-card[data-agent="kimi"] .answer-status.done').waitFor({ timeout: 15000 })
  assert.match(await page.locator('.discussion-round').nth(1).locator('.answer-card[data-agent="kimi"] .answer-content').innerText(), /K 重试完成/, '刷新后应恢复补问回答')

  await page.locator('.seat-button').filter({ hasText: '通义千问' }).click()
  await page.evaluate(async () => {
    const topicId = localStorage.getItem('aibs-active-topic')
    const tab = (await chrome.tabs.query({ url: 'https://www.qianwen.com/chat/*' })).find((item) => item.url.includes('cf2cdfe6c758463ebeaf7e766128ed81'))
    const stored = await chrome.storage.local.get('aibs-workspaces')
    const workspaces = stored['aibs-workspaces'] || {}
    const state = await chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId })
    const session = state.session
    session.tabIds.qwen = tab.id
    workspaces[topicId] = session
    await chrome.storage.local.set({ 'aibs-workspaces': workspaces })
  })
  await page.getByLabel('向所选 AI 席位提问').fill('@C 验证发送消息按钮和正文结构。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  try {
    await page.locator('.discussion-round').nth(2).locator('.answer-card[data-agent="qwen"] .answer-status.done').waitFor({ timeout: 15000 })
  } catch (error) {
    console.log('千问页面状态：', JSON.stringify(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId: localStorage.getItem('aibs-active-topic') }))))
    console.log('千问 DOM 读取：', await qPage.evaluate(() => ({ path: location.pathname, prompts: window.__prompts, html: document.querySelector('#conversation').innerHTML })))
    throw error
  }
  assert.match(await page.locator('.answer-card[data-agent="qwen"] .answer-content').innerText(), /Q 已收回真实结构回答/)
  const qwenCard = page.locator('.discussion-round').nth(2).locator('.answer-card[data-agent="qwen"]')
  assert.equal(await qwenCard.locator('.answer-attachment').count(), 1)
  assert.match(await qwenCard.locator('.answer-attachment').innerText(), /无标题[\s\S]*DOCX[\s\S]*已排版/)
  assert.equal(await qwenCard.locator('.answer-content [data-qianwen-card]').count(), 0, '附件原始卡片不得混入正文')
  assert.equal(await qwenCard.locator('.answer-content img').count(), 0, '不得渲染整页文档预览图')
  assert.equal(await qPage.evaluate(() => window.__prompts.length), 1)

  await page.waitForFunction(() => {
    const zone = document.querySelector('.composer-zone')
    const layout = document.querySelector('.conversation-content-layout')
    return Number.parseFloat(getComputedStyle(layout).paddingBottom) >= zone.getBoundingClientRect().height + 32
  }, undefined, { timeout: 5000 })
  const composerMetrics = await page.evaluate(() => {
    const zone = document.querySelector('.composer-zone')
    const layout = document.querySelector('.conversation-content-layout')
    return {
      position: getComputedStyle(zone).position,
      borderTop: getComputedStyle(zone).borderTopWidth,
      height: zone.getBoundingClientRect().height,
      clearance: Number.parseFloat(getComputedStyle(layout).paddingBottom),
    }
  })
  assert.equal(composerMetrics.position, 'absolute', '输入区应悬浮于主工作区')
  assert.equal(composerMetrics.borderTop, '0px', '悬浮输入区不得保留盖板分割线')
  assert.ok(composerMetrics.clearance >= composerMetrics.height + 32, '正文底部空间应随输入区实际高度更新')

  const longAnswer = qwenCard.locator('.answer-content')
  await longAnswer.evaluate((element) => { element.style.minHeight = '1200px' })
  await page.evaluate(() => {
    const scroller = document.querySelector('.conversation-scroll')
    scroller.style.scrollBehavior = 'auto'
    scroller.scrollTop = scroller.scrollHeight
  })
  await page.waitForTimeout(250)
  const bottomClearance = await page.evaluate(() => {
    const lastRound = document.querySelector('.discussion-round:last-of-type')
    const zone = document.querySelector('.composer-zone')
    return zone.getBoundingClientRect().top - lastRound.getBoundingClientRect().bottom
  })
  assert.ok(bottomClearance >= 8, `滚到底部时正文不得被输入框遮住，实际间距 ${bottomClearance}px`)
  await page.screenshot({ path: path.join(output, 'composer-floating-light.png'), fullPage: true })
  await page.getByRole('button', { name: '切换为暗黑模式', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await page.screenshot({ path: path.join(output, 'composer-floating-dark.png'), fullPage: true })
  await page.getByRole('button', { name: '切换为明亮模式', exact: true }).click()
  await longAnswer.evaluate((element) => { element.style.minHeight = '' })
  assert.deepEqual(errors, [])

  console.log(JSON.stringify({
    result: 'PASS',
    thinkingPhaseVisible: true,
    streamingPhaseVisible: true,
    streamingTextRenderedBeforeCompletion: true,
    fastAnswerVisibleWhileOtherPending: true,
    singleAgentRemovedWithoutCancellingOthers: true,
    failedCardCanRetryIndividually: true,
    retryDoesNotCreateRoundOrAskOthers: true,
    followUpDoesNotCreateRoundOrAskOthers: true,
    answerOnlyHidesUnaskedSeatsAndExpandsAnswers: true,
    followUpPersistsAfterReload: true,
    retryButtonInsideErrorWithoutHeaderStatus: true,
    collapsedContentMatchesLightAndDarkSurfaces: true,
    completedAnswerPreserved: true,
    nextRoundCanContinue: true,
    removedAgentNotAskedAgain: true,
    qwenAttachmentRenderedAsCompactCard: true,
    qwenFullPagePreviewRemoved: true,
    floatingComposerAvoidsLongAnswers: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
