import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const profile = path.join(root, 'test-results', 'multilingual-adapter-profile')
await fs.rm(profile, { recursive: true, force: true })

const cases = [
  { lang: 'zh-CN', label: '发送消息' },
  { lang: 'en', label: 'Send message' },
  { lang: 'fr', label: 'Envoyer le message' },
  { lang: 'de', label: '', submit: true },
  { lang: 'es', label: 'Enviar mensaje' },
  { lang: 'ja', label: '送信' },
  { lang: 'ko', label: '전송' },
  { lang: 'ru', label: 'Отправить' },
  { lang: 'ar', label: 'إرسال' },
]

function pageHtml(testCase) {
  return `<!doctype html><html lang="${testCase.lang}"><meta charset="utf-8"><title>${testCase.lang}</title><body>
<nav><form role="search"><textarea placeholder="Search">不可填入搜索框</textarea></form></nav>
<main><div contenteditable="true"></div>
<button aria-label="Attach file">＋</button><button aria-label="Voice input">◉</button>
<button ${testCase.submit ? 'type="submit"' : `aria-label="${testCase.label}"`} disabled>➤</button></main>
<section id="answers"></section>
<script>
window.__prompts=[];window.__wrongClicks=0;
const editor=document.querySelector('main [contenteditable]');
const send=document.querySelector('main button:last-child');
const answers=document.querySelector('#answers');
document.querySelector('[aria-label="Attach file"]').addEventListener('click',()=>window.__wrongClicks++);
document.querySelector('[aria-label="Voice input"]').addEventListener('click',()=>window.__wrongClicks++);
editor.addEventListener('input',()=>{send.disabled=!editor.innerText.trim()});
send.addEventListener('click',()=>{
  if(send.disabled)return;
  const prompt=editor.innerText.trim();window.__prompts.push(prompt);editor.innerHTML='';send.disabled=true;
  const answer=document.createElement('div');answer.className='markdown-body';answer.textContent='${testCase.lang} 回答：'+prompt;answers.append(answer);
  const stop=document.createElement('button');stop.setAttribute('aria-label','停止');document.body.append(stop);
  setTimeout(()=>{stop.remove();send.disabled=false},1200);
});
</script></body></html>`
}

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: [`--disable-extensions-except=${path.join(root, 'dist-extension')}`, `--load-extension=${path.join(root, 'dist-extension')}`],
})
const errors = []
try {
  await context.route('https://www.doubao.com/**', (route) => {
    const lang = new URL(route.request().url()).searchParams.get('lang') || 'zh-CN'
    const testCase = cases.find((item) => item.lang === lang) || cases[0]
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: pageHtml(testCase) })
  })
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const workspace = await context.newPage()
  workspace.on('pageerror', (error) => errors.push(error.message))
  await workspace.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await workspace.getByLabel('向所选 AI 席位提问').waitFor()

  const verified = []
  for (const testCase of cases) {
    const page = await context.newPage()
    page.on('pageerror', (error) => errors.push(`${testCase.lang}: ${error.message}`))
    await page.goto(`https://www.doubao.com/chat/?lang=${encodeURIComponent(testCase.lang)}`)
    await page.locator('main [contenteditable="true"]').waitFor()

    const diagnosis = await workspace.evaluate(async (lang) => {
      const tabs = await chrome.tabs.query({ url: 'https://www.doubao.com/*' })
      const tab = tabs.find((item) => item.url.includes(`lang=${encodeURIComponent(lang)}`))
      return chrome.tabs.sendMessage(tab.id, { type: 'AIBS_DIAGNOSE' })
    }, testCase.lang)
    assert.equal(diagnosis.ok, true, `${testCase.lang}: ${JSON.stringify(diagnosis)}`)
    assert.equal(diagnosis.inputFound, true)
    assert.equal(diagnosis.loginRequired, false)

    const prompt = `${testCase.lang}：跨语言匿名提问`
    const answer = await workspace.evaluate(async ({ lang, prompt }) => {
      const tabs = await chrome.tabs.query({ url: 'https://www.doubao.com/*' })
      const tab = tabs.find((item) => item.url.includes(`lang=${encodeURIComponent(lang)}`))
      return chrome.tabs.sendMessage(tab.id, {
        type: 'AIBS_RUN', requestId: `multilingual-${lang}`, agentId: 'doubao', topicId: 'default', prompt, attachments: [],
      })
    }, { lang: testCase.lang, prompt })
    assert.equal(answer.ok, true, `${testCase.lang}: ${JSON.stringify(answer)}`)
    assert.match(answer.text, new RegExp(`${testCase.lang} 回答：${prompt}`))
    assert.deepEqual(await page.evaluate(() => window.__prompts), [prompt], `${testCase.lang}: 必须且只能发送一次`)
    assert.equal(await page.evaluate(() => window.__wrongClicks), 0, `${testCase.lang}: 不得误点附件或语音按钮`)
    assert.equal(await page.locator('nav textarea').inputValue(), '不可填入搜索框', `${testCase.lang}: 不得填入搜索框`)
    verified.push(testCase.lang)
    await page.close()
  }
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ result: 'PASS', languages: verified, classNameIndependentInput: true, semanticOrSubmitSend: true, searchBoxIgnored: true, unsafeButtonsIgnored: true, consoleErrors: 0 }, null, 2))
} finally {
  await context.close()
}
