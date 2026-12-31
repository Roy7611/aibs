import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'navigation-chrome-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

const startHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Navigation start</title></head><body>
<textarea placeholder="Message DeepSeek"></textarea><div role="button" class="ds-button ds-button--primary ds-button--filled ds-button--circle ds-button--disabled"></div>
<script>
const input=document.querySelector('textarea'),send=document.querySelector('[role=button]');
input.addEventListener('input',()=>send.classList.toggle('ds-button--disabled',!input.value));
send.addEventListener('click',()=>{sessionStorage.setItem('aibs-test-send-count','1');location.href='/a/chat/s/navigation-answer'});
</script></body></html>`
const answerHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Navigation answer</title></head><body>
<div class="ds-markdown"><h3>跳转后收回</h3><p>D 的回答没有因消息通道断开而丢失。</p></div>
<textarea placeholder="Message DeepSeek"></textarea><div role="button" class="ds-button ds-button--primary ds-button--filled ds-button--circle ds-button--disabled"></div>
<script>window.__sendCount=Number(sessionStorage.getItem('aibs-test-send-count')||0)</script></body></html>`

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1100, height: 800 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})
const errors = []
try {
  await context.route('https://chat.deepseek.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: new URL(route.request().url()).pathname.includes('navigation-answer') ? answerHtml : startHtml,
  }))
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  const agentPage = await context.newPage()
  await agentPage.goto('https://chat.deepseek.com/')
  const result = await page.evaluate(async () => chrome.runtime.sendMessage({
    type: 'AIBS_ASK', topicId: 'default', prompt: '验证跳转后收回答案', agentIds: ['deepseek'], attachments: [],
  }))
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.started, true)
  const state = await page.evaluate(async () => {
    const started = Date.now()
    while (Date.now() - started < 15000) {
      const current = await chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId: 'default' })
      if (current.session.rounds[0]?.answers.deepseek.status === 'done') return current
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    throw new Error('跳转后的回答未在限定时间内收回。')
  })
  assert.match(state.session.rounds[0].answers.deepseek.text, /D 的回答没有因消息通道断开而丢失/)
  assert.ok(agentPage.url().includes('navigation-answer'))
  assert.equal(await agentPage.evaluate(() => window.__sendCount), 1, '恢复过程不得重发问题')
  assert.equal(state.session.activeRound, null)
  assert.equal(state.session.rounds.length, 1)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ result: 'PASS', navigationChannelRecovered: true, answerReadFromDestinationPage: true, sendCount: 1, consoleErrors: errors.length }, null, 2))
} finally {
  await context.close()
}
