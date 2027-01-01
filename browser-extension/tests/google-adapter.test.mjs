import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'google-adapter-chrome-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

const googleHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock Google AI</title></head><body>
<div role="menu" id="attachment-menu"><button>附件</button></div>
<main id="conversation"></main>
<textarea class="ITIRGe" aria-label="向 Google AI 提问"></textarea>
<button data-xid="input-plate-send-button" aria-label="发送" disabled>发送</button>
<button data-xid="ljhwxf" aria-label="Stop" hidden>停止</button>
<script>
const input = document.querySelector('textarea');
const send = document.querySelector('[data-xid=input-plate-send-button]');
const stop = document.querySelector('[data-xid=ljhwxf]');
const menu = document.querySelector('#attachment-menu');
window.__prompts = [];
window.__clicks = 0;
input.addEventListener('input', () => { send.disabled = !input.value });
send.addEventListener('click', () => {
  if (send.disabled) return;
  window.__clicks += 1;
  menu.hidden = true;
  if (window.__clicks === 1 || window.__failSend) return;
  const prompt = input.value;
  window.__prompts.push(prompt);
  input.value = '';
  send.disabled = true;
  stop.hidden = false;
  const turn = document.createElement('div');
  turn.dataset.scopeId = 'turn';
  const answer = document.createElement('article');
  answer.dataset.containerId = 'main-col';
  answer.setAttribute('jsname', 'KFl8ub');
  turn.append(answer);
  document.querySelector('#conversation').append(turn);
  setTimeout(() => { answer.innerHTML = '<h3>研究路径</h3><p>新版语义结构中的完整回答。</p>' }, 300);
  setTimeout(() => { stop.hidden = true }, 900);
});
</script></body></html>`

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  viewport: { width: 1100, height: 800 },
})
const errors = []
const failedRequests = []
try {
  await context.route('https://www.google.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: googleHtml,
  }))

  async function openGoogle() {
    const page = await context.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
    page.on('requestfailed', (request) => failedRequests.push(request.url()))
    page.on('response', (response) => { if (response.status() === 404) failedRequests.push(response.url()) })
    await page.goto('https://www.google.com/search?udm=50')
    await page.addScriptTag({ path: path.join(extensionRoot, 'config/selectors.js') })
    await page.addScriptTag({ path: path.join(extensionRoot, 'lib/adapter.js') })
    return page
  }

  const recovered = await openGoogle()
  const progress = await recovered.evaluate(async () => {
    const events = []
    const result = await globalThis.AIBS_ADAPTER.runAgent('验证菜单遮挡后的发送确认。', (event) => {
      events.push({ ...event, submitted: window.__prompts.length === 1 })
    })
    return { result, events, clicks: window.__clicks, prompts: window.__prompts }
  })
  assert.equal(progress.clicks, 2, '第一次点击被菜单消费后应重试一次')
  assert.equal(progress.prompts.length, 1, '重试不得重复提交问题')
  assert.ok(progress.events.length > 0)
  assert.ok(progress.events.every((event) => event.submitted), '确认真实提交前不得显示思考或流式回答')
  assert.match(progress.result.text, /新版语义结构中的完整回答/)
  const latest = await recovered.evaluate(() => globalThis.AIBS_ADAPTER.readLatest())
  assert.equal(latest.responseCount, 1)
  assert.equal(latest.generating, false)
  assert.match(latest.text, /研究路径/)
  await recovered.screenshot({ path: path.join(output, 'google-adapter-recovered.png'), fullPage: true })

  const failed = await openGoogle()
  await failed.evaluate(() => { window.__failSend = true })
  const failure = await failed.evaluate(async () => {
    const events = []
    try {
      await globalThis.AIBS_ADAPTER.runAgent('这次发送必须失败。', (event) => events.push(event))
      return { unexpectedSuccess: true }
    } catch (error) {
      return { code: error.code, message: error.message, events, clicks: window.__clicks, prompts: window.__prompts.length }
    }
  })
  assert.equal(failure.code, 'send_failed')
  assert.equal(failure.events.length, 0, '发送失败不得进入思考中')
  assert.equal(failure.clicks, 2)
  assert.equal(failure.prompts, 0)
  assert.deepEqual(errors, [], '浏览器控制台不应有错误')
  assert.deepEqual(failedRequests, [], '测试资源不应加载失败或出现 404')
  console.log(JSON.stringify({
    result: 'PASS',
    menuRetry: true,
    duplicateSubmissions: 0,
    falseThinking: false,
    semanticResponseRead: true,
    sendFailureReported: true,
    consoleErrors: 0,
    failedRequests: 0,
  }, null, 2))
} finally {
  await context.close()
}
