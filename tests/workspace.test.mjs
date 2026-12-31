import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'workspace-chrome-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

function mockSite(kind) {
  const common = '<input type="file" multiple hidden><script>document.querySelector("input[type=file]").addEventListener("change",event=>{window.__uploaded=[...event.target.files].map(file=>file.name)});</script>'
  if (kind === 'deepseek') return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock D</title></head><body><main id="c"></main><textarea placeholder="Message DeepSeek"></textarea><div role="button" class="ds-button ds-button--primary ds-button--filled ds-button--circle ds-button--disabled"></div>${common}<script>
const i=document.querySelector('textarea'),s=document.querySelector('[role=button]');i.addEventListener('input',()=>s.classList.toggle('ds-button--disabled',!i.value));s.addEventListener('click',()=>{if(s.classList.contains('ds-button--disabled'))return;const p=i.value;window.__prompts=window.__prompts||[];window.__prompts.push(p);i.value='';s.classList.add('ds-button--disabled');const a=document.createElement('div');a.className='ds-markdown';document.querySelector('#c').append(a);const vote=p.includes('【表决格式】'),moderation=p.includes('【记录人纪要任务】');setTimeout(()=>s.classList.remove('ds-button--disabled'),100);setTimeout(()=>a.innerHTML=vote?'<h3>表决：赞成</h3><p>理由：D 独立判断，收益大于风险。</p>':moderation?'<h2>研究目标与当前问题</h2><p>验证关键方案。</p><h2>用户确认与裁决</h2><p>暂无。</p><h2>各方关键立场与依据</h2><p>D/K/G 保留各自理由。</p><h2>共识与核心分歧</h2><p>各方同意先验证，对优先指标仍有分歧。</p><h2>下一步与所需证据</h2><p>下一轮只讨论验证指标。</p>':'<h3>DeepSeek 独立回答</h3><p>'+p+'</p>',300);setTimeout(()=>s.classList.add('ds-button--disabled'),800)});
</script></body></html>`
  if (kind === 'kimi') return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock K</title></head><body><main id="c"></main><button data-testid="project-selector-trigger">我的项目</button><div id="project-menu"></div><div class="chat-input-editor" role="textbox" contenteditable="true"></div><div class="send-button-container disabled"></div>${common}<script>
const projectTrigger=document.querySelector('[data-testid=project-selector-trigger]'),projectMenu=document.querySelector('#project-menu');projectTrigger.addEventListener('click',()=>{projectMenu.replaceChildren();for(const name of ['我的项目','调度系统研究']){const option=document.createElement('div');option.setAttribute('role','menuitem');option.textContent=name;option.addEventListener('click',()=>{projectTrigger.textContent=name;projectMenu.replaceChildren()});projectMenu.append(option)}});
const i=document.querySelector('.chat-input-editor'),s=document.querySelector('.send-button-container');i.addEventListener('input',()=>s.classList.toggle('disabled',!i.innerText.trim()));s.addEventListener('click',()=>{if(s.classList.contains('disabled')||s.classList.contains('stop'))return;const p=i.innerText;window.__prompts=window.__prompts||[];window.__prompts.push(p);i.innerText='';const a=document.createElement('div');a.className='markdown-container';document.querySelector('#c').append(a);s.classList.add('disabled','stop');const vote=p.includes('【表决格式】'),moderation=p.includes('【记录人纪要任务】');setTimeout(()=>a.innerHTML=vote?'<h3>表决：反对</h3><p>理由：K 独立判断，验证条件仍不充分。</p>':moderation?'<h2>研究目标与当前问题</h2><p>验证关键方案。</p><h2>用户确认与裁决</h2><p>暂无。</p><h2>各方关键立场与依据</h2><p>D/K/G 保留各自理由。</p><h2>共识与核心分歧</h2><p>各方同意先验证，对优先指标仍有分歧。</p><h2>下一步与所需证据</h2><p>下一轮只讨论验证指标。</p>':'<h3>Kimi 独立回答</h3><p>'+p+'</p>',300);setTimeout(()=>s.classList.remove('stop'),p.includes('独立更新测试')?4000:800)});
</script></body></html>`
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Mock G</title></head><body><main id="c"></main><textarea class="ITIRGe"></textarea><button data-xid="input-plate-send-button" aria-label="发送" disabled></button><button aria-label="停止" hidden></button>${common}<script>
const i=document.querySelector('textarea'),s=document.querySelector('[data-xid=input-plate-send-button]'),stop=document.querySelector('[aria-label=停止]');i.addEventListener('input',()=>s.disabled=!i.value);s.addEventListener('click',()=>{if(s.disabled)return;const p=i.value;window.__prompts=window.__prompts||[];window.__prompts.push(p);i.value='';s.disabled=true;stop.hidden=false;const a=document.createElement('div');a.className='mZJni';a.setAttribute('jsname','KFl8ub');const w=document.createElement('div');w.className='pWvJNd';w.append(a);const turn=document.createElement('div');turn.className='CKgc1d';turn.dataset.scopeId='turn';turn.append(w);document.querySelector('#c').append(turn);const vote=p.includes('【表决格式】'),moderation=p.includes('【记录人纪要任务】');setTimeout(()=>a.innerHTML=vote?'<h3>表决：赞成</h3><p>理由：G 独立判断，建议先小范围采用。</p>':moderation?'<h2>研究目标与当前问题</h2><p>验证关键方案。</p><h2>用户确认与裁决</h2><p>暂无。</p><h2>各方关键立场与依据</h2><p>D/K/G 保留各自理由。</p><h2>共识与核心分歧</h2><p>各方同意先验证，对优先指标仍有分歧。</p><h2>下一步与所需证据</h2><p>下一轮只讨论验证指标。</p>':'<h3>Google AI 独立回答</h3><p>'+p+'</p>',300);setTimeout(()=>{stop.hidden=true},800)});
</script></body></html>`
}

async function readLocalWorkspace(page) {
  return page.evaluate(async () => {
    const topicId = localStorage.getItem('aibs-active-topic')
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction(['topics', 'events'], 'readonly')
    const topicRequest = tx.objectStore('topics').get(topicId)
    const eventsRequest = tx.objectStore('events').index('by-topic').getAll(topicId)
    const [topic, events] = await Promise.all([
      new Promise((resolve, reject) => { topicRequest.onsuccess = () => resolve(topicRequest.result); topicRequest.onerror = () => reject(topicRequest.error) }),
      new Promise((resolve, reject) => { eventsRequest.onsuccess = () => resolve(eventsRequest.result); eventsRequest.onerror = () => reject(eventsRequest.error) }),
    ])
    db.close()
    return { topic, events: events.sort((a, b) => a.seq - b.seq) }
  })
}

function hostPages(context, host) {
  return context.pages().filter((candidate) => {
    try { return new URL(candidate.url()).hostname === host } catch { return false }
  })
}

function latestHostPage(context, host) {
  return hostPages(context, host)[0]
}

function recorderHostPage(context, host) {
  return hostPages(context, host).at(-1)
}

async function hostPageWithPrompt(context, host, promptPart) {
  for (const candidate of hostPages(context, host)) {
    const matched = await candidate.evaluate((part) => (window.__prompts || []).some((prompt) => prompt.includes(part)), promptPart)
    if (matched) return candidate
  }
  throw new Error(`没有找到 ${host} 中包含“${promptPart}”的主席位标签页`)
}

async function waitForHostPage(context, host, timeout = 20000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const existing = latestHostPage(context, host)
    if (existing) return existing
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return undefined
}

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 960 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})
const errors = []
try {
  for (const [pattern, kind] of [['https://chat.deepseek.com/**', 'deepseek'], ['https://www.kimi.com/**', 'kimi'], ['https://www.google.com/**', 'google']]) {
    await context.route(pattern, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: mockSite(kind) }))
  }
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()
  assert.equal(await page.title(), 'AI头脑风暴工作台')
  assert.equal(await page.locator('.brand-block strong').innerText(), 'AI头脑风暴')
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light')
  assert.match(await page.locator('.brand-block img').getAttribute('src'), /aibs-logo-light\.svg$/)
  assert.ok(await page.locator('.brand-block img').evaluate((image) => image.complete && image.naturalWidth > 0))
  assert.match(await page.locator('.workspace-empty img').getAttribute('src'), /aibs-logo-light\.svg$/)
  assert.equal(await page.locator('.app-shell').evaluate((element) => getComputedStyle(element).borderRadius), '0px')
  assert.equal(await page.locator('.mode-switch-button').count(), 2)
  assert.equal(await page.getByRole('button', { name: '切换到各抒己见模式', exact: true }).getAttribute('aria-pressed'), 'true')
  assert.equal(await page.getByRole('button', { name: '整理讨论' }).count(), 0)
  assert.equal(await page.getByText('主席位', { exact: true }).count(), 0)
  assert.equal(await page.getByLabel('向所选 AI 席位提问').count(), 1)
  assert.ok(await page.locator('.seat-avatar img').evaluateAll((images) => images.every((image) => image.complete && image.naturalWidth > 0)))
  assert.deepEqual(await page.locator('.seat-button').evaluateAll((buttons) => buttons.map((button) => button.dataset.agent)), ['deepseek', 'kimi', 'doubao', 'qwen', 'yuanbao', 'chatgpt', 'claude', 'google', 'gemini'])
  assert.deepEqual(await page.locator('.seat-button[aria-pressed="true"] .seat-label strong').allTextContents(), ['DeepSeek', 'Kimi'])
  assert.deepEqual(await page.locator('.seat-button[aria-pressed="true"] .seat-label small').allTextContents(), ['A·老弟', 'B·老K'])
  const seatIconFilters = await page.locator('.seat-button').evaluateAll((buttons) => buttons.map((button) => ({
    selected: button.getAttribute('aria-pressed') === 'true',
    filter: getComputedStyle(button.querySelector('.seat-avatar img')).filter,
  })))
  assert.ok(seatIconFilters.every((seat) => seat.selected ? seat.filter === 'none' : seat.filter === 'grayscale(1)'), '未参会席位图标应显示灰色，已参会保持彩色')
  await page.locator('.seat-strip').screenshot({ path: path.join(output, 'seat-grayscale.png') })
  assert.equal(await page.locator('.user-seat').count(), 0, 'I 仅作为内部用户代号保留，不占用 AI 席位栏')
  assert.equal(await page.locator('.conversation-titlebar .mode-switcher').count(), 0, '标题栏不再重复显示模式切换')
  assert.equal(await page.locator('.composer .mode-switcher').count(), 1, '两种工作模式位于输入框内')
  assert.equal(await page.locator('.seat-nickname-button [data-seat-council-icon] circle').count(), 5, '席位设置使用五圈围坐图标')
  assert.equal(await page.locator('.composer-send-button svg.lucide-arrow-up').count(), 1, '发送按钮使用正向上箭头')
  const composerLayout = await page.evaluate(() => {
    const toolbar = document.querySelector('.composer-toolbar')
    const tools = document.querySelector('.composer-tools')
    const modeSwitcher = document.querySelector('.composer-mode-switcher')
    const debate = document.querySelector('[data-stage="debate"]')
    const participants = document.querySelector('.selected-count')
    const actions = document.querySelector('.composer-actions')
    const attachment = document.querySelector('.composer-attachment-button')
    const send = document.querySelector('.composer-send-button')
    const attachmentRect = attachment.getBoundingClientRect()
    const sendRect = send.getBoundingClientRect()
    const debateRect = debate.getBoundingClientRect()
    const participantsRect = participants.getBoundingClientRect()
    const actionRadii = [...actions.querySelectorAll('.icon-button, .composer-send-button')].map((button) => {
      const rect = button.getBoundingClientRect()
      return { width: rect.width, height: rect.height, radius: getComputedStyle(button).borderTopLeftRadius }
    })
    return {
      attachmentBeforeSend: Boolean(attachment.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING),
      sendIsLastAction: actions.lastElementChild === send,
      attachmentLeftOfSend: attachmentRect.right <= sendRect.left,
      attachmentSendGap: sendRect.left - attachmentRect.right,
      noHorizontalOverflow: toolbar.scrollWidth <= toolbar.clientWidth + 1,
      modeContainerBorder: getComputedStyle(modeSwitcher).borderTopWidth,
      participantsFollowModes: modeSwitcher.nextElementSibling === participants && participants.parentElement === tools,
      participantsRightOfDebate: participantsRect.left >= debateRect.right,
      participantsVerticallyAligned: Math.abs((participantsRect.top + participantsRect.bottom) / 2 - (debateRect.top + debateRect.bottom) / 2) < 2,
      participantsOutsideActions: !actions.contains(participants),
      actionRadii,
      actionButtonsCircular: actionRadii.every(({ width, height, radius }) => Math.abs(width - height) < 1 && (radius === '50%' || Math.abs(parseFloat(radius) - width / 2) < 1)),
    }
  })
  assert.ok(composerLayout.attachmentBeforeSend)
  assert.ok(composerLayout.sendIsLastAction)
  assert.ok(composerLayout.attachmentLeftOfSend)
  assert.ok(composerLayout.attachmentSendGap >= 0 && composerLayout.attachmentSendGap <= 12, '附件紧邻发送图标')
  assert.ok(composerLayout.noHorizontalOverflow)
  assert.equal(composerLayout.modeContainerBorder, '0px', '输入区模式切换没有外层容器边框')
  assert.ok(composerLayout.participantsFollowModes, '参会人数紧跟两个模式')
  assert.ok(composerLayout.participantsRightOfDebate, '参会人数位于自由辩论右侧')
  assert.ok(composerLayout.participantsVerticallyAligned, '参会人数与自由辩论垂直对齐')
  assert.ok(composerLayout.participantsOutsideActions, '参会人数不再占用右下操作区')
  assert.ok(composerLayout.actionButtonsCircular, `语音、附件和发送按钮都是圆形：${JSON.stringify(composerLayout.actionRadii)}`)
  await page.locator('.seat-nickname-button').screenshot({ path: path.join(output, 'seat-council-icon.png') })
  await page.locator('.composer').screenshot({ path: path.join(output, 'composer-layout.png') })

  await page.getByRole('button', { name: '新话题', exact: true }).click()
  await page.getByLabel('话题所属项目').selectOption('__new__')
  await page.getByLabel('新话题的项目名称').fill('调度系统研究')
  await page.getByRole('button', { name: '创建话题', exact: true }).click()
  await page.locator('.project-group').filter({ hasText: '调度系统研究' }).waitFor()
  assert.equal(await page.locator('.project-group').count(), 2)
  await page.locator('.seat-button').filter({ hasText: 'Google AI' }).click()

  await page.getByRole('button', { name: '收起话题栏', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.brand-zone').getBoundingClientRect().width === 52)
  assert.equal(await page.locator('.brand-block').evaluate((element) => element.tagName), 'BUTTON')
  assert.equal(await page.locator('.topbar .sidebar-collapse-button').count(), 0)
  const hasDiscussion = await page.locator('.conversation-content-layout.is-empty').count() === 0
  if (hasDiscussion) {
    assert.equal(await page.locator('.content-outline').evaluate((element) => element.getBoundingClientRect().width), 24)
    const outlineGeometry = await page.evaluate(() => {
      const layout = document.querySelector('.conversation-content-layout')
      const outline = document.querySelector('.content-outline')
      const layoutRect = layout.getBoundingClientRect()
      return {
        outlineOffset: outline.getBoundingClientRect().left - layoutRect.left,
        outlineCenter: outline.getBoundingClientRect().left + outline.getBoundingClientRect().width / 2,
        marginLeft: parseFloat(getComputedStyle(outline).marginLeft),
        marginRight: parseFloat(getComputedStyle(outline).marginRight),
        iconCenters: ['.outline-navigation-button:not(.outline-bottom-button) > svg', '.outline-bottom-button > svg'].map((selector) => {
          const rect = document.querySelector(selector).getBoundingClientRect()
          return rect.left + rect.width / 2
        }),
      }
    })
    assert.equal(outlineGeometry.outlineOffset, 4)
    assert.equal(outlineGeometry.marginLeft, 4)
    assert.equal(outlineGeometry.marginRight, 4)
    assert.ok(outlineGeometry.iconCenters.every((center) => Math.abs(center - outlineGeometry.outlineCenter) < 0.01))
    const discussionLeft = await page.locator('.discussion-content').evaluate((element) => element.getBoundingClientRect().left)
    await page.locator('.outline-navigation-button:not(.outline-bottom-button)').focus()
    await page.waitForFunction(() => Math.abs(document.querySelector('.content-outline').getBoundingClientRect().width - 220) < 1)
    assert.equal(await page.locator('.discussion-content').evaluate((element) => element.getBoundingClientRect().left), discussionLeft)
  }
  await page.locator('.conversation-titlebar').hover()
  await page.getByRole('button', { name: '展开话题栏', exact: true }).click()

  await page.evaluate(async () => {
    const topicId = localStorage.getItem('aibs-active-topic')
    for (const agentId of ['deepseek', 'kimi', 'google']) {
      await chrome.runtime.sendMessage({ type: 'AIBS_OPEN_TAB', topicId, agentId })
    }
  })
  for (const [host, kind, target] of [['chat.deepseek.com', 'deepseek', 'https://chat.deepseek.com/'], ['www.kimi.com', 'kimi', 'https://www.kimi.com/'], ['www.google.com', 'google', 'https://www.google.com/search?udm=50']]) {
    const mockPage = await waitForHostPage(context, host)
    assert.ok(mockPage, `没有找到 ${host} 标签页`)
    await mockPage.route(`https://${host}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: mockSite(kind) }))
    await mockPage.goto(target)
  }
  context.on('page', (candidate) => {
    void (async () => {
      let kind = ''
      let target = ''
      try {
        const host = new URL(candidate.url()).hostname
        if (host === 'chat.deepseek.com') { kind = 'deepseek'; target = 'https://chat.deepseek.com/' }
        if (host === 'www.kimi.com') { kind = 'kimi'; target = 'https://www.kimi.com/' }
        if (host === 'www.google.com') { kind = 'google'; target = 'https://www.google.com/search?udm=50' }
      } catch { return }
      if (!kind) return
      await candidate.route(`https://${new URL(target).hostname}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: mockSite(kind) }))
      await candidate.goto(target).catch(() => {})
    })()
  })

  const firstPrompt = '请给出调度研究路线。'
  await page.getByLabel('向所选 AI 席位提问').fill(firstPrompt)
  await page.getByLabel('添加本地附件').setInputFiles({ name: '调度约束.md', mimeType: 'text/markdown', buffer: Buffer.from('# 约束') })
  await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).click()
  assert.equal(await page.getByLabel('向所选 AI 席位提问').inputValue(), firstPrompt)
  assert.match(await page.locator('.attachment-list').innerText(), /调度约束\.md/)
  await page.getByRole('button', { name: '切换到各抒己见模式', exact: true }).click()
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.answer-status.done').length === 3, null, { timeout: 30000 })
  assert.equal(await page.locator('.answers-grid.debate-stream').count(), 0)
  assert.equal(await page.locator('.round-attachments').innerText(), '调度约束.md')
  assert.equal(hostPages(context, 'www.google.com').length, 1, '自动检测、手动检测与发问不得重复打开同一席位')
  for (const host of ['chat.deepseek.com', 'www.kimi.com', 'www.google.com']) {
    const uploaded = await latestHostPage(context, host).evaluate(() => window.__uploaded)
    if (!uploaded) console.log('附件调试：', host, await Promise.all(hostPages(context, host).map(async (candidate) => ({ url: candidate.url(), uploaded: await candidate.evaluate(() => window.__uploaded || null), prompts: await candidate.evaluate(() => window.__prompts || []) }))))
    assert.deepEqual(uploaded, ['调度约束.md'])
  }

  await page.getByLabel('向所选 AI 席位提问').fill('@A 继续细化你的方案。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.discussion-round').last().locator('.answer-status.done').waitFor({ timeout: 30000 })
  const dPage = latestHostPage(context, 'chat.deepseek.com')
  const kPage = latestHostPage(context, 'www.kimi.com')
  const gPage = latestHostPage(context, 'www.google.com')
  assert.equal((await dPage.evaluate(() => window.__prompts)).length, 2, '主席位标签页只保留两轮提问，记录人使用独立后台标签页')
  const dThinkPrompts = (await dPage.evaluate(() => window.__prompts)).filter((prompt) => !prompt.includes('【记录人纪要任务】'))
  const dFollowup = dThinkPrompts[1]
  assert.equal(dFollowup, '【I（用户）的本轮问题】\n@A 继续细化你的方案。', '连续独立追问只发送本轮问题')
  assert.doesNotMatch(dFollowup, /DeepSeek 独立回答|Kimi 独立回答|Google AI 独立回答|【席位代号】|【研究目标】/)
  assert.equal((await kPage.evaluate(() => window.__prompts)).length, 1)
  assert.equal((await gPage.evaluate(() => window.__prompts)).length, 1)

  await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).click()
  await page.getByLabel('向所选 AI 席位提问').fill('@C 你看下他们两的方案，发表你的看法。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.discussion-round').length === 3, null, { timeout: 30000 })
  const debateRound = page.locator('.discussion-round').last()
  await debateRound.locator('.answer-status.done').waitFor({ timeout: 30000 })
  await debateRound.locator('.moderation-summary').waitFor({ timeout: 30000 })
  assert.equal(await page.locator('.discussion-round').count(), 3)
  assert.equal(await debateRound.locator('.answer-card').count(), 1)
  assert.equal(await debateRound.locator('.answers-grid.debate-stream').count(), 1)
  assert.equal(await debateRound.locator('.answers-grid').evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length), 1)
  assert.equal(await page.locator('.moderation-summary').count(), 3, '两次各抒己见和本轮单席辩论都必须由记录人更新纪要')
  await debateRound.getByText('记录人 老弟 · 会议纪要', { exact: true }).waitFor()
  const gDebatePrompts = await gPage.evaluate(() => window.__prompts)
  assert.match(gDebatePrompts[1], /记录人 `A·老弟`的共享纪要 v[12]/, '后台整理不阻塞发送，使用提问时已经就绪的最新纪要')
  assert.match(gDebatePrompts[1], /研究目标与当前问题/)
  assert.doesNotMatch(gDebatePrompts[1], /【共享上下文要点】|Kimi 独立回答|【指代提示】/)
  assert.equal((await dPage.evaluate(() => window.__prompts)).length, 2, '两次独立提问保留在主席位，三次纪要均在独立后台标签页')
  const firstDebateStored = await readLocalWorkspace(page)
  assert.equal(firstDebateStored.topic.contextBrief.authorId, 'deepseek')
  assert.equal(firstDebateStored.topic.contextBrief.version, 3)
  await page.screenshot({ path: path.join(output, 'workspace-debate.png') })

  await page.getByLabel('向所选 AI 席位提问').fill('请各方回应 G 的质疑。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.discussion-round').length === 4 && document.querySelectorAll('.answer-status.done').length === 8, null, { timeout: 30000 })
  assert.equal(await page.locator('.discussion-round').nth(3).locator('.answer-card').count(), 3)
  const moderatedRound = page.locator('.discussion-round').nth(3)
  await moderatedRound.locator('.moderation-summary').waitFor({ timeout: 30000 })
  assert.equal(await moderatedRound.locator('.moderation-content h2').count(), 5)
  assert.match(await moderatedRound.locator('.moderation-content').innerText(), /研究目标与当前问题[\s\S]*用户确认与裁决[\s\S]*各方关键立场与依据[\s\S]*共识与核心分歧[\s\S]*下一步与所需证据/)
  const recorderPrompts = await recorderHostPage(context, 'chat.deepseek.com').evaluate(() => window.__prompts)
  const hostPrompt = recorderPrompts[recorderPrompts.length - 1]
  assert.match(hostPrompt, /【记录人纪要任务】/)
  assert.match(hostPrompt, /Kimi 独立回答/)
  assert.match(hostPrompt, /Google AI 独立回答/)
  assert.match(hostPrompt, /不得替【I】（用户）决定/)
  await moderatedRound.getByText('记录人 老弟 · 会议纪要', { exact: true }).waitFor()

  async function voteIssueFromCommand(question) {
    await page.getByRole('button', { name: '待裁决问题', exact: true }).click()
    const minutesPanel = page.locator('.topic-issues-sheet')
    await minutesPanel.getByRole('button', { name: '添加问题', exact: true }).click()
    const issueNumber = await minutesPanel.locator('.minutes-issue').count()
    await minutesPanel.getByLabel(`问题 ${issueNumber} 标题`).fill(question)
    await minutesPanel.getByRole('button', { name: '保存问题', exact: true }).click()
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent === '保存问题' && button.disabled))
    await page.keyboard.press('Escape')
    await minutesPanel.waitFor({ state: 'hidden' })
    await page.getByLabel('向所选 AI 席位提问').fill('/投票表决')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    const picker = page.getByRole('dialog', { name: '选择表决问题', exact: true })
    await picker.locator('.vote-issue-choice').filter({ hasText: question }).click()
    await picker.waitFor({ state: 'hidden' })
  }

  await voteIssueFromCommand('是否采用共享上下文增量方案？')
  const firstVote = page.locator('.discussion-round[data-stage="vote"]').first()
  await firstVote.locator('.vote-choice.yes').first().waitFor({ timeout: 30000 })
  await page.waitForFunction(() => document.querySelectorAll('.discussion-round').length === 5 && document.querySelectorAll('.vote-table tbody tr .vote-choice.yes').length === 2 && document.querySelectorAll('.vote-table tbody tr .vote-choice.no').length === 1, null, { timeout: 30000 })
  assert.match(await firstVote.locator('.vote-totals').innerText(), /赞成 2[\s\S]*反对 1[\s\S]*弃权 0/)
  assert.equal(await firstVote.locator('.vote-table tbody tr').count(), 3)
  const voteAlignment = await page.evaluate(() => {
    const debate = document.querySelector('.answers-grid.debate-stream').getBoundingClientRect()
    const vote = document.querySelector('.vote-board').getBoundingClientRect()
    return { debateLeft: debate.left, debateRight: debate.right, voteLeft: vote.left, voteRight: vote.right }
  })
  assert.equal(voteAlignment.voteLeft, voteAlignment.debateLeft, '投票区左侧留白应与辩论区一致')
  assert.equal(voteAlignment.voteRight, voteAlignment.debateRight, '投票区右侧留白应与辩论区一致')
  for (const host of ['chat.deepseek.com', 'www.kimi.com', 'www.google.com']) {
    const prompts = await latestHostPage(context, host).evaluate(() => window.__prompts)
    const latestVotePrompt = prompts.filter((prompt) => prompt.includes('【表决格式】')).at(-1)
    assert.match(latestVotePrompt, /【表决格式】/)
    assert.match(latestVotePrompt, /【记录人 `A·老弟`的共享纪要 v4】/, '投票使用本轮回答后由记录人更新的完整纪要')
    assert.doesNotMatch(latestVotePrompt, /【共享纪要引用】/)
  }
  await firstVote.getByLabel(/我的裁决/).selectOption('revise')
  await firstVote.getByLabel(/裁决说明/).fill('修改后采纳：保留增量同步，但先验证长上下文丢失率。')
  await firstVote.getByRole('button', { name: '保存裁决与成果', exact: true }).click()
  await firstVote.getByText(/已裁决 · /).waitFor()
  const outcomeEditor = firstVote.getByLabel(/最终成果/)
  assert.match(await outcomeEditor.inputValue(), /修改后采纳/)
  assert.match(await outcomeEditor.inputValue(), /赞成：2/)
  assert.match(await outcomeEditor.inputValue(), /反对：1/)
  assert.match(await outcomeEditor.inputValue(), /少数意见/)
  await outcomeEditor.fill(`${await outcomeEditor.inputValue()}\n\n## 人工补充\n已确认进入小范围验证。`)
  await firstVote.getByRole('button', { name: '保存成果', exact: true }).click()
  const downloadPromise = page.waitForEvent('download')
  await firstVote.getByRole('button', { name: '导出 MD', exact: true }).click()
  const download = await downloadPromise
  const conclusionPath = path.join(output, 'workspace-conclusion.md')
  await download.saveAs(conclusionPath)
  const exported = await fs.readFile(conclusionPath, 'utf8')
  assert.match(exported, /项目：调度系统研究/)
  for (const heading of ['## 各抒己见｜', '## 自由辩论｜', '## 投票表决｜']) assert.ok(exported.includes(heading))
  assert.match(exported, /修改后采纳：保留增量同步/)
  assert.match(exported, /记录人【A】纪要/)
  assert.match(exported, /下一轮只讨论验证指标/)
  assert.match(exported, /## 人工补充\n已确认进入小范围验证。/)
  await page.screenshot({ path: path.join(output, 'workspace-vote-verdict.png') })

  const promptCountsBeforeSecondVote = {}
  for (const host of ['chat.deepseek.com', 'www.kimi.com', 'www.google.com']) promptCountsBeforeSecondVote[host] = (await latestHostPage(context, host).evaluate(() => window.__prompts)).length
  await voteIssueFromCommand('是否进入小范围验证？')
  await page.waitForFunction(() => document.querySelectorAll('.discussion-round').length === 6 && document.querySelectorAll('.discussion-round:last-child .vote-choice.yes').length === 2, null, { timeout: 30000 })
  await page.locator('.discussion-round').last().locator('.moderation-summary').waitFor({ timeout: 30000 })
  for (const host of ['chat.deepseek.com', 'www.kimi.com', 'www.google.com']) {
    const prompts = await latestHostPage(context, host).evaluate(() => window.__prompts)
    const latestPrompt = prompts.filter((prompt) => prompt.includes('【表决格式】')).at(-1)
    const expectedAdded = 1
    assert.equal(prompts.length, promptCountsBeforeSecondVote[host] + expectedAdded)
    assert.match(latestPrompt, /【记录人 `A·老弟`的共享纪要 v5】|沿用本对话此前的记录人 `A·老弟`纪要 v4/, '投票不等待后台纪要，使用发送时已就绪的版本；同一版本只发引用')
    assert.match(latestPrompt, /\n\n【I（用户）的本轮表决项】\n是否进入小范围验证？/)
    assert.doesNotMatch(latestPrompt, /^## 【|^\*\*|^> /m)
    assert.doesNotMatch(latestPrompt, /是否采用共享上下文增量方案？|D 独立判断，收益大于风险|K 独立判断，验证条件仍不充分|G 独立判断，建议先小范围采用/)
  }

  await page.reload()
  await page.locator('.vote-table').first().waitFor()
  assert.equal(await page.locator('.discussion-round').count(), 6)
  assert.equal(await page.locator('.discussion-round[data-stage="think"]').count(), 2)
  assert.equal(await page.locator('.discussion-round[data-stage="debate"]').count(), 2)
  assert.equal(await page.locator('.discussion-round[data-stage="vote"]').count(), 2)
  assert.equal(await page.locator('.moderation-summary').count(), 6)
  assert.equal(await page.locator('.moderation-content').first().locator('h2').count(), 5)
  assert.equal(await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).getAttribute('aria-pressed'), 'true')
  assert.ok((await firstVote.getByLabel(/最终成果/).inputValue()).includes('已确认进入小范围验证。'))
  await page.setViewportSize({ width: 1440, height: 600 })
  const scrollBeforeSwitch = await page.locator('.conversation-scroll').evaluate((element) => {
    element.style.scrollBehavior = 'auto'
    element.scrollTop = 320
    return element.scrollTop
  })
  assert.ok(scrollBeforeSwitch > 0)
  await page.getByRole('button', { name: '切换到各抒己见模式', exact: true }).click()
  assert.equal(await page.locator('.discussion-round').count(), 6)
  assert.equal(await page.locator('.conversation-scroll').evaluate((element) => element.scrollTop), scrollBeforeSwitch)
  assert.equal(await page.locator('.discussion-round[data-stage="vote"]').count(), 2)
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.getByRole('button', { name: '切换为暗黑模式', exact: true }).click()
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark')
  assert.match(await page.locator('.brand-block img').getAttribute('src'), /aibs-logo-dark\.svg$/)
  await page.waitForFunction(() => {
    const image = document.querySelector('.brand-block img')
    return image?.complete && image.naturalWidth > 0
  })
  await page.getByRole('button', { name: '切换为明亮模式', exact: true }).click()
  assert.match(await page.locator('.brand-block img').getAttribute('src'), /aibs-logo-light\.svg$/)

  // A late joiner receives D/K originals only after entering shared debate mode.
  await page.getByRole('button', { name: '新话题', exact: true }).click()
  await page.getByRole('button', { name: '创建话题', exact: true }).click()
  await page.getByText('从一个值得想清楚的问题开始').waitFor()
  const lateFirstPrompt = 'D/K 先独立评估上下文增量方案。'
  await page.getByLabel('向所选 AI 席位提问').fill(lateFirstPrompt)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.answer-status.done').length === 2, null, { timeout: 30000 })
  await page.locator('.discussion-round').first().locator('.moderation-summary').waitFor({ timeout: 30000 })
  const lateD = await hostPageWithPrompt(context, 'chat.deepseek.com', lateFirstPrompt)
  const lateK = await hostPageWithPrompt(context, 'www.kimi.com', lateFirstPrompt)
  for (const latePage of [lateD, lateK]) {
    const prompts = (await latePage.evaluate(() => window.__prompts)).filter((prompt) => !prompt.includes('【记录人纪要任务】'))
    assert.equal(prompts.length, 1)
    assert.match(prompts[0], /【I（用户）的本轮问题】\nD\/K 先独立评估上下文增量方案。/)
  }
  await page.locator('.seat-button').filter({ hasText: 'Google AI' }).click()
  await page.locator('.seat-button').filter({ hasText: '豆包' }).click()
  await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).click()
  const lateQuestion = '@C 请评价 D/K 的上下文增量方案。'
  await page.getByLabel('向所选 AI 席位提问').fill(lateQuestion)
  assert.match(await page.getByLabel('发送前上下文预览').innerText(), /C｜记录人纪要 v1＋本轮问题/)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.discussion-round').length === 2, null, { timeout: 30000 })
  const lateRound = page.locator('.discussion-round').last()
  await lateRound.locator('.answer-card[data-agent="google"] .answer-status.done').waitFor({ timeout: 30000 })
  await lateRound.locator('.moderation-summary').waitFor({ timeout: 30000 })
  assert.equal(await page.locator('.discussion-round').count(), 2)
  assert.equal(await lateRound.locator('.answer-card').count(), 1)
  assert.deepEqual(await lateRound.locator('.answers-grid > *').evaluateAll((slots) => slots.map((slot) => slot.dataset.agent)), ['deepseek', 'kimi', 'google', 'doubao'])
  assert.equal(await lateRound.locator('.answer-seat-placeholder').count(), 3)
  const lateG = await hostPageWithPrompt(context, 'www.google.com', lateQuestion)
  const gSnapshot = await lateG.evaluate(() => window.__prompts)
  assert.equal(gSnapshot.length, 1)
  assert.match(gSnapshot[0], /记录人 `A·老弟`的共享纪要 v1/)
  assert.match(gSnapshot[0], /研究目标与当前问题/)
  assert.doesNotMatch(gSnapshot[0], /DeepSeek 独立回答|Kimi 独立回答|【共享上下文要点】/)
  assert.match(gSnapshot[0], /【席位与职责】\n【I】=我（用户）/)
  assert.equal((await lateD.evaluate(() => window.__prompts)).length, 1, '记录人首次建立并更新纪要均在独立后台标签页')
  assert.equal((await lateK.evaluate(() => window.__prompts)).length, 1)
  let stored = await readLocalWorkspace(page)
  assert.equal(stored.events.length, 7)
  assert.deepEqual(stored.events.map((event) => event.seq), [1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(stored.events.filter((event) => event.actorType === 'agent' && event.kind === 'answer').map((event) => event.seatCode), ['A', 'B', 'C'])
  assert.equal(stored.topic.deliveries.google.lastEventSeq, 5)
  assert.equal(stored.topic.deliveries.google.mode, 'debate')

  await page.getByLabel('向所选 AI 席位提问').fill('@C 继续补充验证指标。')
  assert.match(await page.getByLabel('发送前上下文预览').innerText(), /C｜记录人纪要 v2＋本轮问题/)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.discussion-round').last().locator('.answer-status.done').waitFor({ timeout: 30000 })
  await page.locator('.discussion-round').last().locator('.moderation-summary').waitFor({ timeout: 30000 })
  assert.equal(await page.locator('.discussion-round').count(), 3)
  const gIncremental = await lateG.evaluate(() => window.__prompts)
  assert.equal(gIncremental.length, 2)
  assert.match(gIncremental[1], /记录人 `A·老弟`的共享纪要 v2/)
  assert.doesNotMatch(gIncremental[1], /DeepSeek 独立回答|Kimi 独立回答|自你上次成功接收后的新增讨论|【共享上下文要点】/)
  const beforeReload = await readLocalWorkspace(page)
  assert.equal(beforeReload.events.length, 10)
  await page.reload()
  await page.locator('.answer-status.done').first().waitFor()
  const afterReload = await readLocalWorkspace(page)
  assert.equal(afterReload.events.length, beforeReload.events.length)
  assert.deepEqual(afterReload.events.map((event) => event.id), beforeReload.events.map((event) => event.id))

  // Legacy five-stage data remains readable and is normalized without being cleared.
  await page.evaluate(async () => {
    const topicId = localStorage.getItem('aibs-active-topic')
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const legacy = {
      id: 'legacy-summary-topic', projectId: 'project-default', title: '旧版总结兼容', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      selectedAgentIds: ['deepseek'], activeStage: 'summary', deliveries: {},
      rounds: [{ id: 'legacy-round', prompt: '旧版问题', createdAt: new Date().toISOString(), stage: 'summary', answers: {}, conclusion: { chairmanId: 'deepseek', markdown: '# 旧版成果\n保留这份历史结论。', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } }],
    }
    await new Promise((resolve, reject) => {
      const request = db.transaction('topics', 'readwrite').objectStore('topics').put(legacy)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
    })
    db.close()
    localStorage.setItem('aibs-active-topic', 'legacy-summary-topic')
    localStorage.setItem('aibs-active-project', 'project-default')
    window.__previousTopicId = topicId
  })
  await page.reload()
  await page.getByLabel('第 1 轮最终成果').waitFor()
  assert.equal(await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).getAttribute('aria-pressed'), 'true')
  assert.match(await page.getByLabel('第 1 轮最终成果').inputValue(), /保留这份历史结论。/)

  await page.getByRole('button', { name: '新话题', exact: true }).click()
  await page.getByRole('button', { name: '创建话题', exact: true }).click()
  await page.getByText('从一个值得想清楚的问题开始').waitFor()
  const installContextStubs = () => page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    window.__contextAsks = []
    window.__contextSyntheses = []
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_SYNTHESIZE') {
        window.__contextSyntheses.push(message)
        return Promise.resolve({
          ok: true,
          round: {
            id: `chief-${window.__contextSyntheses.length}`, prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
            answers: { [message.chairmanId]: { status: 'done', text: '## 研究目标与当前问题\n记录人亲笔纪要。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n仅保留已核实立场。\n\n## 共识与核心分歧\n暂无。\n\n## 下一步与所需证据\n继续验证。', html: '<p>记录人亲笔纪要</p>', error: '', url: '' } },
          },
        })
      }
      if (message.type !== 'AIBS_ASK') return original(message)
      window.__contextAsks.push(message)
      return Promise.resolve({
        ok: true,
        round: {
          id: `stub-${window.__contextAsks.length}`, prompt: message.prompt, createdAt: new Date().toISOString(), attachments: [],
          answers: Object.fromEntries(message.agentIds.map((agentId) => [agentId, { status: 'done', text: `${agentId} 的独立观点`, html: `<p>${agentId} 的独立观点</p>`, error: '', url: '' }])),
        },
      })
    }
  })
  await installContextStubs()

  const lateJoinQuestion = 'AI + 中医是否有商业化的可能？'
  await page.getByLabel('向所选 AI 席位提问').fill(lateJoinQuestion)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.discussion-round').last().locator('.answer-status.done').first().waitFor({ timeout: 15000 })
  await page.waitForFunction(() => !document.querySelector('textarea[aria-label="向所选 AI 席位提问"]')?.disabled)
  await page.locator('.seat-button').filter({ hasText: 'Google AI' }).click()
  await page.waitForFunction(() => document.querySelector('.seat-button[data-agent="google"]')?.getAttribute('aria-pressed') === 'true')
  await page.getByLabel('向所选 AI 席位提问').fill('@C 你认为呢？')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.discussion-round').last().locator('.answer-status.done').waitFor({ timeout: 15000 })
  const lateJoinPrompt = await page.evaluate(() => window.__contextAsks.at(-1).promptByAgent.google)
  assert.match(lateJoinPrompt, /本话题与你相关的独立提问/)
  assert.match(lateJoinPrompt, /AI \+ 中医是否有商业化的可能？/)
  assert.match(lateJoinPrompt, /@C 你认为呢？/)
  assert.doesNotMatch(lateJoinPrompt, /deepseek 的独立观点|kimi 的独立观点/)

  const inlineMentionQuestion = '按 @A 的意见集中讨论一下！'
  await page.getByLabel('向所选 AI 席位提问').fill(inlineMentionQuestion)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const inlineMentionRound = page.locator('.discussion-round').last()
  await inlineMentionRound.locator('.answer-status.done').last().waitFor({ timeout: 15000 })
  assert.equal(await inlineMentionRound.locator('.answer-card').count(), 3, '句中 @A 只引用观点，不得把其他参会席位排除')
  const inlineMentionAsk = await page.evaluate(() => window.__contextAsks.at(-1))
  assert.deepEqual(inlineMentionAsk.agentIds, ['deepseek', 'kimi', 'google'])

  await page.getByLabel('向所选 AI 席位提问').fill('@A @B 请继续集中讨论。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const multipleMentionRound = page.locator('.discussion-round').last()
  await multipleMentionRound.locator('.answer-status.done').last().waitFor({ timeout: 15000 })
  assert.equal(await multipleMentionRound.locator('.answer-card').count(), 2)
  const multipleMentionAsk = await page.evaluate(() => window.__contextAsks.at(-1))
  assert.deepEqual(multipleMentionAsk.agentIds, ['deepseek', 'kimi'], '开头的多个 @席位 应共同指定回答人')

  await page.getByLabel('向所选 AI 席位提问').fill('这个问题请单独回答 @A')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const trailingMentionRound = page.locator('.discussion-round').last()
  await trailingMentionRound.locator('.answer-status.done').waitFor({ timeout: 15000 })
  assert.equal(await trailingMentionRound.locator('.answer-card').count(), 1)
  const trailingMentionAsk = await page.evaluate(() => window.__contextAsks.at(-1))
  assert.deepEqual(trailingMentionAsk.agentIds, ['deepseek'], '结尾的独立 @席位 也应指定回答人')

  async function sendStubMention(question, expectedAgents) {
    await page.getByLabel('向所选 AI 席位提问').fill(question)
    await page.getByRole('button', { name: '发送', exact: true }).click()
    const round = page.locator('.discussion-round').last()
    await round.locator('.answer-status.done').last().waitFor({ timeout: 15000 })
    await page.waitForFunction(() => !document.querySelector('textarea[aria-label="向所选 AI 席位提问"]')?.disabled)
    assert.equal(await round.locator('.answer-card').count(), expectedAgents.length)
    const ask = await page.evaluate(() => window.__contextAsks.at(-1))
    assert.deepEqual(ask.agentIds, expectedAgents, question)
    return { round, ask }
  }

  const fullMention = await sendStubMention('@B · 老K 完整昵称路由。', ['kimi'])
  const fullMentionRound = fullMention.round
  const oldNicknameRoundId = await fullMentionRound.getAttribute('id')
  await sendStubMention('`B · 老K` 用 Markdown 席位标记继续。', ['kimi'])

  await page.getByRole('button', { name: '席位与角色', exact: true }).click()
  await page.getByLabel('席位 B 的昵称').fill('新K')
  await page.getByRole('button', { name: '保存席位设置', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const renamed = await readLocalWorkspace(page)
  assert.deepEqual(renamed.topic.seatNicknameHistory.B, ['老K'], '真实改名只追加旧昵称')
  assert.equal(renamed.topic.rounds.find((round) => round.id === oldNicknameRoundId).seatNicknames.kimi, '老K')
  assert.equal(renamed.events.find((event) => event.id === `${oldNicknameRoundId}:kimi`).seatNickname, '老K')
  assert.equal(await page.locator(`#${oldNicknameRoundId} .answer-card[data-agent="kimi"] .compact-seat-code`).innerText(), '老K', '改名不得回写旧卡片')
  assert.match(await page.locator('.seat-button[data-agent="kimi"] .seat-label small').innerText(), /B\s*·新K/)

  // 强制下一次生成完整独立上下文，验证旧事件使用发言时快照而不是当前昵称。
  await page.evaluate(async () => {
    const topicId = localStorage.getItem('aibs-active-topic')
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const store = db.transaction('topics', 'readwrite').objectStore('topics')
    const topic = await new Promise((resolve, reject) => {
      const request = store.get(topicId)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    delete topic.deliveries.kimi
    await new Promise((resolve, reject) => {
      const request = store.put(topic)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
    })
    db.close()
  })
  await page.reload()
  await page.locator(`#${oldNicknameRoundId} .answer-card[data-agent="kimi"]`).waitFor()
  await installContextStubs()
  assert.equal(await page.locator(`#${oldNicknameRoundId} .answer-card[data-agent="kimi"] .compact-seat-code`).innerText(), '老K')

  const historicalMention = await sendStubMention('@B · 老K 改名后仍请原席位继续。', ['kimi'])
  assert.match(historicalMention.ask.promptByAgent.kimi, /历史昵称“老K”仍属于本席位/)
  assert.ok(historicalMention.ask.promptByAgent.kimi.includes('@B · 新K'))
  assert.ok(historicalMention.ask.promptByAgent.kimi.includes('`B · 老K`'))
  assert.ok(historicalMention.ask.promptByAgent.kimi.includes('`B·老K`'), '旧事件上下文保留发言时昵称快照')
  const historicalRoundId = await historicalMention.round.getAttribute('id')
  assert.equal(await historicalMention.round.locator('.answer-card[data-agent="kimi"] .compact-seat-code').innerText(), '新K')
  const afterHistoricalMention = await readLocalWorkspace(page)
  assert.equal(afterHistoricalMention.topic.rounds.find((round) => round.id === historicalRoundId).seatNicknames.kimi, '新K')
  assert.equal(afterHistoricalMention.events.find((event) => event.id === `${historicalRoundId}:kimi`).seatNickname, '新K')
  await sendStubMention('@B · 新K 使用当前昵称继续。', ['kimi'])
  await sendStubMention('@老K 不允许裸昵称路由。', ['deepseek', 'kimi', 'google'])
  await sendStubMention('按 @B · 老K 的意见集中讨论！', ['deepseek', 'kimi', 'google'])
  assert.equal(await page.locator(`#${oldNicknameRoundId} .answer-card[data-agent="kimi"] .compact-seat-code`).innerText(), '老K')

  await page.locator('.seat-button').filter({ hasText: '通义千问' }).click()
  await page.locator('.seat-button').filter({ hasText: '腾讯元宝' }).click()
  await page.getByLabel('向所选 AI 席位提问').fill('五席并排密度验证。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const fiveSeatGrid = page.locator('.discussion-round').last().locator('.answers-grid')
  await fiveSeatGrid.locator('.answer-status.done').last().waitFor({ timeout: 15000 })
  assert.equal(await fiveSeatGrid.locator('.answer-card').count(), 5)
  assert.equal(await fiveSeatGrid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length), 5)
  assert.equal(await fiveSeatGrid.locator('.answer-content').first().evaluate((element) => getComputedStyle(element).fontSize), '15px')
  assert.equal(await fiveSeatGrid.evaluate((element) => element.scrollWidth <= element.clientWidth), true)
  await fiveSeatGrid.screenshot({ path: path.join(output, 'workspace-five-seats.png') })

  const fiveSeatRound = page.locator('.discussion-round').last()
  const answerRoundId = await fiveSeatRound.getAttribute('id')
  const deletedAgentId = await fiveSeatRound.locator('.answer-card').first().getAttribute('data-agent')
  page.once('dialog', (dialog) => dialog.accept())
  await fiveSeatRound.locator('.answer-card').first().locator('.answer-delete-button').click()
  await page.waitForFunction((id) => document.querySelector(`#${id}`)?.querySelectorAll('.answer-card').length === 4, answerRoundId)
  assert.equal(await fiveSeatRound.locator('.answers-grid > *').count(), 4, '删除后不得留下未提问占位卡')
  assert.equal(await fiveSeatRound.locator('.answer-card').count(), 4)
  const afterAnswerDelete = await readLocalWorkspace(page)
  const answerRound = afterAnswerDelete.topic.rounds.find((round) => round.id === answerRoundId)
  assert.equal(answerRound.answers[deletedAgentId], undefined)
  assert.ok(answerRound.deletedAgentIds.includes(deletedAgentId))
  assert.equal(afterAnswerDelete.events.some((event) => event.id === `${answerRoundId}:${deletedAgentId}`), false)
  await page.reload()
  await page.locator('.discussion-round').first().waitFor()
  assert.equal(await page.locator(`#${answerRoundId} .answer-card`).count(), 4, '刷新后已删除席位不得恢复')

  const roundsBeforeDelete = await page.locator('.discussion-round').count()
  assert.equal(await page.locator('.round-delete-button').count(), roundsBeforeDelete, '每一轮都显示删除按钮，不判断回答内容')
  const deletePosition = await page.locator('.discussion-round').last().evaluate((round) => {
    const remove = round.querySelector('.round-delete-button').getBoundingClientRect()
    const collapse = round.querySelector('.round-collapse-button').getBoundingClientRect()
    return { removeRight: remove.right, collapseLeft: collapse.left }
  })
  assert.ok(deletePosition.removeRight <= deletePosition.collapseLeft, '删除按钮位于收缩按钮左侧')
  const deletedRoundId = await page.locator('.discussion-round').last().getAttribute('id')
  page.once('dialog', (dialog) => dialog.accept())
  await page.locator('.discussion-round').last().getByRole('button', { name: `删除第 ${roundsBeforeDelete} 轮`, exact: true }).click()
  await page.waitForFunction((count) => document.querySelectorAll('.discussion-round').length === count - 1, roundsBeforeDelete)
  const afterDelete = await readLocalWorkspace(page)
  assert.equal(afterDelete.topic.rounds.some((round) => round.id === deletedRoundId), false)
  assert.equal(afterDelete.events.some((event) => event.roundId === deletedRoundId), false, '删除轮次时同步删除本地事件')
  await page.reload()
  await page.locator('.discussion-round').first().waitFor()
  assert.equal(await page.locator(`#${deletedRoundId}`).count(), 0, '刷新后被删除轮次不得恢复')

  assert.deepEqual(errors, [])
  console.log(JSON.stringify({
    result: 'PASS',
    unifiedDiscussionTimeline: true,
    modeSwitchPreservesHistoryAndScroll: true,
    twoWorkModesAlwaysVisible: true,
    slashVoteCommandTargetsMinutesIssue: true,
    thinkIndependentMultiTurnContext: true,
    debateSharedSingleColumn: true,
    multiAgentModerationSummary: true,
    singleMentionUpdatesChiefBrief: true,
    inlineMentionReferencesWithoutRerouting: true,
    multipleLeadingMentionsRouteTogether: true,
    trailingMentionRoutesAnswer: true,
    fullNicknameMentionsRouteByStableSeatCode: true,
    bareNicknameNeverRoutes: true,
    nicknameHistoryAndRoundSnapshots: true,
    renamedSeatContextExplainsHistoricalAliases: true,
    chiefAuthoredContextOnly: true,
    legacyProgramBriefNeverSent: true,
    lateJoinSharedContext: true,
    lateJoinThinkTopicContext: true,
    incrementalPromptWithoutRepetition: true,
    independentVotesWithoutHistoricalBallots: true,
    voteTableAndCounts: true,
    userVerdictAndMinorityOpinions: true,
    markdownPersistenceAndExport: true,
    legacyFiveStageMigration: true,
    indexedDBEventMigrationIdempotent: true,
    fixedSeatOrderAndPlaceholders: true,
    everyRoundCanBeDeletedBesideCollapse: true,
    deletedRoundEventsRemovedAndNotRestored: true,
    lightAndDarkThemes: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
