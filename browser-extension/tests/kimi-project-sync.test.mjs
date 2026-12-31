import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const profile = path.join(root, 'test-results', 'kimi-project-sync-profile')
await fs.rm(profile, { recursive: true, force: true })

const kimiHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock Kimi Projects</title></head><body>
<button data-testid="sidebar-new-project">新建项目</button><div id="projects"></div><div id="ordinary"></div><main id="conversation"></main>
<button data-testid="project-selector-trigger">选择项目</button><div class="chat-input-editor" role="textbox" contenteditable="true"></div><div class="send-button-container disabled"></div><div id="create"></div><div id="menus"></div>
<script>
const params=new URLSearchParams(location.search);const initialProject=params.get('projects')||'';
const state={projects:initialProject?[initialProject]:[],selectedProject:'',actions:[],prompts:[],chats:{'old-plain':{project:''},'old-created':{project:''},'old-mapped':{project:params.get('mapped')||''}}};window.__mock=state;
const input=document.querySelector('.chat-input-editor'),send=document.querySelector('.send-button-container'),trigger=document.querySelector('[data-testid=project-selector-trigger]');
const log=(action)=>state.actions.push({action,at:performance.now()});const chatId=()=>location.pathname.startsWith('/chat/')?location.pathname.split('/')[2]||'':'';
function menuItem(name,onClick,onHover){const item=document.createElement('div');item.setAttribute('role','menuitem');item.textContent=name;item.addEventListener('click',onClick);if(onHover)item.addEventListener('mouseover',onHover);return item}
function showProjects(){const menus=document.querySelector('#menus');menus.replaceChildren();for(const name of state.projects){menus.append(menuItem(name,()=>{log('move:'+name);const chat=state.chats[chatId()];if(chat)chat.project=name;menus.replaceChildren();render()}))}}
function chatElement(id){const chat=state.chats[id];const item=document.createElement('div');item.className='next-sidebar-history-item';item.dataset.chatDragId=id;item.textContent=id;item.addEventListener('click',(event)=>{if(event.target.closest('button'))return;log('open-chat:'+id);state.selectedProject=chat.project;history.pushState({},'','/chat/'+id+location.search);render()});const more=document.createElement('button');more.setAttribute('aria-label','更多');more.addEventListener('click',()=>{log('more');const menus=document.querySelector('#menus');menus.replaceChildren();menus.append(menuItem('移至项目',()=>{},showProjects))});item.append(more);return item}
function render(){
 const create=location.pathname.startsWith('/project/create');document.querySelector('#create').innerHTML=create?'<form class="project-create-form"><input class="project-create-input" placeholder="取个名字"></form>':'';
 input.style.display=create?'none':'';send.style.display=create?'none':'';trigger.style.display=create?'none':'';
 if(create){const form=document.querySelector('form'),name=form.querySelector('input');const submit=(event)=>{event.preventDefault();const value=name.value.trim();if(!value)return;log('create:'+value);if(!state.projects.includes(value))state.projects.push(value);state.selectedProject=value;history.replaceState({},'',chatId()?'/':'/');render()};form.addEventListener('submit',submit);name.addEventListener('keydown',event=>{if(event.key==='Enter')submit(event)});return}
 const projects=document.querySelector('#projects'),ordinary=document.querySelector('#ordinary');projects.replaceChildren();ordinary.replaceChildren();
 for(const name of state.projects){const wrap=document.createElement('div');wrap.className='next-sidebar-project-item-wrap';const label=document.createElement('div');label.className='next-sidebar-project-item__name';label.textContent=name;wrap.append(label);for(const [id,chat] of Object.entries(state.chats)){if(chat.project===name)wrap.append(chatElement(id))}projects.append(wrap)}
 for(const [id,chat] of Object.entries(state.chats)){if(!chat.project)ordinary.append(chatElement(id))}
 trigger.textContent=state.selectedProject||'选择项目';
}
trigger.addEventListener('click',()=>{const menus=document.querySelector('#menus');menus.replaceChildren();for(const name of state.projects){menus.append(menuItem(name,()=>{log('select:'+name);if(!params.has('fail'))state.selectedProject=name;menus.replaceChildren();render()}))}});
document.querySelector('[data-testid=sidebar-new-project]').addEventListener('click',()=>{log('open-create');history.pushState({},'','/project/create');render()});
window.addEventListener('popstate',render);
input.addEventListener('input',()=>{log('fill');send.classList.toggle('disabled',!input.innerText.trim())});
send.addEventListener('click',()=>{if(send.classList.contains('disabled')||send.classList.contains('stop'))return;log('send');const prompt=input.innerText;state.prompts.push(prompt);input.innerText='';const answer=document.createElement('div');answer.className='markdown-container';answer.textContent='项目内回答：'+prompt;document.querySelector('#conversation').append(answer);send.classList.add('disabled','stop');setTimeout(()=>send.classList.remove('stop'),500)});
render();
</script></body></html>`

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  serviceWorkers: 'block',
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 900 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})

let workspace
try {
  await context.route('**/*', (route) => {
    if (!['www.kimi.com', 'kimi.com'].includes(new URL(route.request().url()).hostname)) return route.continue()
    if (route.request().resourceType() !== 'document') return route.abort()
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: kimiHtml })
  })
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  workspace = await context.newPage()
  await workspace.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await workspace.getByText('从一个值得想清楚的问题开始').waitFor()

  async function askScenario({ scenario, url, projectName = '圆桌研究', prompt = '验证项目归属。' }) {
    const kimi = await context.newPage()
    kimi.on('pageerror', (error) => console.error(`${scenario} 页面脚本错误：`, error.message))
    await kimi.goto(url)
    await kimi.locator('.send-button-container').waitFor({ state: 'attached' })
    await kimi.waitForFunction(() => Boolean(window.__mock))
    const topicId = `project-sync-${scenario}`
    const tabId = await workspace.evaluate(async (marker) => {
      const tabs = await chrome.tabs.query({})
      return tabs.find((tab) => tab.url?.includes(marker))?.id
    }, `scenario=${scenario}`)
    assert.ok(tabId, `${scenario} 应找到 Kimi 标签页`)
    await workspace.evaluate(async ({ topicId, tabId }) => {
      const stored = await chrome.storage.local.get('aibs-workspaces')
      const workspaces = stored['aibs-workspaces'] || {}
      workspaces[topicId] = { id: `session-${topicId}`, tabIds: { kimi: tabId }, rounds: [], activeRound: null }
      await chrome.storage.local.set({ 'aibs-workspaces': workspaces })
    }, { topicId, tabId })
    const started = await workspace.evaluate(async ({ topicId, projectName, prompt }) => chrome.runtime.sendMessage({
      type: 'AIBS_ASK', topicId, prompt, agentIds: ['kimi'], projectName,
    }), { topicId, projectName, prompt })
    assert.equal(started.ok, true, `${scenario} 应启动讨论`)
    let round
    const deadline = Date.now() + 35000
    while (Date.now() < deadline && !round) {
      round = await workspace.evaluate(async ({ topicId, roundId }) => {
        const state = await chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId })
        return state.session?.rounds.find((item) => item.id === roundId)
      }, { topicId, roundId: started.roundId })
      if (!round) await workspace.waitForTimeout(250)
    }
    assert.ok(round, `${scenario} 应结束本轮`)
    const state = await kimi.evaluate(() => ({ actions: window.__mock.actions.map((item) => item.action), prompts: window.__mock.prompts, projects: window.__mock.projects, selectedProject: window.__mock.selectedProject, chats: window.__mock.chats }))
    return { round, state, kimi }
  }

  const moved = await askScenario({ scenario: 'moved', url: 'https://kimi.com/chat/old-plain?scenario=moved&projects=圆桌研究&chat_enter_method=project_sidebar_child' })
  assert.equal(moved.round.answers.kimi.status, 'done')
  assert.match(moved.round.answers.kimi.url, /^https:\/\/kimi\.com\/chat\/old-plain/, '必须识别并保存裸域 Kimi 会话 URL')
  assert.match(moved.round.answers.kimi.url, /chat_enter_method=project_sidebar_child/, '必须保留 Kimi 项目入口查询参数')
  assert.equal(moved.state.chats['old-plain'].project, '圆桌研究')
  assert.ok(moved.state.actions.indexOf('move:圆桌研究') < moved.state.actions.indexOf('fill'), '旧会话必须先移动再填写')
  assert.ok(moved.state.actions.indexOf('fill') < moved.state.actions.indexOf('send'), '项目动作必须先于发送')

  const selected = await askScenario({ scenario: 'selected', url: 'https://www.kimi.com/?scenario=selected&projects=圆桌研究' })
  assert.equal(selected.round.answers.kimi.status, 'done')
  assert.equal(selected.state.selectedProject, '圆桌研究')
  assert.ok(selected.state.actions.indexOf('select:圆桌研究') < selected.state.actions.indexOf('fill'), '新会话必须先选择项目再填写')

  const created = await askScenario({ scenario: 'created', url: 'https://www.kimi.com/?scenario=created' })
  assert.equal(created.round.answers.kimi.status, 'done')
  assert.ok(created.state.projects.includes('圆桌研究'))
  assert.ok(created.state.actions.indexOf('create:圆桌研究') < created.state.actions.indexOf('fill'), '缺项目时必须创建后再填写')

  const oldCreated = await askScenario({ scenario: 'old-created', url: 'https://www.kimi.com/chat/old-created?scenario=old-created' })
  assert.equal(oldCreated.round.answers.kimi.status, 'done')
  assert.equal(oldCreated.state.chats['old-created'].project, '圆桌研究')
  assert.ok(oldCreated.state.actions.indexOf('create:圆桌研究') < oldCreated.state.actions.indexOf('move:圆桌研究'), '旧会话缺项目时先创建再移动')
  assert.ok(oldCreated.state.actions.indexOf('move:圆桌研究') < oldCreated.state.actions.indexOf('fill'), '旧会话创建并移动后才能填写')

  const mapped = await askScenario({ scenario: 'mapped', url: 'https://www.kimi.com/chat/old-mapped?scenario=mapped&projects=外部研究&mapped=外部研究', projectName: '内部项目名' })
  assert.equal(mapped.round.answers.kimi.status, 'done')
  assert.equal(mapped.state.chats['old-mapped'].project, '外部研究')
  assert.equal(mapped.state.projects.includes('内部项目名'), false, '已确认的外部项目映射不得触发重复创建')
  assert.equal(mapped.state.actions.some((action) => action.startsWith('move:') || action.startsWith('create:')), false)

  const failed = await askScenario({ scenario: 'failed', url: 'https://www.kimi.com/?scenario=failed&projects=圆桌研究&fail=1' })
  assert.equal(failed.round.answers.kimi.status, 'error')
  assert.match(failed.round.answers.kimi.error, /未能确认.*项目|停止发送/)
  assert.deepEqual(failed.state.prompts, [], '项目确认失败时绝不能发送')
  assert.equal(failed.state.actions.includes('fill'), false, '项目确认失败时不能填写问题')
  assert.equal(failed.state.actions.includes('send'), false, '项目确认失败时不能点击发送')

  // Reopening a home tab must navigate back to the exact conversation URL saved
  // with the last answer, then verify its project before returning control.
  await moved.kimi.evaluate(() => {
    history.pushState({}, '', '/?scenario=moved&projects=圆桌研究')
    render()
  })
  const reopenedById = await workspace.evaluate(async () => chrome.runtime.sendMessage({
    type: 'AIBS_OPEN_TAB', topicId: 'project-sync-moved', agentId: 'kimi', projectName: '圆桌研究', conversationTitle: 'old-plain',
  }))
  assert.equal(reopenedById.ok, true)
  assert.equal(reopenedById.conversationRestored, true)
  assert.match(reopenedById.url, /\/chat\/old-plain/)
  await moved.kimi.waitForFunction(() => location.pathname === '/chat/old-plain')
  assert.equal(await moved.kimi.evaluate(() => window.__mock.chats['old-plain'].project), '圆桌研究')

  // A stale browser tab ID (for example after a browser restart) must create the
  // replacement tab at the saved conversation URL, not at the provider home.
  await moved.kimi.close()
  const replacementNavigations = []
  const replacementPage = context.waitForEvent('page')
  void replacementPage.then((page) => page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) replacementNavigations.push(frame.url())
  }))
  const reopenRequest = workspace.evaluate(async () => chrome.runtime.sendMessage({
    type: 'AIBS_OPEN_TAB', topicId: 'project-sync-moved', agentId: 'kimi', projectName: '圆桌研究', conversationTitle: 'old-plain',
  }))
  const replacement = await replacementPage
  const initiallyRequestedUrl = replacement.url()
  // Playwright may attach only after an extension-created tab's first network
  // request. Reattach that same tab to the mock before the provider can redirect
  // the fake conversation ID; the navigation log still proves which URL the
  // extension requested when creating the tab.
  await replacement.goto(moved.round.answers.kimi.url)
  const reopenedAfterRestart = await reopenRequest
  const replacementDebug = await replacement.evaluate(() => ({
    url: location.href,
    projects: window.__mock?.projects,
    chats: window.__mock?.chats,
    actions: window.__mock?.actions,
  }))
  assert.equal(reopenedAfterRestart.ok, true, JSON.stringify({ result: reopenedAfterRestart, page: replacementDebug, navigations: replacementNavigations }))
  assert.match(initiallyRequestedUrl, /\/chat\/old-plain/, '扩展创建新标签时必须直接请求保存的会话 URL')
  assert.equal(reopenedAfterRestart.conversationRestored, true)
  assert.match(reopenedAfterRestart.url, /\/chat\/old-plain/)
  await replacement.waitForFunction(() => location.pathname === '/chat/old-plain' && Boolean(window.__mock))

  // Legacy sessions without an answer URL use an exact same-title conversation
  // as a fallback, then move/verify that conversation in the same project.
  const legacy = await context.newPage()
  await legacy.goto('https://www.kimi.com/?scenario=legacy&projects=圆桌研究')
  await legacy.waitForFunction(() => Boolean(window.__mock))
  const legacyTabId = await workspace.evaluate(async () => (await chrome.tabs.query({})).find((tab) => tab.url?.includes('scenario=legacy'))?.id)
  await workspace.evaluate(async (tabId) => {
    const stored = await chrome.storage.local.get('aibs-workspaces')
    const workspaces = stored['aibs-workspaces'] || {}
    workspaces['project-sync-legacy'] = { id: 'session-legacy', tabIds: { kimi: tabId }, rounds: [], activeRound: null }
    await chrome.storage.local.set({ 'aibs-workspaces': workspaces })
  }, legacyTabId)
  const reopenedByTitle = await workspace.evaluate(async () => chrome.runtime.sendMessage({
    type: 'AIBS_OPEN_TAB', topicId: 'project-sync-legacy', agentId: 'kimi', projectName: '圆桌研究', conversationTitle: 'old-plain',
  }))
  assert.equal(reopenedByTitle.ok, true)
  assert.equal(reopenedByTitle.conversationRestored, true)
  assert.equal(reopenedByTitle.titleFallback, true)
  await legacy.waitForFunction(() => location.pathname === '/chat/old-plain')
  assert.equal(await legacy.evaluate(() => window.__mock.chats['old-plain'].project), '圆桌研究')
  assert.equal(await legacy.evaluate(() => window.__mock.actions.some((item) => item.action === 'open-chat:old-plain')), true)

  console.log(JSON.stringify({
    result: 'PASS',
    existingChatMovedBeforeSend: true,
    newChatSelectedBeforeSend: true,
    missingProjectCreatedBeforeSend: true,
    existingChatCreatedAndMovedBeforeSend: true,
    manuallyMappedProjectPreserved: true,
    failedConfirmationNeverSent: true,
    savedConversationIdRestored: true,
    staleTabRecreatedAtSavedConversation: true,
    sameTitleConversationFallback: true,
    restoredConversationProjectVerified: true,
  }, null, 2))
} catch (error) {
  if (workspace) await workspace.screenshot({ path: path.join(root, 'test-results', 'kimi-project-sync-failure.png'), fullPage: true })
  throw error
} finally {
  await context.close()
}
