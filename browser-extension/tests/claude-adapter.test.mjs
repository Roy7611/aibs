import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const profile = path.join(root, 'test-results', 'claude-adapter-profile')
await fs.rm(profile, { recursive: true, force: true })

const claudeHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock Claude</title></head><body>
<main id="conversation">
  <div class="font-claude-response" data-is-streaming="false"><div class="standard-markdown"><p>旧回答</p></div></div>
</main>
<fieldset>
  <div data-testid="chat-input" class="ProseMirror" role="textbox" aria-multiline="true" contenteditable="true"><p><br></p></div>
  <button type="button" aria-label="Send message" disabled>发送</button>
  <button type="button" aria-label="Stop response" hidden>停止</button>
</fieldset>
<script>
window.__prompts=[];
window.__inputEvents=0;
const input=document.querySelector('[data-testid=chat-input]');
const send=document.querySelector('[aria-label="Send message"]');
const stop=document.querySelector('[aria-label="Stop response"]');
const conversation=document.querySelector('#conversation');
input.addEventListener('input',()=>{window.__inputEvents++;send.disabled=!input.innerText.trim()});
send.addEventListener('click',()=>{
  if(send.disabled)return;
  const prompt=input.innerText.trim();
  window.__prompts.push(prompt);
  input.innerHTML='<p><br></p>';
  input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'deleteContent'}));
  stop.hidden=false;
  const response=document.createElement('div');
  response.className='font-claude-response';
  response.dataset.isStreaming='true';
  const answer=document.createElement('div');
  answer.className='standard-markdown';
  response.append(answer);
  const actions=document.createElement('div');
  actions.setAttribute('role','group');
  actions.setAttribute('aria-label','Message actions');
  actions.innerHTML='<button>Copy</button><button>Retry</button>';
  response.append(actions);
  conversation.append(response);
  setTimeout(()=>{answer.innerHTML='<p>Claude 正在思考</p>'},300);
  setTimeout(()=>{
    answer.innerHTML='<h3>Claude 结论</h3><p><strong>CL 已收到：</strong></p><p data-prompt></p><ul><li>免费账户网页会话</li><li>流式回答回收</li></ul><pre><code>input -&gt; send -&gt; stream -&gt; done</code></pre>';
    answer.querySelector('[data-prompt]').textContent=prompt;
    response.dataset.isStreaming='false';
    stop.hidden=true;
    send.disabled=false;
  },1600);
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
  await context.route('https://claude.ai/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: claudeHtml }))
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(`workspace: ${error.message}`))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`workspace console: ${message.text()}`) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByLabel('向所选 AI 席位提问').waitFor()

  const claudePage = await context.newPage()
  claudePage.on('pageerror', (error) => errors.push(`claude: ${error.message}`))
  claudePage.on('console', (message) => { if (message.type() === 'error') errors.push(`claude console: ${message.text()}`) })
  await claudePage.route('https://claude.ai/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: claudeHtml }))
  await claudePage.goto('https://claude.ai/new')
  await claudePage.locator('[data-testid="chat-input"][contenteditable="true"]').waitFor()

  await page.bringToFront()
  await page.evaluate(async () => {
    const topicId = localStorage.getItem('aibs-active-topic')
    const claudeTab = (await chrome.tabs.query({ url: 'https://claude.ai/*' }))[0]
    const stored = await chrome.storage.local.get('aibs-workspaces')
    const workspaces = stored['aibs-workspaces'] || {}
    const state = await chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId })
    state.session.tabIds.claude = claudeTab.id
    workspaces[topicId] = state.session
    await chrome.storage.local.set({ 'aibs-workspaces': workspaces })
  })
  const diagnosis = await page.evaluate(async () => {
    const tab = (await chrome.tabs.query({ url: 'https://claude.ai/*' }))[0]
    return chrome.tabs.sendMessage(tab.id, { type: 'AIBS_DIAGNOSE' })
  })
  assert.equal(diagnosis.site, 'claude')
  assert.equal(diagnosis.inputFound, true)
  assert.equal(diagnosis.sendFound, true)
  assert.equal(diagnosis.responseCount, 1)
  assert.equal(diagnosis.loginRequired, false)
  await page.locator('.seat-button[data-agent="claude"]').click()
  assert.equal(await page.locator('.seat-button[data-agent="claude"]').getAttribute('aria-pressed'), 'true')

  const question = '@C 请验证 Claude 免费账户网页席位。\n第二行必须保留，不要使用 API。'
  await page.getByLabel('向所选 AI 席位提问').fill(question)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const claudeCard = page.locator('.discussion-round').first().locator('.answer-card[data-agent="claude"]')
  await claudeCard.getByText('Claude 正在思考', { exact: true }).waitFor({ timeout: 10000 })
  await claudeCard.locator('.answer-status.done').waitFor({ timeout: 15000 })

  const sentPrompts = await claudePage.evaluate(() => window.__prompts)
  assert.equal(sentPrompts.length, 1, 'Claude 应只收到一次问题')
  const normalizedPrompt = sentPrompts[0].replace(/\n{2,}/g, '\n')
  assert.match(normalizedPrompt, /【I（用户）的本轮问题】\n@C 请验证 Claude 免费账户网页席位。\n第二行必须保留，不要使用 API。/)
  assert.ok(await claudePage.evaluate(() => window.__inputEvents >= 1), 'ProseMirror 输入必须触发原生 input 状态')
  assert.match(await claudeCard.locator('.answer-content').innerText(), /CL 已收到/)
  assert.equal(await claudeCard.locator('.answer-content h3').innerText(), 'Claude 结论')
  assert.equal(await claudeCard.locator('.answer-content li').count(), 2)
  assert.match(await claudeCard.locator('.answer-content pre code').innerText(), /input -> send -> stream -> done/)
  assert.equal(await claudeCard.locator('.answer-content [aria-label="Message actions"]').count(), 0, 'Claude 操作按钮不得混入回答正文')
  assert.equal(await page.locator('.discussion-round').count(), 1)

  const latest = await page.evaluate(async () => {
    const tab = (await chrome.tabs.query({ url: 'https://claude.ai/*' }))[0]
    return chrome.tabs.sendMessage(tab.id, { type: 'AIBS_READ_LATEST' })
  })
  assert.equal(latest.site, 'claude')
  assert.equal(latest.generating, false, 'data-is-streaming=false 应识别为完成')
  assert.match(latest.text, /免费账户网页会话/)
  assert.match(latest.html, /<h3>Claude 结论<\/h3>/)
  assert.deepEqual(errors, [], `浏览器错误：${errors.join('\n')}`)

  console.log(JSON.stringify({
    result: 'PASS',
    proseMirrorInput: true,
    nativeSendEnabled: true,
    multilinePromptPreserved: true,
    streamingObserved: true,
    dataIsStreamingCompletion: true,
    richHtmlPreserved: true,
    freeWebAccountPath: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
