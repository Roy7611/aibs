import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'chatgpt-followup-chrome-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

const deepseekHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock DeepSeek</title></head><body>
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
  setTimeout(()=>{answer.innerHTML='<p>D 已完成：'+prompt+'</p>';send.classList.remove('ds-button--disabled')},350);
});
</script></body></html>`

const chatgptHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock ChatGPT new DOM</title></head><body>
<main id="conversation">
  <div data-virtualized-turn>
    <div data-turn-key="old-turn"><div data-content-search-turn-key="old-turn"><div data-talvt-turn-state="complete">
      <div data-turn-transcript="live"><div data-transcript-key="old-answer" data-turn-response="answer">
        <div data-chatgpt-assistant-response data-final-response>
          <div data-response-body="old-answer"><div data-markdown-text-style="assistant-message">
            <div data-markdown-copy="contents"><p>旧回答，不能误收为补问结果。</p></div>
          </div></div>
        </div>
      </div></div>
    </div></div></div>
  </div>
</main>
<textarea aria-label="输入"></textarea><button data-testid="send-button" disabled>发送</button>
<script>
window.__prompts=[];
const input=document.querySelector('textarea'),send=document.querySelector('[data-testid=send-button]');
input.addEventListener('input',()=>{send.disabled=!input.value.trim()});
send.addEventListener('click',()=>{
  const prompt=input.value.trim();if(!prompt)return;
  window.__prompts.push(prompt);input.value='';send.disabled=true;
  const turn=document.createElement('div');turn.dataset.virtualizedTurn='';
  turn.innerHTML='<div data-content-search-turn-key="new-turn"><div data-talvt-turn-state="streaming"><div data-turn-transcript="live"><div data-transcript-key="new-answer" data-turn-response="answer"><div data-chatgpt-assistant-response><div data-response-body="new-answer"><div data-markdown-text-style="assistant-message"><div data-markdown-copy="contents"></div></div></div></div></div></div></div>';
  document.querySelector('#conversation').append(turn);
  const response=turn.querySelector('[data-chatgpt-assistant-response]');
  const content=turn.querySelector('[data-markdown-copy]');
  setTimeout(()=>{content.innerHTML='<p>GPT 正在流式回答</p><ul><li>新版正文节点已识别</li></ul>'},250);
  setTimeout(()=>{content.innerHTML='<h2>补问结论</h2><p>GPT 已完成：'+prompt+'</p><div data-d-component="box" data-d-direction="col" data-d-has-border style="border:1px solid #ddd"><div data-d-component="box" data-d-align="center" data-d-direction="col" style="background-color:rgba(59,130,246,0.09)"><svg data-d-component="icon" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3c3.5 0 6.5 3 6.5 6.5S15.5 16 12 16 5.5 13 5.5 9.5 8.5 3 12 3Z"></path></svg><p><strong>用户提出一个课题</strong></p><p data-d-component="text" data-d-size="xs">例如：是否应该进入一个新市场？</p></div><div data-d-component="box" data-d-align="center"><svg data-d-component="icon" viewBox="0 0 24 24" fill="currentColor"><path d="M12.707 18.707a1 1 0 0 1-1.414 0l-5-5 1.414-1.414L11 15.586V6h2v9.586l3.293-3.293 1.414 1.414-5 5Z"></path></svg></div><div data-d-component="grid" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div data-d-component="grid-item"><div data-d-component="box" data-d-align="center" style="background-color:rgba(16,185,129,0.09)"><p><strong>Agent A</strong></p><p data-d-component="text" data-d-size="xs">乐观派 / 机会分析</p></div></div><div data-d-component="grid-item"><div data-d-component="box" data-d-align="center" style="background-color:rgba(239,68,68,0.08)"><p><strong>Agent B</strong></p><p data-d-component="text" data-d-size="xs">怀疑派 / 风险分析</p></div></div></div></div><table><tbody><tr><td>状态</td><td>完成</td></tr></tbody></table>';response.dataset.finalResponse='';turn.querySelector('[data-talvt-turn-state]').dataset.talvtTurnState='complete';send.disabled=false},1500);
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
  await context.route('https://chat.deepseek.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: deepseekHtml }))
  await context.route('https://chatgpt.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: chatgptHtml }))
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  const dPage = await context.newPage()
  await dPage.goto('https://chat.deepseek.com/')
  const gptPage = await context.newPage()
  await gptPage.goto('https://chatgpt.com/c/mock-new-dom')
  await page.bringToFront()
  await page.locator('.seat-button').filter({ hasText: 'ChatGPT' }).click()

  await page.getByLabel('向所选 AI 席位提问').fill('@A 先给出第一轮意见。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const round = page.locator('.discussion-round').first()
  await round.locator('.answer-card[data-agent="deepseek"] .answer-status.done').waitFor({ timeout: 15000 })
  const placeholder = round.locator('.answer-seat-placeholder[data-agent="chatgpt"]')
  await placeholder.getByRole('button', { name: '补问 ChatGPT', exact: true }).waitFor()
  await placeholder.getByRole('button', { name: '补问 ChatGPT', exact: true }).click()

  const card = round.locator('.answer-card[data-agent="chatgpt"]')
  await card.locator('.answer-status.streaming').waitFor({ timeout: 10000 })
  assert.match(await card.locator('.answer-content').innerText(), /GPT 正在流式回答/)
  assert.equal(await gptPage.evaluate(() => window.__prompts.length), 1, '补问只向 ChatGPT 发送一次')
  await page.screenshot({ path: path.join(output, 'chatgpt-followup-streaming.png'), fullPage: true })
  await card.locator('.answer-status.done').waitFor({ timeout: 15000 })
  assert.match(await card.locator('.answer-content').innerText(), /补问结论[\s\S]*GPT 已完成/)
  assert.doesNotMatch(await card.locator('.answer-content').innerText(), /旧回答，不能误收为补问结果/)
  assert.equal(await card.locator('.answer-content table').count(), 1, '新版回答的富文本结构应保留')
  const diagram = card.locator('.aibs-chatgpt-box[data-aibs-bordered]')
  assert.equal(await diagram.count(), 1, 'ChatGPT 图形容器应保留')
  assert.equal(await diagram.locator('.aibs-chatgpt-grid').getAttribute('data-aibs-columns'), '2')
  assert.equal(await diagram.locator('.aibs-chatgpt-grid-item').count(), 2, '双栏图形节点应保留')
  assert.equal(await diagram.locator('svg.aibs-chatgpt-icon').count(), 2, '流程图 SVG 图标应保留')
  assert.equal(await diagram.locator('[data-aibs-tone="blue"]').count(), 1)
  assert.equal(await diagram.locator('[data-aibs-tone="green"]').count(), 1)
  assert.equal(await diagram.locator('[data-aibs-tone="red"]').count(), 1)
  assert.equal(await diagram.locator('[style]').count(), 0, '不得保留第三方任意内联样式')
  const gridColumns = await diagram.locator('.aibs-chatgpt-grid').evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length)
  assert.equal(gridColumns, 2, '工作台应真实渲染为双栏')
  assert.equal(await page.locator('.discussion-round').count(), 1, '补问不得新增讨论轮次')
  assert.equal(await dPage.evaluate(() => window.__prompts.length), 1, '补问 GPT 不得重新询问 D')
  assert.equal(await gptPage.evaluate(() => window.__prompts.length), 1, '等待完成时不得重复发送 GPT')
  const followUpPrompt = await gptPage.evaluate(() => window.__prompts[0])
  assert.match(followUpPrompt, /先给出第一轮意见/)
  assert.doesNotMatch(followUpPrompt, /@A/, '补问时应去掉原来的路由对象')
  await page.screenshot({ path: path.join(output, 'chatgpt-followup-done.png'), fullPage: true })

  await page.reload({ waitUntil: 'domcontentloaded' })
  const restoredCard = page.locator('.discussion-round').first().locator('.answer-card[data-agent="chatgpt"]')
  await restoredCard.locator('.answer-status.done').waitFor({ timeout: 15000 })
  assert.match(await restoredCard.locator('.answer-content').innerText(), /补问结论[\s\S]*GPT 已完成/)
  assert.equal(await gptPage.evaluate(() => window.__prompts.length), 1, '刷新恢复不得再次发送')
  assert.deepEqual(errors, [])

  console.log(JSON.stringify({
    result: 'PASS',
    newDomResponseRecognized: true,
    streamingTextRenderedBeforeCompletion: true,
    finalResponseMarkerCompletes: true,
    richFormattingPreserved: true,
    oldAnswerNotReused: true,
    sentToChatgptExactlyOnce: true,
    otherAgentsNotAskedAgain: true,
    noExtraRoundCreated: true,
    answerPersistsAfterReload: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
