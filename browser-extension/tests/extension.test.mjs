import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const manifest = JSON.parse(await fs.readFile(path.join(extensionRoot, 'manifest.json'), 'utf8'))
assert.equal(manifest.name, '__MSG_extensionName__')
assert.equal(manifest.default_locale, 'zh_CN')
assert.equal(manifest.manifest_version, 3)
const zhMessages = JSON.parse(await fs.readFile(path.join(extensionRoot, '_locales/zh_CN/messages.json'), 'utf8'))
const enMessages = JSON.parse(await fs.readFile(path.join(extensionRoot, '_locales/en/messages.json'), 'utf8'))
assert.equal(zhMessages.extensionName.message, 'AI头脑风暴')
assert.equal(enMessages.extensionName.message, 'AI Brain Storm')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'chrome-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

const deepseekHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock DeepSeek</title></head><body>
<main id="conversation"></main><textarea placeholder="Message DeepSeek"></textarea>
<div class="ds-button ds-button--primary ds-button--filled ds-button--circle ds-button--disabled" role="button"></div>
<script>
const input = document.querySelector('textarea');
const send = document.querySelector('[role=button]');
input.addEventListener('input', () => send.classList.toggle('ds-button--disabled', !input.value));
send.addEventListener('click', () => {
  if (send.classList.contains('ds-button--disabled')) return;
  const prompt = input.value;
  input.value = '';
  const answer = document.createElement('div');
  answer.className = 'ds-markdown';
  document.querySelector('#conversation').append(answer);
  send.classList.add('ds-button--disabled');
  setTimeout(() => {
    send.classList.remove('ds-button--disabled');
    answer.innerHTML = '<h3>完整路线</h3><p><strong>D 独立回答：</strong>' + prompt + '</p>';
  }, 400);
  setTimeout(() => {
    answer.insertAdjacentHTML('beforeend', '<p>研究模块、阶段计划与验证指标。</p><ul><li>研究模块</li><li>验证指标</li></ul><pre><code>dispatch(vehicle, task)</code></pre><span class="hidden-citation" style="opacity:0">HIDDEN</span><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" onerror="window.__aibsUnsafe = true">');
    send.classList.add('ds-button--disabled');
  }, 1500);
});
</script></body></html>`

const kimiHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock Kimi</title></head><body>
<main id="conversation"></main><div class="chat-input-editor" role="textbox" contenteditable="true"></div>
<div class="send-button-container disabled"></div>
<script>
const input = document.querySelector('.chat-input-editor');
const send = document.querySelector('.send-button-container');
input.addEventListener('input', () => send.classList.toggle('disabled', !input.innerText.trim()));
send.addEventListener('click', () => {
  if (send.classList.contains('disabled') || send.classList.contains('stop')) return;
  const prompt = input.innerText;
  input.innerText = '';
  const item = document.createElement('div');
  item.className = 'chat-content-item chat-content-item-assistant';
  const answer = document.createElement('div');
  answer.className = 'markdown-container';
  item.append(answer);
  document.querySelector('#conversation').append(item);
  send.classList.add('disabled', 'stop');
  setTimeout(() => { answer.innerHTML = '<h3>独立思考</h3><p><strong>K 独立回答：</strong>' + prompt + '</p><blockquote>保持各自独立判断</blockquote>'; }, 500);
  setTimeout(() => {
    answer.insertAdjacentHTML('beforeend', '<ol><li>替代路径</li><li>关键假设与验证方法</li></ol><div class="segment-code"><header class="segment-code-header"><div class="segment-code-header-content"><span class="segment-code-lang">Text</span></div></header><div class="segment-code-content"><pre><code>调度控制层&#10;  ├─ 任务分配&#10;  └─ 路径规划</code></pre></div></div>');
    send.classList.remove('stop');
  }, 1700);
});
</script></body></html>`

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 560, height: 940 },
  args: [
    `--disable-extensions-except=${extensionRoot}`,
    `--load-extension=${extensionRoot}`,
  ],
})
const errors = []
try {
  await context.route('https://chat.deepseek.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: deepseekHtml }))
  await context.route('https://www.kimi.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: kimiHtml }))

  let worker = context.serviceWorkers()[0]
  if (!worker) {
    try {
      worker = await context.waitForEvent('serviceworker', { timeout: 8000 })
    } catch {
      const debugPage = await context.newPage()
      await debugPage.goto('chrome://extensions')
      await debugPage.screenshot({ path: path.join(output, 'extension-load-error.png'), fullPage: true })
      console.log('扩展页文本：', await debugPage.evaluate(() => document.body.innerText))
      console.log('当前页面：', context.pages().map((page) => page.url()))
      throw new Error('扩展 Service Worker 未启动。')
    }
  }
  const extensionId = new URL(worker.url()).host
  const panel = await context.newPage()
  panel.on('pageerror', (error) => errors.push(`panel: ${error.message}`))
  panel.on('console', (message) => {
    if (message.type() === 'error') errors.push(`panel console: ${message.text()}`)
  })
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`)
  await panel.getByRole('heading', { name: '一次提问，两份独立思考' }).waitFor()
  assert.ok(await panel.locator('.brand-mark').evaluate((image) => image.complete && image.naturalWidth > 0), '侧栏新版 Logo 应正常加载')

  assert.equal(await panel.getByRole('button', { name: '连线检测', exact: true }).count(), 0, '侧栏不再提供前置连线检测')

  for (const [host, html] of [['chat.deepseek.com', deepseekHtml], ['www.kimi.com', kimiHtml]]) {
    const mockPage = await context.newPage()
    await mockPage.route(`https://${host}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }))
    await mockPage.goto(`https://${host}/`)
  }

  const firstPrompt = '研发四向车调度系统，请给出完整路线。'
  await panel.getByLabel('向 D、K 提问').fill(firstPrompt)
  await panel.getByRole('button', { name: '同时问 D、K' }).click()
  try {
    await panel.locator('.answer-card[data-agent="deepseek"] .status.done').waitFor({ timeout: 30000 })
    await panel.locator('.answer-card[data-agent="kimi"] .status.done').waitFor({ timeout: 30000 })
  } catch (error) {
    console.log('侧栏内容：', await panel.locator('body').innerText())
    console.log('当前状态：', JSON.stringify(await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE' }))))
    console.log('页面列表：', context.pages().map((page) => page.url()))
    throw error
  }
  assert.match(await panel.locator('.answer-card[data-agent="deepseek"] .answer-text').innerText(), /D 独立回答：研发四向车调度系统/)
  assert.match(await panel.locator('.answer-card[data-agent="kimi"] .answer-text').innerText(), /K 独立回答：研发四向车调度系统/)
  assert.equal(await panel.locator('.answer-card[data-agent="deepseek"] .answer-text h3').innerText(), '完整路线')
  assert.equal(await panel.locator('.answer-card[data-agent="deepseek"] .answer-text li').count(), 2)
  assert.match(await panel.locator('.answer-card[data-agent="deepseek"] .answer-text pre code').innerText(), /dispatch\(vehicle, task\)/)
  assert.equal(await panel.locator('.answer-card[data-agent="deepseek"] .answer-text .hidden-citation').count(), 0, '网页隐藏标记不应进入回答')
  assert.equal(await panel.locator('.answer-card[data-agent="deepseek"] .answer-text img').count(), 1, '原生图片可以保留')
  assert.equal(await panel.locator('.answer-card[data-agent="deepseek"] .answer-text img').getAttribute('onerror'), null, '不安全属性应被清理')
  assert.equal(await panel.locator('.answer-card[data-agent="kimi"] .answer-text blockquote').count(), 1)
  assert.equal(await panel.locator('.answer-card[data-agent="kimi"] .answer-text li').count(), 2)
  const codeCopy = panel.locator('.answer-card[data-agent="kimi"] .segment-code .code-copy')
  assert.equal(await codeCopy.count(), 1, 'Kimi 代码块应保留复制按钮')
  assert.equal(await panel.locator('.answer-card[data-agent="kimi"] .segment-code-lang').innerText(), 'Text')
  await codeCopy.click()
  await panel.getByRole('button', { name: '已复制', exact: true }).waitFor()

  const firstState = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE' }))
  assert.equal(firstState.session.rounds.length, 1)
  assert.equal(firstState.session.activeRound, null)
  assert.ok(firstState.session.tabIds.deepseek)
  assert.ok(firstState.session.tabIds.kimi)

  const secondPrompt = '继续说明第一阶段如何验证。'
  await panel.getByLabel('向 D、K 提问').fill(secondPrompt)
  await panel.getByRole('button', { name: '同时问 D、K' }).click()
  await panel.locator('.round').nth(1).locator('.status.done').first().waitFor({ timeout: 30000 })
  await panel.locator('.round').nth(1).locator('.status.done').nth(1).waitFor({ timeout: 30000 })
  const secondState = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE' }))
  assert.equal(secondState.session.rounds.length, 2)
  assert.deepEqual(secondState.session.tabIds, firstState.session.tabIds, '追问不应创建新的专用标签页')
  assert.match(secondState.session.rounds[1].answers.deepseek.text, /第一阶段如何验证/)
  assert.match(secondState.session.rounds[1].answers.kimi.text, /第一阶段如何验证/)
  await panel.screenshot({ path: path.join(output, 'sidepanel.png'), fullPage: true })

  // Simulate stale tab IDs after a browser restart; an actual question must
  // recover the existing user tabs without any separate diagnosis step.
  await panel.evaluate(() => {
    return chrome.storage.local.get('aibs-session').then((data) => {
      data['aibs-session'].tabIds = { deepseek: 999999991, kimi: 999999992 }
      return chrome.storage.local.set(data)
    })
  })
  await panel.getByLabel('向 D、K 提问').fill('旧标签页失效后继续验证。')
  await panel.getByRole('button', { name: '同时问 D、K' }).click()
  await panel.locator('.round').nth(2).locator('.status.done').first().waitFor({ timeout: 30000 })
  await panel.locator('.round').nth(2).locator('.status.done').nth(1).waitFor({ timeout: 30000 })
  const reusedState = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE' }))
  assert.deepEqual(reusedState.session.tabIds, firstState.session.tabIds, '旧 ID 失效后，实际提问应复用已经打开的 D/K 标签页')

  await panel.getByRole('button', { name: '新讨论', exact: true }).click()
  await panel.locator('#empty').waitFor()
  const resetState = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE' }))
  assert.equal(resetState.session.rounds.length, 0)
  assert.equal(resetState.session.activeRound, null)
  assert.deepEqual(errors, [], `浏览器错误：${errors.join('\n')}`)

  console.log(JSON.stringify({
    result: 'PASS',
    extensionLoaded: true,
    twoAgentsAnswered: true,
    richHtmlPreserved: true,
    kimiCodeBlockRestored: true,
    twoRoundsPersisted: true,
    tabsReusedForFollowUp: true,
    existingTabsReusedAfterRestart: true,
    sidepanelHasNoDuplicateDiagnoseButton: true,
    newSessionReset: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
