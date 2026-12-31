import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const profile = path.join(root, 'test-results', 'yuanbao-adapter-profile')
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

  const yuanbao = await context.newPage()
  yuanbao.on('pageerror', (error) => errors.push(error.message))
  await yuanbao.route('https://yuanbao.tencent.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><meta charset="utf-8"><title>匿名元宝</title><a href="https://qq.com/login">登录</a><main id="c"></main>
<div class="ql-editor ql-blank" contenteditable="true" data-placeholder="发送消息"></div>
<div aria-label="发送" class="SendButton_sendButton__g3Lcb SendButton_disabled__v1PnQ SendButton_sendNot__sUMPk"></div>
<div aria-label="停止" style="display:none"></div><script>
const editor=document.querySelector('.ql-editor'),send=document.querySelector('[aria-label=发送]'),stop=document.querySelector('[aria-label=停止]');
function sync(){send.classList.toggle('SendButton_disabled__v1PnQ',!editor.innerText.trim())}
editor.addEventListener('input',sync);
send.addEventListener('click',()=>{if(send.classList.contains('SendButton_disabled__v1PnQ'))return;const prompt=editor.innerText;editor.innerHTML='';sync();stop.style.display='block';const answer=document.createElement('div');answer.className='hyc-common-markdown hyc-common-markdown-style';document.querySelector('#c').append(answer);setTimeout(()=>answer.innerHTML='<h3>匿名回答</h3><p>'+prompt+'</p>',250);setTimeout(()=>stop.style.display='none',700)});
</script>`,
  }))
  await yuanbao.goto('https://yuanbao.tencent.com/chat/anonymous')

  const diagnosis = await workspace.evaluate(async () => {
    const tab = (await chrome.tabs.query({ url: 'https://yuanbao.tencent.com/*' }))[0]
    return chrome.tabs.sendMessage(tab.id, { type: 'AIBS_DIAGNOSE' })
  })
  assert.equal(diagnosis.ok, true, '匿名可输入时必须检测通过，即使页面有登录入口')
  assert.equal(diagnosis.status, 'ready')
  assert.equal(diagnosis.inputFound, true)
  assert.equal(diagnosis.authState, 'anonymous')
  assert.equal(diagnosis.loginRequired, false)

  const answer = await workspace.evaluate(async () => {
    const tab = (await chrome.tabs.query({ url: 'https://yuanbao.tencent.com/*' }))[0]
    return chrome.tabs.sendMessage(tab.id, {
      type: 'AIBS_RUN', requestId: 'yuanbao-anonymous-test', agentId: 'yuanbao', topicId: 'default',
      prompt: '匿名提问：请只回复可用。', attachments: [],
    })
  })
  assert.equal(answer.ok, true, JSON.stringify(answer))
  assert.match(answer.text, /匿名回答/)
  assert.match(answer.text, /匿名提问：请只回复可用。/)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ result: 'PASS', anonymousReady: true, quillInput: true, nonRoleSendButton: true, markdownResponse: true, consoleErrors: 0 }, null, 2))
} finally {
  await context.close()
}
