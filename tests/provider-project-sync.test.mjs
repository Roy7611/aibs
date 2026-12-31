import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const profile = path.join(root, 'test-results', 'provider-project-sync-profile')
await fs.rm(profile, { recursive: true, force: true })

const chatgptHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock ChatGPT Projects</title></head><body>
<button data-app-action-sidebar-project-create aria-label="添加新项目">添加新项目</button><nav><div id="projects"></div><div id="ordinary"></div></nav>
<main><h1 id="title"></h1><div id="project-chats"></div><button id="project-new-chat" type="button">项目内新聊天</button><div id="conversation"></div>
<div id="prompt" role="textbox" contenteditable="true"></div><button data-testid="send-button" disabled>发送</button></main><div id="menus"></div><div id="dialogs"></div>
<script>
const params=new URLSearchParams(location.search);const initial=params.get('projects')||'';const mapped=params.get('mapped')||'';const delayedProjects=params.has('delayProjects');
const state={projects:initial&&!delayedProjects?[initial]:[],chats:{'old-plain':{project:''},'old-mapped':{project:mapped}},actions:[],prompts:[]};window.__mock=state;
const input=document.querySelector('#prompt'),send=document.querySelector('[data-testid=send-button]'),menus=document.querySelector('#menus'),dialogs=document.querySelector('#dialogs');
const log=action=>state.actions.push(action);const chatId=()=>location.pathname.match(/\\/c\\/([^/]+)/)?.[1]||'';const slug=name=>Array.from(name).map(c=>c.codePointAt(0).toString(16)).join('-');
function menuItem(name,onClick,onHover,role='menuitem'){const item=document.createElement('div');item.setAttribute('role',role);item.textContent=name;item.addEventListener('click',onClick);if(onHover)item.addEventListener('mouseover',onHover);return item}
function navigate(url){history.pushState({},'',url);render()}
function chatRow(id){const chat=state.chats[id],row=document.createElement('div');row.setAttribute('role','group');const link=document.createElement('a');link.href='/c/'+id;link.textContent=id;const more=document.createElement('button');more.setAttribute('aria-label','聊天操作');more.addEventListener('click',()=>{menus.replaceChildren();const move=menuItem('移至项目',()=>{},()=>{const submenu=document.createElement('div');submenu.id='move-submenu';for(const name of state.projects)submenu.append(menuItem(name,()=>{log('move:'+name);chat.project=name;menus.replaceChildren();render()}));menus.append(submenu)});menus.append(move)});row.append(link,more);return row}
function render(){
 menus.replaceChildren();const current=chatId(),projectPage=location.pathname.includes('/project');let currentProject='';
 if(location.pathname.startsWith('/g/g-p-'))currentProject=state.projects.find(name=>location.pathname.includes(slug(name)))||(current==='old-mapped'?mapped:'');
 document.querySelector('#title').textContent=projectPage?currentProject:'';
 input.setAttribute('aria-label',currentProject?'在“'+currentProject+'”中新建聊天':'输入');const newChat=document.querySelector('#project-new-chat');newChat.style.display=projectPage?'':'none';newChat.setAttribute('aria-label','在 '+currentProject+' 中开启新聊天');newChat.onclick=()=>log('new-chat:'+currentProject);
 const projects=document.querySelector('#projects'),ordinary=document.querySelector('#ordinary'),projectChats=document.querySelector('#project-chats');projects.replaceChildren();ordinary.replaceChildren();projectChats.replaceChildren();
 for(const name of state.projects){const wrap=document.createElement('div');const label=document.createElement('span');label.textContent=name;label.addEventListener('click',()=>{log('open:'+name);if(!params.has('fail'))navigate('/g/g-p-'+slug(name)+'/project')});wrap.append(label);for(const [id,chat] of Object.entries(state.chats))if(chat.project===name)wrap.append(chatRow(id));projects.append(wrap)}
 for(const [id,chat] of Object.entries(state.chats))if(!chat.project&&id===current)ordinary.append(chatRow(id));
 if(projectPage)for(const [id,chat] of Object.entries(state.chats))if(chat.project===currentProject){const link=document.createElement('a');link.href='/c/'+id;link.textContent=id;projectChats.append(link)}
}
document.querySelector('[data-app-action-sidebar-project-create]').addEventListener('click',()=>{dialogs.replaceChildren();const dialog=document.createElement('div');dialog.setAttribute('role','dialog');dialog.innerHTML='<input name="project-name"><button type="submit">创建项目</button>';dialog.querySelector('button').addEventListener('click',()=>{const name=dialog.querySelector('input').value.trim();if(!name)return;log('create:'+name);state.projects.push(name);dialogs.replaceChildren();render()});dialogs.append(dialog)});
window.addEventListener('popstate',render);
input.addEventListener('input',()=>{log('fill');send.disabled=!input.innerText.trim()});send.addEventListener('click',()=>{if(send.disabled)return;log('send');const prompt=input.innerText;state.prompts.push(prompt);input.innerText='';send.disabled=true;const answer=document.createElement('div');answer.setAttribute('data-chatgpt-assistant-response','');answer.innerHTML='<div data-markdown-text-style="assistant-message">项目内回答：'+prompt+'</div>';document.querySelector('#conversation').append(answer);setTimeout(()=>{answer.dataset.finalResponse='';send.disabled=false},500)});
render();if(delayedProjects)setTimeout(()=>{state.projects=[initial];render()},2500);
</script></body></html>`

const claudeHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock Claude Projects</title></head><body>
<nav><a href="/projects">项目</a><button aria-label="新建项目">新建项目</button><div id="projects"></div><div id="ordinary"></div></nav>
<main><h1 id="title"></h1><div id="project-chats"></div><div id="conversation"></div><form><button id="project-trigger" type="button">项目</button><div data-testid="chat-input" class="ProseMirror" role="textbox" contenteditable="true"><p><br></p></div><button aria-label="Send message" disabled>发送</button></form></main><div id="menus"></div><div id="dialogs"></div>
<script>
const params=new URLSearchParams(location.search);const initial=params.get('projects')||'';const mapped=params.get('mapped')||'';
const state={projects:initial?[initial]:[],selectedProject:'',chats:{'old-plain':{project:''},'old-mapped':{project:mapped}},actions:[],prompts:[]};window.__mock=state;
const input=document.querySelector('[data-testid=chat-input]'),send=document.querySelector('[aria-label="Send message"]'),trigger=document.querySelector('#project-trigger'),menus=document.querySelector('#menus'),dialogs=document.querySelector('#dialogs');
const log=action=>state.actions.push(action);const chatId=()=>location.pathname.match(/\\/chat\\/([^/]+)/)?.[1]||'';const slug=name=>Array.from(name).map(c=>c.codePointAt(0).toString(16)).join('-');
function option(name,onClick,onHover,role='option'){const item=document.createElement('div');item.setAttribute('role',role);item.textContent=name;item.addEventListener('click',onClick);if(onHover)item.addEventListener('mouseover',onHover);return item}
function navigate(url){history.pushState({},'',url);render()}
function chatRow(id){const chat=state.chats[id],row=document.createElement('li');row.dataset.rowKey='chat:'+id;const link=document.createElement('a');link.href='/chat/'+id;link.textContent=id;const more=document.createElement('button');more.dataset.rowAction='';more.addEventListener('click',()=>{menus.replaceChildren();const move=option('添加到项目',()=>{},()=>{const submenu=document.createElement('div');for(const name of state.projects)submenu.append(option(name,()=>{log('move:'+name);chat.project=name;menus.replaceChildren();render()}));menus.append(submenu)},'menuitem');move.dataset.testid='move-to-project-trigger';menus.append(move)});row.append(link,more);return row}
function openCreate(){dialogs.replaceChildren();const dialog=document.createElement('div');dialog.setAttribute('role','dialog');dialog.innerHTML='<input name="name"><textarea name="description"></textarea><button type="submit">新建项目</button>';dialog.querySelector('button').addEventListener('click',()=>{const name=dialog.querySelector('input').value.trim();if(!name)return;log('create:'+name);state.projects.push(name);state.selectedProject=name;dialogs.replaceChildren();render()});dialogs.append(dialog)}
function showPicker(){menus.replaceChildren();const menu=document.createElement('div');menu.setAttribute('role','menu');menu.innerHTML='<input role="combobox" aria-label="搜索项目">';for(const name of state.projects)menu.append(option(name,()=>{log('select:'+name);if(!params.has('fail'))state.selectedProject=name;menus.replaceChildren();render()}));menu.append(option('新建项目',openCreate));menus.append(menu)}
function render(){
 menus.replaceChildren();const current=chatId(),projectPage=location.pathname.startsWith('/project/');let currentProject=projectPage?state.projects.find(name=>location.pathname.includes(slug(name)))||'':'';
 if(projectPage)state.selectedProject=currentProject;document.querySelector('#title').textContent=currentProject;trigger.textContent=state.selectedProject||'项目';
 const projects=document.querySelector('#projects'),ordinary=document.querySelector('#ordinary'),projectChats=document.querySelector('#project-chats');projects.replaceChildren();ordinary.replaceChildren();projectChats.replaceChildren();
 for(const name of state.projects){const wrap=document.createElement('div');wrap.dataset.box='box:project:'+slug(name);const link=document.createElement('a');link.href='/project/'+slug(name);link.textContent=name;link.addEventListener('click',event=>{event.preventDefault();log('open:'+name);navigate(link.getAttribute('href'))});wrap.append(link);for(const [id,chat] of Object.entries(state.chats))if(chat.project===name)wrap.append(chatRow(id));projects.append(wrap)}
 for(const [id,chat] of Object.entries(state.chats))if(!chat.project&&id===current)ordinary.append(chatRow(id));
 if(projectPage)for(const [id,chat] of Object.entries(state.chats))if(chat.project===currentProject){const link=document.createElement('a');link.href='/chat/'+id;link.textContent=id;projectChats.append(link)}
}
trigger.addEventListener('click',showPicker);document.querySelector('nav button[aria-label="新建项目"]').addEventListener('click',openCreate);window.addEventListener('popstate',render);
input.addEventListener('input',()=>{log('fill');send.disabled=!input.innerText.trim()});send.addEventListener('click',()=>{if(send.disabled)return;log('send');const prompt=input.innerText;state.prompts.push(prompt);input.innerHTML='<p><br></p>';send.disabled=true;const response=document.createElement('div');response.dataset.isStreaming='true';const answer=document.createElement('div');answer.className='standard-markdown';answer.textContent='项目内回答：'+prompt;response.append(answer);document.querySelector('#conversation').append(response);setTimeout(()=>{response.dataset.isStreaming='false';send.disabled=false},500)});
render();
</script></body></html>`

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 900 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})
let workspace
try {
  await context.route('https://chatgpt.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: chatgptHtml }))
  await context.route('https://claude.ai/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: claudeHtml }))
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  workspace = await context.newPage()
  await workspace.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await workspace.getByText('从一个值得想清楚的问题开始').waitFor()

  async function askScenario(provider, scenario, url, projectName = '圆桌研究', keepOpen = false) {
    const page = await context.newPage()
    page.on('pageerror', (error) => console.error(`${provider}/${scenario} 页面脚本错误：`, error.stack))
    await page.goto(url)
    await page.waitForFunction(() => Boolean(window.__mock))
    const topicId = `project-sync-${provider}-${scenario}`
    const tabId = await workspace.evaluate(async (marker) => (await chrome.tabs.query({})).find((tab) => tab.url?.includes(marker))?.id, `scenario=${scenario}`)
    assert.ok(tabId, `${provider}/${scenario} 应找到标签页`)
    await workspace.evaluate(async ({ topicId, tabId, provider }) => {
      const stored = await chrome.storage.local.get('aibs-workspaces')
      const workspaces = stored['aibs-workspaces'] || {}
      workspaces[topicId] = { id: `session-${topicId}`, tabIds: { [provider]: tabId }, rounds: [], activeRound: null }
      await chrome.storage.local.set({ 'aibs-workspaces': workspaces })
    }, { topicId, tabId, provider })
    const started = await workspace.evaluate(async ({ topicId, projectName, provider }) => chrome.runtime.sendMessage({ type: 'AIBS_ASK', topicId, prompt: '验证项目归属。', agentIds: [provider], projectName }), { topicId, projectName, provider })
    assert.equal(started.ok, true, `${provider}/${scenario} 应启动讨论`)
    let round
    const deadline = Date.now() + 45000
    while (Date.now() < deadline && !round) {
      round = await workspace.evaluate(async ({ topicId, roundId }) => {
        const state = await chrome.runtime.sendMessage({ type: 'AIBS_GET_STATE', topicId })
        return state.session?.rounds.find((item) => item.id === roundId)
      }, { topicId, roundId: started.roundId })
      if (!round) await workspace.waitForTimeout(200)
    }
    const state = await page.evaluate(() => ({ actions: window.__mock.actions, prompts: window.__mock.prompts, projects: window.__mock.projects, selectedProject: window.__mock.selectedProject, chats: window.__mock.chats }))
    if (!keepOpen) await page.close()
    assert.ok(round, `${provider}/${scenario} 应结束本轮`)
    return { round, state, page }
  }

  const results = {}
  for (const provider of ['chatgpt', 'claude']) {
    const base = provider === 'chatgpt' ? 'https://chatgpt.com' : 'https://claude.ai'
    const newPath = provider === 'chatgpt' ? '/' : '/new'
    const oldPath = provider === 'chatgpt' ? '/c/old-plain' : '/chat/old-plain'
    const mappedPath = provider === 'chatgpt' ? '/g/g-p-external/c/old-mapped' : '/chat/old-mapped'
    const query = (scenario, extra = '') => `?scenario=${scenario}${extra}`

    const selected = await askScenario(provider, `${provider}-selected`, `${base}${newPath}${query(`${provider}-selected`, '&projects=圆桌研究')}`)
    assert.equal(selected.round.answers[provider].status, 'done', `${provider} 已有项目应发送成功`)
    assert.ok(selected.state.actions.indexOf(provider === 'claude' ? 'select:圆桌研究' : 'open:圆桌研究') < selected.state.actions.indexOf('fill'), `${provider} 新会话必须先选择项目`)
    assert.equal(selected.state.actions.some((action) => action.startsWith('create:')), false)

    const created = await askScenario(provider, `${provider}-created`, `${base}${newPath}${query(`${provider}-created`)}`)
    assert.equal(created.round.answers[provider].status, 'done', `${provider} 缺项目应创建后发送`)
    assert.ok(created.state.projects.includes('圆桌研究'))
    assert.ok(created.state.actions.indexOf('create:圆桌研究') < created.state.actions.indexOf('fill'), `${provider} 创建项目必须先于填写`)

    let delayed
    if (provider === 'chatgpt') {
      delayed = await askScenario(provider, 'chatgpt-delayed', `${base}/?scenario=chatgpt-delayed&projects=圆桌研究&delayProjects=1`)
      assert.equal(delayed.round.answers[provider].status, 'done', '侧栏延迟加载时仍应使用已有项目')
      assert.equal(delayed.state.projects.filter((name) => name === '圆桌研究').length, 1, '侧栏延迟加载不得创建同名项目')
      assert.equal(delayed.state.actions.some((action) => action.startsWith('create:')), false, '已有项目尚未渲染时不得点击创建')
    }

    const moved = await askScenario(provider, `${provider}-moved`, `${base}${oldPath}${query(`${provider}-moved`, '&projects=圆桌研究')}`)
    assert.equal(moved.round.answers[provider].status, 'done', `${provider} 旧会话应移动后发送`)
    assert.equal(moved.state.chats['old-plain'].project, '圆桌研究')
    assert.ok(moved.state.actions.indexOf('move:圆桌研究') < moved.state.actions.indexOf('fill'), `${provider} 移动旧会话必须先于填写`)
    assert.ok(moved.state.actions.indexOf('open:圆桌研究') > moved.state.actions.indexOf('move:圆桌研究'), `${provider} 移动后必须打开项目核验`)

    const mapped = await askScenario(provider, `${provider}-mapped`, `${base}${mappedPath}${query(`${provider}-mapped`, '&projects=外部研究&mapped=外部研究')}`, '内部项目名', true)
    assert.equal(mapped.round.answers[provider].status, 'done', `${provider} 已有外部映射应保留并发送`)
    assert.equal(mapped.state.chats['old-mapped'].project, '外部研究')
    assert.equal(mapped.state.projects.includes('内部项目名'), false, `${provider} 不得为已有映射重复创建项目`)
    assert.equal(mapped.state.actions.some((action) => action.startsWith('move:') || action.startsWith('create:')), false)

    const savedConversationUrl = mapped.round.answers[provider].url
    assert.ok(savedConversationUrl.includes(mappedPath), `${provider} 必须保存完整会话路径`)
    if (provider === 'chatgpt') assert.match(savedConversationUrl, /\/g\/g-p-[^/]+\/c\/old-mapped/, 'ChatGPT 项目 ID 和会话 ID 必须一起保存')
    await mapped.page.evaluate((home) => {
      history.pushState({}, '', home)
      render()
    }, `${base}${newPath}${query(`${provider}-mapped`, '&projects=外部研究&mapped=外部研究')}`)
    const restored = await workspace.evaluate(async ({ provider, projectName }) => chrome.runtime.sendMessage({
      type: 'AIBS_OPEN_TAB', topicId: `project-sync-${provider}-${provider}-mapped`, agentId: provider, projectName, conversationTitle: 'old-mapped',
    }), { provider, projectName: '内部项目名' })
    assert.equal(restored.ok, true, JSON.stringify(restored))
    assert.equal(restored.conversationRestored, true)
    assert.equal(restored.titleFallback, false, '有会话 URL 时不得退化为同名搜索')
    assert.ok(restored.url.includes(mappedPath), `${provider} 重开后必须回到完整会话 URL`)
    await mapped.page.waitForFunction((path) => location.pathname.includes(path), mappedPath)
    await mapped.page.close()

    const failed = await askScenario(provider, `${provider}-failed`, `${base}${newPath}${query(`${provider}-failed`, '&projects=圆桌研究&fail=1')}`)
    assert.equal(failed.round.answers[provider].status, 'error', `${provider} 项目确认失败应报错`)
    assert.match(failed.round.answers[provider].error, /未能确认|停止发送|没有找到/)
    assert.deepEqual(failed.state.prompts, [], `${provider} 项目确认失败绝不能发送`)
    assert.equal(failed.state.actions.includes('fill'), false, `${provider} 项目确认失败不能填写`)
    assert.equal(failed.state.actions.includes('send'), false, `${provider} 项目确认失败不能点击发送`)
    results[provider] = {
      selected: true,
      created: true,
      delayedProjectNotDuplicated: provider !== 'chatgpt' || Boolean(delayed),
      movedAndVerified: true,
      mappedPreserved: true,
      fullConversationUrlRestored: true,
      projectScopedChatGptUrl: provider !== 'chatgpt' || /\/g\/g-p-[^/]+\/c\/old-mapped/.test(savedConversationUrl),
      failedNeverSent: true,
    }
  }
  console.log(JSON.stringify({ result: 'PASS', providers: results }, null, 2))
} catch (error) {
  if (workspace) await workspace.screenshot({ path: path.join(root, 'test-results', 'provider-project-sync-failure.png'), fullPage: true })
  throw error
} finally {
  await context.close()
}
