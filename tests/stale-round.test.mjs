import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'stale-round-chrome-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

const topicId = 'stale-round-topic'
const nextPrompt = '残留锁修复后的新一轮测试'
const deepseekHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Stale round D</title></head><body>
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
  setTimeout(()=>{answer.innerHTML='<p>新一轮已完成：'+prompt+'</p>';send.classList.remove('ds-button--disabled')},250);
});
</script></body></html>`

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})
const errors = []
try {
  await context.route('https://chat.deepseek.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: deepseekHtml }))
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  const dPage = await context.newPage()
  await dPage.goto('https://chat.deepseek.com/')
  await page.bringToFront()

  await page.evaluate(async (id) => {
    const tab = (await chrome.tabs.query({ url: 'https://chat.deepseek.com/*' }))[0]
    const session = {
      id: 'session-stale-round',
      tabIds: { deepseek: tab.id },
      rounds: [],
      activeRound: {
        id: 'round-orphan', prompt: '重载前的旧问题', createdAt: new Date(Date.now() - 60000).toISOString(), attachments: [],
        answers: {
          deepseek: { status: 'done', text: '旧轮次已完成答案', html: '<p>旧轮次已完成答案</p>', error: '', url: '' },
          kimi: { status: 'idle', text: '', html: '', error: '', url: '' },
        },
      },
    }
    const stored = await chrome.storage.local.get('aibs-workspaces')
    await chrome.storage.local.set({ 'aibs-workspaces': { ...(stored['aibs-workspaces'] || {}), [id]: session } })
  }, topicId)

  // Deliberately do not call AIBS_GET_STATE first: AIBS_ASK must recover the stale lock itself.
  const started = await page.evaluate(async ({ id, prompt }) => chrome.runtime.sendMessage({
    type: 'AIBS_ASK', topicId: id, prompt, agentIds: ['deepseek'], mentionSource: '@A 只问席位 A',
  }), { id: topicId, prompt: nextPrompt })
  assert.equal(started.ok, true)
  assert.equal(started.started, true)

  let session
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    session = await page.evaluate(async (id) => {
      const stored = await chrome.storage.local.get('aibs-workspaces')
      return stored['aibs-workspaces']?.[id]
    }, topicId)
    if (session?.activeRound === null && session.rounds.length === 2 && session.rounds[1].answers.deepseek.status === 'done') break
    await new Promise((resolve) => setTimeout(resolve, 200))
  }

  assert.equal(session?.rounds?.length, 2, JSON.stringify(session))
  const [oldRound, newRound] = session.rounds
  assert.equal(oldRound.id, 'round-orphan')
  assert.equal(oldRound.answers.deepseek.status, 'done')
  assert.equal(oldRound.answers.deepseek.text, '旧轮次已完成答案')
  assert.equal(oldRound.answers.kimi.status, 'error')
  assert.match(oldRound.answers.kimi.error, /未开始|结束等待/)
  assert.equal(newRound.prompt, nextPrompt)
  assert.match(newRound.answers.deepseek.text, /新一轮已完成/)
  assert.equal(session.activeRound, null)
  assert.deepEqual(await dPage.evaluate(() => window.__prompts), [nextPrompt], '旧轮次不得重发，新轮次只发送一次')
  assert.deepEqual(errors, [])

  console.log(JSON.stringify({
    result: 'PASS',
    askRecoversStaleRoundWithoutPriorGetState: true,
    idleSeatClosed: true,
    completedAnswerPreserved: true,
    nextRoundCompleted: true,
    oldQuestionNotResent: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
