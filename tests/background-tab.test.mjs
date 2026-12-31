import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'background-tab-chrome-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

const kimiHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Delayed background Kimi</title></head><body>
<main id="conversation"></main><div class="chat-input-editor" role="textbox" contenteditable="true"></div>
<div class="send-button-container disabled"></div>
<script>
window.__prompts=[];
const input=document.querySelector('.chat-input-editor'),send=document.querySelector('.send-button-container');
input.addEventListener('input',()=>send.classList.toggle('disabled',!input.innerText.trim()));
send.addEventListener('click',()=>{
  if(send.classList.contains('disabled')||send.classList.contains('stop'))return;
  const prompt=input.innerText;window.__prompts.push(prompt);input.innerText='';send.classList.add('disabled','stop');
  const item=document.createElement('div');item.className='chat-content-item chat-content-item-assistant';
  const answer=document.createElement('div');answer.className='markdown-container';item.append(answer);document.querySelector('#conversation').append(item);
  setTimeout(()=>{answer.innerHTML='<p>K 后台补问完成：'+prompt+'</p>'},400);
  setTimeout(()=>send.classList.remove('disabled','stop'),1000);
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
const notFound = []
let responseDelay = 0
try {
  await context.route('https://www.kimi.com/', async (route) => {
    if (responseDelay) await new Promise((resolve) => setTimeout(resolve, responseDelay))
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: kimiHtml })
  })
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('response', (response) => { if (response.status() === 404) notFound.push(response.url()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  const workspaceUrl = page.url()
  const kimiPage = await context.newPage()
  kimiPage.on('pageerror', (error) => errors.push(error.message))
  kimiPage.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await kimiPage.goto('https://www.kimi.com/')
  await page.bringToFront()
  await page.evaluate(() => {
    window.__activationHistory = []
    chrome.tabs.onActivated.addListener(async ({ tabId }) => {
      try {
        const tab = await chrome.tabs.get(tabId)
        window.__activationHistory.push({ tabId, url: tab.url, at: Date.now() })
      } catch {
        window.__activationHistory.push({ tabId, url: '', at: Date.now() })
      }
    })
  })

  responseDelay = 6000
  const navigation = kimiPage.goto('https://www.kimi.com/')
  navigation.catch(() => {})
  await page.waitForTimeout(200)
  await page.locator('.seat-button').filter({ hasText: 'DeepSeek' }).click()
  const prompt = '验证后台标签页自动恢复连接。'
  await page.getByLabel('向所选 AI 席位提问').fill(prompt)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const kimiCard = page.locator('.answer-card[data-agent="kimi"]')
  try {
    await kimiCard.locator('.answer-status.done').waitFor({ timeout: 30000 })
  } catch (error) {
    console.log('后台标签页测试状态：', JSON.stringify(await page.evaluate(() => chrome.runtime.sendMessage({
      type: 'AIBS_GET_STATE',
      topicId: localStorage.getItem('aibs-active-topic'),
    }))))
    console.log('标签页激活记录：', JSON.stringify(await page.evaluate(() => window.__activationHistory)))
    console.log('工作台内容：', await page.locator('body').innerText())
    console.log('页面列表：', context.pages().map((item) => item.url()))
    const debugKimiPage = context.pages().find((item) => {
      try { return new URL(item.url()).hostname === 'www.kimi.com' } catch { return false }
    })
    if (debugKimiPage) {
      console.log('Kimi 页面状态：', JSON.stringify(await debugKimiPage.evaluate(() => ({
        prompts: window.__prompts,
        body: document.body.innerText,
        html: document.querySelector('#conversation')?.innerHTML,
      }))))
    }
    throw error
  }
  assert.match(await kimiCard.locator('.answer-content').innerText(), /K 后台补问完成/)

  const state = await page.evaluate(() => chrome.runtime.sendMessage({
    type: 'AIBS_GET_STATE',
    topicId: localStorage.getItem('aibs-active-topic'),
  }))
  const kimiTabId = state.session.tabIds.kimi
  assert.ok(kimiTabId, '扩展应复用并保存 Kimi 标签页')
  assert.equal(state.session.activeRound, null)
  assert.equal(state.session.rounds.length, 1)

  await navigation
  assert.ok(kimiPage.url().startsWith('https://www.kimi.com/'), '应找到扩展复用的 Kimi 网页')
  const sentPrompts = await kimiPage.evaluate(() => window.__prompts)
  assert.equal(sentPrompts.length, 1, '自动恢复连接不得重复发送问题')
  assert.match(sentPrompts[0], /【I（用户）的本轮问题】\n验证后台标签页自动恢复连接。/)

  const history = await page.evaluate(() => window.__activationHistory)
  const kimiActivation = history.findIndex((item) => item.tabId === kimiTabId)
  assert.ok(kimiActivation >= 0, `后台准备超过 3 秒后应自动激活 Kimi，实际记录：${JSON.stringify(history)}`)
  const workspaceActivation = history.findIndex((item, index) => index > kimiActivation && item.url === workspaceUrl)
  assert.ok(workspaceActivation > kimiActivation, `准备完成后应返回工作台，实际记录：${JSON.stringify(history)}`)
  const activeTabs = await page.evaluate(() => chrome.tabs.query({ active: true, currentWindow: true }))
  assert.equal(activeTabs.length, 1)
  assert.equal(activeTabs[0].url, workspaceUrl, '最终应保持工作台为活动标签页')
  assert.equal(await page.evaluate((tabId) => chrome.tabs.get(tabId).then((tab) => tab.active), kimiTabId), false)
  assert.deepEqual(errors, [])
  assert.deepEqual(notFound, [])

  console.log(JSON.stringify({
    result: 'PASS',
    backgroundTabActivatedAutomatically: true,
    workspaceRestoredAfterPreparation: true,
    answerCompletedWithoutManualClick: true,
    promptSentExactlyOnce: true,
    consoleErrors: errors.length,
    notFound: notFound.length,
  }, null, 2))
} finally {
  await context.close()
}
