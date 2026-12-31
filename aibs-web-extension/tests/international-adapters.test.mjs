import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const profile = path.join(root, 'test-results', 'international-adapters-profile')
await fs.rm(profile, { recursive: true, force: true })

const chatgptHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock ChatGPT</title></head><body>
<ol data-conversation-transcript role="list"><li data-message-role="assistant" data-assistant-content-started data-message-complete><p>旧回答</p></li></ol>
<textarea id="mobile-composer-prompt" aria-label="与 ChatGPT 聊天" data-octane-signal-control="composer"></textarea><button data-composer-submit aria-label="发送消息" aria-disabled="true" disabled>发送</button>
<script>
window.__prompts=[];
const input=document.querySelector('#mobile-composer-prompt'),send=document.querySelector('[data-composer-submit]'),transcript=document.querySelector('[data-conversation-transcript]');
input.addEventListener('beforeinput',()=>{setTimeout(()=>{send.disabled=false;send.removeAttribute('aria-disabled')},11000)});
input.addEventListener('input',()=>{if(!input.value.trim())send.disabled=true});
send.addEventListener('click',()=>{
  if(send.disabled)return;
  const prompt=input.value;window.__prompts.push(prompt);input.value='';send.disabled=true;
  const answer=document.createElement('li');answer.dataset.messageRole='assistant';answer.dataset.assistantContentStarted='';transcript.append(answer);
  setTimeout(()=>{answer.innerHTML='<h4 data-message-attribution>ChatGPT</h4><p>GPT 正在回答</p>'},250);
  setTimeout(()=>{answer.innerHTML='<h3>商业化判断</h3><p><strong>GPT 已收到：</strong>'+prompt+'</p><p><span data-d-component="text" data-d-inline>GPT 重点结论</span></p><span data-d-component="badge" data-color="success">倾向 D</span><ul><li>经验沉淀</li><li>决策验证</li></ul><pre><code>collect -> validate -> reuse</code></pre><div data-assistant-message-actions><button>复制</button></div>';answer.dataset.messageComplete='';send.disabled=false},1400);
});
</script></body></html>`

const geminiHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock Gemini</title></head><body>
<main id="conversation"><model-response><message-content><p>旧回答</p></message-content></model-response></main>
<div data-test-id="prompt-input" data-lexical-editor="true" role="textbox" contenteditable="true"></div>
<button data-test-id="send-button" aria-label="发送" disabled>发送</button><button data-test-id="stop-button" aria-label="停止" hidden>停止</button>
<script>
window.__prompts=[];
const input=document.querySelector('[data-test-id=prompt-input]'),send=document.querySelector('[data-test-id=send-button]'),stop=document.querySelector('[data-test-id=stop-button]'),conversation=document.querySelector('#conversation');
input.addEventListener('input',()=>{send.disabled=!input.innerText.trim()});
send.addEventListener('click',()=>{
  if(send.disabled)return;
  const prompt=input.innerText.trim();window.__prompts.push(prompt);input.innerText='';send.disabled=true;stop.hidden=false;
  const response=document.createElement('model-response'),answer=document.createElement('message-content');response.append(answer);conversation.append(response);
  setTimeout(()=>{answer.innerHTML='<p>Gemini 正在回答</p>'},300);
  setTimeout(()=>{answer.innerHTML='<h3>Gemini 结论</h3><p><strong>GE 已收到：</strong>'+prompt+'</p><ol><li>共享纪要</li><li>独立判断</li></ol><pre><code>brief -> debate -> verdict</code></pre>';stop.hidden=true;send.disabled=false},1500);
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
  await context.route('https://chatgpt.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: chatgptHtml }))
  await context.route('https://gemini.google.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: geminiHtml }))
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(`workspace: ${error.message}`))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`workspace console: ${message.text()}`) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByLabel('向所选 AI 席位提问').waitFor()
  const gptPage = await context.newPage()
  await gptPage.route('https://chatgpt.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: chatgptHtml }))
  await gptPage.goto('https://chatgpt.com/')
  const geminiPage = await context.newPage()
  await geminiPage.route('https://gemini.google.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: geminiHtml }))
  await geminiPage.goto('https://gemini.google.com/app')
  await page.bringToFront()
  await page.evaluate(async () => {
    const topicId = localStorage.getItem('aibs-active-topic')
    const gptTab = (await chrome.tabs.query({ url: 'https://chatgpt.com/*' }))[0]
    const geminiTab = (await chrome.tabs.query({ url: 'https://gemini.google.com/*' }))[0]
    const stored = await chrome.storage.local.get('aibs-workspaces')
    const workspaces = stored['aibs-workspaces'] || {}
    const state = await chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId })
    state.session.tabIds.chatgpt = gptTab.id
    state.session.tabIds.gemini = geminiTab.id
    workspaces[topicId] = state.session
    await chrome.storage.local.set({ 'aibs-workspaces': workspaces })
  })
  await page.locator('.seat-button').filter({ hasText: 'ChatGPT' }).click()
  await page.locator('.seat-button').filter({ hasText: 'Gemini' }).click()
  assert.equal(await page.locator('.seat-button[data-agent="gemini"]').getAttribute('aria-pressed'), 'true')

  const gptPrompt = '@C 国际席位测试：保留标题、列表和代码。'
  await page.getByLabel('向所选 AI 席位提问').fill(gptPrompt)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  try {
    await page.locator('.discussion-round').nth(0).locator('.answer-card[data-agent="chatgpt"] .answer-status.done').waitFor({ timeout: 25000 })
  } catch (error) {
    console.log('ChatGPT 测试工作台：', await page.locator('body').innerText())
    console.log('ChatGPT 测试状态：', JSON.stringify(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId: localStorage.getItem('aibs-active-topic') }))))
    const debugPage = context.pages().find((candidate) => new URL(candidate.url()).hostname === 'chatgpt.com')
    if (debugPage) console.log('ChatGPT 测试 DOM：', await debugPage.evaluate(() => ({ prompts: window.__prompts, input: document.querySelector('#mobile-composer-prompt')?.value, disabled: document.querySelector('[data-composer-submit]')?.disabled, transcript: document.querySelector('[data-conversation-transcript]')?.innerHTML, diagnose: window.AIBS_ADAPTER?.diagnose() })))
    throw error
  }
  assert.ok(gptPage, '未打开 ChatGPT 专用标签页')
  const gptSentPrompts = await gptPage.evaluate(() => window.__prompts)
  assert.equal(gptSentPrompts.length, 1, 'ChatGPT 应只收到一次问题')
  assert.match(gptSentPrompts[0], /【I（用户）的本轮问题】\n@C 国际席位测试：保留标题、列表和代码。/)
  const gptCard = page.locator('.discussion-round').nth(0).locator('.answer-card[data-agent="chatgpt"]')
  assert.match(await gptCard.locator('.answer-content').innerText(), /GPT 已收到/)
  assert.equal(await gptCard.locator('.answer-content h3').innerText(), '商业化判断')
  assert.equal(await gptCard.locator('.answer-content li').count(), 2)
  assert.equal(await gptCard.locator('.answer-content ul').evaluate((element) => getComputedStyle(element).listStyleType), 'disc')
  const semanticEmphasis = gptCard.locator('.answer-content strong').filter({ hasText: 'GPT 重点结论' })
  assert.equal(await semanticEmphasis.count(), 1, 'ChatGPT 私有强调组件应转换成标准粗体')
  assert.ok(Number(await semanticEmphasis.evaluate((element) => getComputedStyle(element).fontWeight)) >= 600)
  assert.equal(await gptCard.locator('.answer-content [data-d-component="badge"]').innerText(), '倾向 D')
  assert.match(await gptCard.locator('.answer-content pre code').innerText(), /collect -> validate -> reuse/)
  assert.equal(await gptCard.locator('.answer-content [data-assistant-message-actions]').count(), 0, '网页操作按钮不得混入回答正文')

  const geminiPrompt = '@D 请独立给出 Gemini 席位的判断。'
  await page.getByLabel('向所选 AI 席位提问').fill(geminiPrompt)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  try {
    await page.locator('.discussion-round').nth(1).locator('.answer-card[data-agent="gemini"] .answer-status.done').waitFor({ timeout: 15000 })
  } catch (error) {
    console.log('Gemini 测试工作台：', await page.locator('body').innerText())
    console.log('Gemini 测试状态：', JSON.stringify(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId: localStorage.getItem('aibs-active-topic') }))))
    console.log('Gemini 测试 DOM：', await geminiPage.evaluate(() => ({ prompts: window.__prompts, input: document.querySelector('[data-test-id=prompt-input]')?.innerText, disabled: document.querySelector('[data-test-id=send-button]')?.disabled, html: document.querySelector('#conversation')?.innerHTML, diagnose: window.AIBS_ADAPTER?.diagnose() })))
    throw error
  }
  assert.ok(geminiPage, '未打开 Gemini 专用标签页')
  const geminiSentPrompts = await geminiPage.evaluate(() => window.__prompts)
  assert.equal(geminiSentPrompts.length, 1, 'Gemini 应只收到一次问题')
  assert.match(geminiSentPrompts[0], /【I（用户）的本轮问题】\n@D 请独立给出 Gemini 席位的判断。/)
  const geminiCard = page.locator('.discussion-round').nth(1).locator('.answer-card[data-agent="gemini"]')
  assert.match(await geminiCard.locator('.answer-content').innerText(), /GE 已收到/)
  assert.equal(await geminiCard.locator('.answer-content h3').innerText(), 'Gemini 结论')
  assert.equal(await geminiCard.locator('.answer-content li').count(), 2)
  assert.match(await geminiCard.locator('.answer-content pre code').innerText(), /brief -> debate -> verdict/)
  assert.deepEqual(errors, [], `浏览器错误：${errors.join('\n')}`)

  console.log(JSON.stringify({
    result: 'PASS',
    chatgptNewComposerAndResponse: true,
    geminiNewComposerAndLegacyResponse: true,
    mentionsRoutedIndependently: true,
    promptsSentExactlyOnce: true,
    richHtmlPreserved: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
