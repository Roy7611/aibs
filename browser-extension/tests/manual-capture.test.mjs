import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const profile = path.join(root, 'test-results', 'manual-capture-profile')
const extensionRoot = path.join(root, 'dist-extension')
const deepseekConversationUrl = 'https://chat.deepseek.com/a/chat/s/00000000-0000-4000-8000-000000000001'
await fs.rm(profile, { recursive: true, force: true })
console.log('STEP profile-ready')

const deepseekLogin = `<!doctype html><meta charset="utf-8"><title>登录 DeepSeek</title><main id="conversation"><div class="ds-markdown">这是监听前已经存在的旧回答，不应抓回</div></main>`
const kimiHtml = `<!doctype html><meta charset="utf-8"><title>Mock Kimi</title><main id="conversation"></main><button data-testid="project-selector-trigger">我的项目</button><div class="chat-input-editor" role="textbox" contenteditable="true"></div><div class="send-button-container disabled"></div><script>
const input=document.querySelector('.chat-input-editor'),send=document.querySelector('.send-button-container');
input.addEventListener('input',()=>send.classList.toggle('disabled',!input.innerText.trim()));
send.addEventListener('click',()=>{if(send.classList.contains('disabled')||send.classList.contains('stop'))return;const prompt=input.innerText;input.innerText='';const item=document.createElement('div');item.className='chat-content-item chat-content-item-assistant';const answer=document.createElement('div');answer.className='markdown-container';item.append(answer);document.querySelector('#conversation').append(item);send.classList.add('disabled','stop');setTimeout(()=>{answer.textContent='Kimi 正常回答：'+prompt},300);setTimeout(()=>send.classList.remove('stop'),900)});
</script>`

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 900 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})
console.log('STEP browser-launched')
const errors = []
let workspace
try {
  await context.route('https://chat.deepseek.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: deepseekLogin }))
  await context.route('https://www.kimi.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: kimiHtml }))
  const deepseek = await context.newPage()
  await deepseek.goto('https://chat.deepseek.com/sign_in')
  const kimi = await context.newPage()
  await kimi.goto('https://www.kimi.com/')
  console.log('STEP mock-pages-ready')

  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  workspace = await context.newPage()
  workspace.on('pageerror', (error) => errors.push(error.message))
  await workspace.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  console.log('STEP workspace-ready')
  await workspace.getByLabel('向所选 AI 席位提问').fill('验证失败后的网页补答。请给出足够完整的研究回答，包括问题背景、关键假设、验证路径、风险边界和后续行动，以便测试已经完成的长回答能够在网页补答时直接收回，而不需要向原席位重复发送同一个问题。')
  await workspace.getByRole('button', { name: '发送', exact: true }).click()
  console.log('STEP question-sent')
  const failedCard = workspace.locator('.discussion-round').last().locator('.answer-card[data-agent="deepseek"]')
  await failedCard.locator('.answer-error').waitFor({ timeout: 20000 })
  await workspace.locator('.discussion-round').last().locator('.answer-card[data-agent="kimi"] .answer-status.done').waitFor({ timeout: 20000 })
  console.log('STEP initial-round-finished')
  const manualButton = failedCard.getByRole('button', { name: '再看一次 DeepSeek', exact: true })
  await manualButton.waitFor()
  await deepseek.goto(deepseekConversationUrl)
  const tabSnapshot = () => workspace.evaluate(async () => (await chrome.tabs.query({})).map((tab) => tab.id).sort())
  const initialTabs = await tabSnapshot()

  await manualButton.click()
  console.log('STEP capture-started')
  await failedCard.getByText('正在查看', { exact: true }).waitFor()
  await workspace.waitForTimeout(4200)
  assert.equal(await failedCard.locator('.answer-error').count(), 1, '监听前的旧回答不得覆盖失败卡片')
  assert.match(await failedCard.innerText(), /尚未收到回答/)

  // The user continues in the already bound AI tab and receives one new answer.
  await deepseek.evaluate(() => {
    const answer = document.createElement('div')
    answer.className = 'ds-markdown'
    answer.textContent = '这是用户直接在 DeepSeek 网页里获得的新回答。'
    document.querySelector('#conversation').append(answer)
  })
  await failedCard.locator('.answer-status.done').getByText('已完成', { exact: true }).waitFor({ timeout: 15000 })
  console.log('STEP new-answer-captured')
  await failedCard.getByText('这是用户直接在 DeepSeek 网页里获得的新回答。', { exact: true }).waitFor()
  assert.equal(await failedCard.locator('.answer-error').count(), 0)
  assert.equal(await workspace.locator('.discussion-round').count(), 1, '网页补答必须写回原轮次，不得新增一轮')
  const kimiCardText = await workspace.locator('.answer-card[data-agent="kimi"]').innerText()
  assert.match(kimiCardText, /Kimi 正常回答：/)
  assert.match(kimiCardText, /验证失败后的网页补答。/)
  assert.deepEqual(await tabSnapshot(), initialTabs, '网页补答必须复用绑定标签页')
  console.log('STEP capture-ui-assertions-finished')

  await workspace.waitForFunction(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topics = await new Promise((resolve, reject) => {
      const request = db.transaction('topics').objectStore('topics').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    const topicId = localStorage.getItem('aibs-active-topic') || 'default'
    const topic = topics.find((item) => item.id === topicId) || topics.find((item) => item.rounds?.length)
    return topic?.rounds?.[0]?.answers.deepseek?.capturedFromWeb === true
  }, undefined, { timeout: 8000 })
  console.log('STEP capture-indexeddb-confirmed')

  const stored = await workspace.evaluate(async () => {
    const topicId = localStorage.getItem('aibs-active-topic') || 'default'
    const state = await chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId })
    const answer = state.session.rounds[0]?.answers.deepseek
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const readAll = (store) => new Promise((resolve, reject) => {
      const request = db.transaction(store).objectStore(store).getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const topics = await readAll('topics')
    const events = await readAll('events')
    db.close()
    const topic = topics.find((item) => item.id === topicId) || topics.find((item) => item.rounds?.length)
    const round = topic?.rounds[0]
    return {
      backgroundAnswer: answer,
      localAnswer: round?.answers.deepseek,
      localRoundId: round?.id,
      localTopicId: topic?.id,
      answerEvent: events.find((event) => event.id === `${round?.id}:deepseek`),
      delivery: topic?.deliveries?.deepseek,
    }
  })
  assert.equal(stored.backgroundAnswer.status, 'done')
  assert.equal(stored.backgroundAnswer.url, deepseekConversationUrl, '抓回答案时必须保存 DeepSeek 完整会话 URL')
  assert.equal(stored.backgroundAnswer.capturedFromWeb, true)
  assert.equal(stored.localAnswer.capturedFromWeb, true)
  assert.equal(stored.answerEvent.status, 'done')
  assert.match(stored.answerEvent.text, /用户直接在 DeepSeek 网页里获得的新回答/)
  assert.ok(stored.delivery.lastEventSeq > 0, '抓回后必须推进该席位的上下文进度')
  console.log('STEP capture-storage-assertions-finished')

  // A timed-out card may already contain the same complete answer as the AI
  // page. Recover it directly instead of waiting for or resending another turn.
  const failureFixture = await workspace.evaluate(async (localRoundId) => {
    const topicId = localStorage.getItem('aibs-active-topic') || 'default'
    const state = await chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId })
    const round = state.session.rounds[0]
    const previous = round.answers.kimi
    return { topicId, roundId: localRoundId, backgroundRoundId: round.id, previous, failed: { ...previous, status: 'error', error: '模拟回答超时', capturedFromWeb: false } }
  }, stored.localRoundId)
  console.log('STEP existing-fixture-read')
  await workspace.evaluate(async (fixture) => {
    const stored = await chrome.storage.local.get(['aibs-session', 'aibs-workspaces'])
    const session = fixture.topicId === 'default' ? stored['aibs-session'] : stored['aibs-workspaces']?.[fixture.topicId]
    const round = session?.rounds.find((item) => item.id === fixture.backgroundRoundId)
    if (!round) throw new Error('测试准备时未找到后台原轮次')
    round.answers.kimi = fixture.failed
    if (fixture.topicId === 'default') await chrome.storage.local.set({ 'aibs-session': session })
    else await chrome.storage.local.set({ 'aibs-workspaces': { ...(stored['aibs-workspaces'] || {}), [fixture.topicId]: session } })
  }, failureFixture)
  console.log('STEP existing-background-failure-injected')
  await workspace.evaluate(async (fixture) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['topics', 'events'], 'readwrite')
      const topicRequest = tx.objectStore('topics').getAll()
      topicRequest.onsuccess = () => {
        const topic = topicRequest.result.find((item) => item.rounds?.some((round) => round.id === fixture.roundId))
        if (!topic) throw new Error('测试准备时未找到本地原轮次')
        const round = topic.rounds.find((item) => item.id === fixture.roundId)
        round.answers.kimi = fixture.failed
        tx.objectStore('topics').put(topic)
        const eventRequest = tx.objectStore('events').get(`${fixture.roundId}:kimi`)
        eventRequest.onsuccess = () => {
          if (!eventRequest.result) throw new Error('测试准备时未找到原回答事件')
          tx.objectStore('events').put({ ...eventRequest.result, status: 'error', text: fixture.failed.text, html: fixture.failed.html })
        }
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
    db.close()
  }, failureFixture)
  const existingLength = failureFixture.previous.text.length
  assert.ok(existingLength >= 80, '测试回答应覆盖长文本恢复条件')
  console.log('STEP existing-failure-injected')
  await workspace.reload({ waitUntil: 'domcontentloaded' })
  console.log('STEP existing-recovery-reloaded')
  const existingCard = workspace.locator('.discussion-round').first().locator('.answer-card[data-agent="kimi"]')
  await existingCard.locator('.answer-error').waitFor({ timeout: 15000 })
  await existingCard.getByRole('button', { name: '再看一次 Kimi', exact: true }).click()
  console.log('STEP existing-recovery-started')
  await existingCard.locator('.answer-status.done').getByText('已完成', { exact: true }).waitFor({ timeout: 15000 })
  assert.match(await existingCard.innerText(), /验证失败后的网页补答/)
  assert.equal(await existingCard.locator('.answer-error').count(), 0)
  const existingRecovered = await workspace.evaluate(async () => {
    const topicId = localStorage.getItem('aibs-active-topic') || 'default'
    const state = await chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId })
    return state.session.rounds[0].answers.kimi
  })
  assert.equal(existingRecovered.status, 'done')
  assert.equal(existingRecovered.capturedFromWeb, true)
  assert.equal(existingRecovered.text.length, existingLength)

  await deepseek.evaluate(() => history.pushState({}, '', '/'))
  const reopenedDeepSeek = await workspace.evaluate(async (topicId) => chrome.runtime.sendMessage({
    type: 'AIBS_OPEN_TAB', topicId, agentId: 'deepseek',
  }), stored.localTopicId)
  assert.equal(reopenedDeepSeek.ok, true, JSON.stringify(reopenedDeepSeek))
  assert.equal(reopenedDeepSeek.conversationRestored, true)
  assert.equal(reopenedDeepSeek.url, deepseekConversationUrl)
  await deepseek.waitForFunction(() => location.pathname === '/a/chat/s/00000000-0000-4000-8000-000000000001')
  assert.deepEqual(errors, [])

  console.log('STEP assertions-finished')
  console.log(JSON.stringify({
    result: 'PASS',
    oldAnswerNotCaptured: true,
    newAnswerCapturedAutomatically: true,
    originalRoundAndSeatUpdated: true,
    discussionEventUpdated: true,
    contextDeliveryAdvanced: true,
    sameTabReused: true,
    existingCompleteAnswerRecoveredWithoutResend: true,
    deepseekConversationUrlRestored: true,
    consoleErrors: errors.length,
  }, null, 2))
} catch (error) {
  if (workspace) {
    console.error('调试信息：', await workspace.locator('body').innerText())
    await workspace.screenshot({ path: path.join(root, 'test-results', 'manual-capture-failure.png'), fullPage: true })
  }
  console.error('页面错误：', errors)
  throw error
} finally {
  await context.close()
}
