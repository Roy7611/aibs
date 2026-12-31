import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const profile = path.join(root, 'test-results', 'doubao-adapter-profile')
await fs.rm(profile, { recursive: true, force: true })
const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: [`--disable-extensions-except=${path.join(root, 'dist-extension')}`, `--load-extension=${path.join(root, 'dist-extension')}`],
})
const errors = []
try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const workspace = await context.newPage()
  workspace.on('pageerror', (error) => errors.push(error.message))
  await workspace.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await workspace.getByLabel('向所选 AI 席位提问').waitFor()

  const doubao = await context.newPage()
  doubao.on('pageerror', (error) => errors.push(error.message))
  await doubao.route('https://www.doubao.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><meta charset="utf-8"><title>匿名豆包</title><button>登录</button><main id="c"></main>
<div class="tiptap ProseMirror" contenteditable="true"></div>
<script>
const editor=document.querySelector('.ProseMirror');
function sync(){let send=document.querySelector('[data-testid=chat_input_send_button]');if(!editor.innerText.trim()){send?.remove();return}if(!send){send=document.createElement('button');send.dataset.testid='chat_input_send_button';send.setAttribute('aria-label','发送');send.setAttribute('aria-disabled','false');send.style='display:block;width:40px;height:40px';send.addEventListener('click',()=>{const prompt=editor.innerText;editor.innerHTML='';sync();const answer=document.createElement('div');answer.className='markdown-body';answer.textContent='匿名豆包回答：'+prompt;document.querySelector('#c').append(answer)});document.body.append(send)}}
editor.addEventListener('input',sync);
</script>`,
  }))
  await doubao.goto('https://www.doubao.com/chat/')
  const diagnosis = await workspace.evaluate(async () => {
    const tab = (await chrome.tabs.query({ url: 'https://www.doubao.com/*' }))[0]
    return chrome.tabs.sendMessage(tab.id, { type: 'AIBS_DIAGNOSE' })
  })
  assert.equal(diagnosis.ok, true, '匿名 ProseMirror 输入框必须识别为可用')
  assert.equal(diagnosis.status, 'ready')
  assert.equal(diagnosis.inputFound, true)

  const answer = await workspace.evaluate(async () => {
    const tab = (await chrome.tabs.query({ url: 'https://www.doubao.com/*' }))[0]
    return chrome.tabs.sendMessage(tab.id, {
      type: 'AIBS_RUN', requestId: 'doubao-anonymous-test', agentId: 'doubao', topicId: 'default',
      prompt: '匿名提问：请只回复可用。', attachments: [],
    })
  })
  assert.equal(answer.ok, true, JSON.stringify(answer))
  assert.match(answer.text, /匿名豆包回答：匿名提问：请只回复可用。/)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ result: 'PASS', anonymousReady: true, proseMirrorWithoutRole: true, delayedSendButton: true, answerCaptured: true, consoleErrors: 0 }, null, 2))
} finally {
  await context.close()
}
