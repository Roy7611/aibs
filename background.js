const SITES = {
  deepseek: { id: 'deepseek', name: 'D', model: 'DeepSeek', url: 'https://chat.deepseek.com/', hosts: ['chat.deepseek.com'], patterns: ['https://chat.deepseek.com/*'] },
  kimi: { id: 'kimi', name: 'K', model: 'Kimi', url: 'https://www.kimi.com/', hosts: ['www.kimi.com', 'kimi.moonshot.cn'], patterns: ['https://www.kimi.com/*', 'https://kimi.moonshot.cn/*'] },
  doubao: { id: 'doubao', name: 'DB', model: '豆包', url: 'https://www.doubao.com/chat/', hosts: ['www.doubao.com', 'doubao.com'], patterns: ['https://www.doubao.com/*', 'https://doubao.com/*'] },
  qwen: { id: 'qwen', name: 'Q', model: '通义千问', url: 'https://www.qianwen.com/chat', hosts: ['www.qianwen.com', 'qianwen.com'], patterns: ['https://www.qianwen.com/chat*', 'https://qianwen.com/chat*'], path: '/chat', pathPrefix: true },
  yuanbao: { id: 'yuanbao', name: 'Y', model: '腾讯元宝', url: 'https://yuanbao.tencent.com/', hosts: ['yuanbao.tencent.com'], patterns: ['https://yuanbao.tencent.com/*'] },
  chatgpt: { id: 'chatgpt', name: 'GPT', model: 'ChatGPT', url: 'https://chatgpt.com/', hosts: ['chatgpt.com'], patterns: ['https://chatgpt.com/*'] },
  claude: { id: 'claude', name: 'CL', model: 'Claude', url: 'https://claude.ai/new', hosts: ['claude.ai'], patterns: ['https://claude.ai/*'] },
  google: { id: 'google', name: 'G', model: 'Google AI', url: 'https://www.google.com/search?udm=50', hosts: ['www.google.com', 'google.com'], patterns: ['https://www.google.com/search*', 'https://google.com/search*'], path: '/search' },
  gemini: { id: 'gemini', name: 'GE', model: 'Gemini', url: 'https://gemini.google.com/app', hosts: ['gemini.google.com'], patterns: ['https://gemini.google.com/*'] },
}
const DEFAULT_AGENTS = ['deepseek', 'kimi']
const STORAGE_KEY = 'aibs-session'
const WORKSPACES_KEY = 'aibs-workspaces'
const liveRoundIds = new Set()
const recoveringRoundIds = new Set()
const roundControls = new Map()
const tabActivationQueues = new Map()
const sessionMutationQueues = new Map()
const emptyAnswer = () => ({ status: 'idle', text: '', html: '', error: '', url: '', phase: 'connecting' })
const newSession = () => ({ id: `session-${Date.now()}`, tabIds: {}, rounds: [], activeRound: null })

function resolveMentionedAgents(text, available, seatCodes = {}) {
  const source = String(text || '').trimStart()
  // 工作台按当前话题的固定席位完成路由；后台使用同一份席位快照复核，
  // 不再从 D/K/G 等旧模型代号猜测用户想叫谁。
  if (/@All(?=\s|$|[，。！？；：,.!?;:])/i.test(source)) return available
  const aliases = {
    deepseek: 'deepseek', kimi: 'kimi', doubao: 'doubao', '豆包': 'doubao',
    qwen: 'qwen', '千问': 'qwen', '通义千问': 'qwen',
    yuanbao: 'yuanbao', '元宝': 'yuanbao', '腾讯元宝': 'yuanbao',
    chatgpt: 'chatgpt', claude: 'claude', google: 'google', 'google ai': 'google', gemini: 'gemini',
  }
  available.forEach((id, index) => {
    const code = String(seatCodes[id] || 'ABCDEFGHJKLMNOPQRSTUVWXYZ'[index] || `S${index + 1}`).toLowerCase()
    aliases[code] = id
  })
  const tokens = Object.keys(aliases).sort((a, b) => b.length - a.length).map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const mentioned = new Set()
  const mentionSource = `@(${tokens})(?=\\s|$|[，。！？；：,.!?;:])`
  const leadingPattern = new RegExp(`^${mentionSource}`, 'i')
  const addMention = (match) => {
    const agentId = aliases[match[1].toLowerCase()]
    if (agentId && available.includes(agentId)) mentioned.add(agentId)
  }

  let rest = source
  while (rest.startsWith('@')) {
    const match = rest.match(leadingPattern)
    if (!match) break
    addMention(match)
    rest = rest.slice(match[0].length)
    const separator = rest.match(/^(?:\s+|\s*[、,，]\s*)/)
    if (!separator) break
    rest = rest.slice(separator[0].length)
  }

  const trailingPattern = new RegExp(`(?:${mentionSource}(?:\\s*(?:[、,，]\\s*)?)?)+[。！？；：,.!?;:]*\\s*$`, 'i')
  const trailing = source.match(trailingPattern)?.[0]
  if (trailing) {
    for (const match of trailing.matchAll(new RegExp(mentionSource, 'gi'))) addMention(match)
  }
  return mentioned.size ? available.filter((id) => mentioned.has(id)) : null
}

async function getSession(topicId = 'default') {
  if (topicId === 'default') {
    const stored = await chrome.storage.local.get(STORAGE_KEY)
    return stored[STORAGE_KEY] || newSession()
  }
  const stored = await chrome.storage.local.get(WORKSPACES_KEY)
  return stored[WORKSPACES_KEY]?.[topicId] || newSession()
}

async function saveSession(session, topicId = 'default') {
  if (topicId === 'default') {
    await chrome.storage.local.set({ [STORAGE_KEY]: session })
    return
  }
  const stored = await chrome.storage.local.get(WORKSPACES_KEY)
  const workspaces = stored[WORKSPACES_KEY] || {}
  workspaces[topicId] = session
  await chrome.storage.local.set({ [WORKSPACES_KEY]: workspaces })
}

function mutateSession(topicId, mutator) {
  const previous = sessionMutationQueues.get(topicId) || Promise.resolve()
  const task = previous.catch(() => {}).then(async () => {
    const session = await getSession(topicId)
    const shouldSave = await mutator(session)
    if (shouldSave !== false) await saveSession(session, topicId)
    return session
  })
  sessionMutationQueues.set(topicId, task)
  void task.finally(() => {
    if (sessionMutationQueues.get(topicId) === task) sessionMutationQueues.delete(topicId)
  }).catch(() => {})
  return task
}

async function readLatestWithInjection(tabId) {
  try {
    return await chrome.tabs.sendMessage(tabId, { type: 'AIBS_READ_LATEST' })
  } catch {
    // An extension reload or page navigation can invalidate the old content script.
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['config/selectors.js', 'lib/adapter.js', 'content.js'],
    })
    return chrome.tabs.sendMessage(tabId, { type: 'AIBS_READ_LATEST' })
  }
}

async function recoverOrphanRound(topicId) {
  const initial = await getSession(topicId)
  const orphan = initial.activeRound
  if (!orphan || liveRoundIds.has(orphan.id) || recoveringRoundIds.has(orphan.id)) return initial
  recoveringRoundIds.add(orphan.id)
  try {
    const session = await getSession(topicId)
    const activeRound = session.activeRound
    if (!activeRound || liveRoundIds.has(activeRound.id)) return session

    // Recovery is read-only: never resend a question or create/reload an agent tab.
    for (const [agentId, answer] of Object.entries(activeRound.answers)) {
      if (answer.status === 'idle') {
        answer.status = 'error'
        answer.error = '扩展重载前未开始，已结束等待。'
        continue
      }
      if (answer.status !== 'running') continue
      const tabId = session.tabIds[agentId]
      if (!tabId) {
        answer.status = 'error'
        answer.error = '扩展重载后未找到原网页，已结束等待。'
        continue
      }
      try {
        const latest = await readLatestWithInjection(tabId)
        if (latest?.ok && latest.text) {
          answer.text = latest.text
          answer.html = latest.html || ''
          answer.url = latest.url || answer.url || ''
          answer.phase = 'streaming'
          if (!latest.generating) {
            answer.status = 'done'
            answer.error = ''
          }
        } else if (latest?.generating) {
          answer.phase = 'thinking'
        } else if (!latest?.generating) {
          answer.status = 'error'
          answer.error = '扩展重载后未收回回答，已结束等待。'
        }
      } catch {
        answer.status = 'error'
        answer.error = '扩展重载后无法读取原网页，已结束等待。'
      }
    }

    const finished = Object.values(activeRound.answers).every((answer) => answer.status === 'done' || answer.status === 'error')
    if (finished) {
      session.rounds.push(activeRound)
      session.activeRound = null
    }
    await saveSession(session, topicId)
    return session
  } finally {
    recoveringRoundIds.delete(orphan.id)
  }
}

async function setPanelBehavior() {
  if (chrome.sidePanel?.setPanelBehavior) {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {})
  }
}
chrome.runtime.onInstalled.addListener(setPanelBehavior)
chrome.runtime.onStartup.addListener(setPanelBehavior)
void setPanelBehavior()

chrome.action.onClicked.addListener(() => {
  void chrome.tabs.create({ url: chrome.runtime.getURL('workspace/index.html') })
})

async function waitTabLoaded(tabId, timeout = 30000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const tab = await chrome.tabs.get(tabId)
    if (tab.status === 'complete') return tab
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw new Error('网页加载超时，请检查网络。')
}

async function pingTab(tabId, timeout = 25000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    try {
      const result = await chrome.tabs.sendMessage(tabId, { type: 'AIBS_PING' })
      if (result?.ok) return result
    } catch {
      // The page may still be loading its content scripts.
    }
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  throw new Error('网页适配器尚未就绪，请刷新对应网页后重试。')
}

async function prepareTab(tabId) {
  await waitTabLoaded(tabId)
  try {
    await pingTab(tabId)
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['config/selectors.js', 'lib/adapter.js', 'content.js'],
    })
    await pingTab(tabId)
  }
  return tabId
}

async function withTemporaryTabActivation(tabId, task) {
  const target = await chrome.tabs.get(tabId)
  const windowId = target.windowId
  const previous = tabActivationQueues.get(windowId) || Promise.resolve()
  const activation = previous.catch(() => {}).then(async () => {
    const current = await chrome.tabs.get(tabId)
    if (current.active) return task()
    const originalTabId = (await chrome.tabs.query({ windowId, active: true }))[0]?.id
    await chrome.tabs.update(tabId, { active: true })
    try {
      return await task()
    } finally {
      if (originalTabId && originalTabId !== tabId) {
        try {
          const original = await chrome.tabs.get(originalTabId)
          if (original.windowId === windowId) await chrome.tabs.update(originalTabId, { active: true })
        } catch {
          // Losing the original tab must not hide the preparation result.
        }
      }
    }
  })
  tabActivationQueues.set(windowId, activation)
  void activation.finally(() => {
    if (tabActivationQueues.get(windowId) === activation) tabActivationQueues.delete(windowId)
  }).catch(() => {})
  return activation
}

async function prepareTabWithActivationFallback(tabId) {
  const tab = await chrome.tabs.get(tabId)
  if (tab.active) return prepareTab(tabId)

  const preparation = prepareTab(tabId)
  let timer
  try {
    const delayedActivation = new Promise((resolve) => {
      timer = setTimeout(() => resolve('activate'), 3000)
    })
    const result = await Promise.race([
      preparation.then(
        (value) => ({ status: 'done', value }),
        (error) => ({ status: 'error', error }),
      ),
      delayedActivation,
    ])
    if (result === 'activate') return withTemporaryTabActivation(tabId, () => preparation)
    if (result.status === 'error') throw result.error
    return result.value
  } finally {
    clearTimeout(timer)
  }
}

function matchesSiteUrl(site, url) {
  try {
    const parsed = new URL(url)
    return site.hosts.includes(parsed.hostname) && (!site.path || parsed.pathname === site.path || (site.pathPrefix && parsed.pathname.startsWith(`${site.path}/`)))
  } catch {
    return false
  }
}

async function ensureTab(session, agentId, topicId = 'default') {
  const site = SITES[agentId]
  const storedTabId = session.tabIds[agentId]
  if (storedTabId) {
    try {
      const tab = await chrome.tabs.get(storedTabId)
      if (matchesSiteUrl(site, tab.url)) return prepareTabWithActivationFallback(storedTabId)
    } catch {
      delete session.tabIds[agentId]
    }
  }

  // The original topic may adopt existing user tabs. Additional topics get isolated conversations.
  if (topicId === 'default') {
    const existingTabs = (await chrome.tabs.query({ url: site.patterns }))
      .filter((tab) => matchesSiteUrl(site, tab.url))
    existingTabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))
    if (existingTabs[0]?.id) {
      const tabId = existingTabs[0].id
      session.tabIds[agentId] = tabId
      await saveSession(session, topicId)
      return prepareTabWithActivationFallback(tabId)
    }
  }

  const tab = await chrome.tabs.create({ url: site.url, active: false })
  session.tabIds[agentId] = tab.id
  await saveSession(session, topicId)
  await prepareTabWithActivationFallback(tab.id)
  return tab.id
}

async function openAgentTab(session, agentId, topicId = 'default') {
  const tabId = await ensureTab(session, agentId, topicId)
  const tab = await chrome.tabs.update(tabId, { active: true })
  if (tab.windowId) await chrome.windows.update(tab.windowId, { focused: true })
  return { ok: true, tabId }
}

async function pollAgentResult(tabId, baselineText, onProgress, control) {
  const started = Date.now()
  let candidate = ''
  let candidateHtml = ''
  let unchangedAt = 0
  while (!control.stop && Date.now() - started < 240000) {
    try {
      const latest = await readLatestWithInjection(tabId)
      const text = String(latest?.text || '').trim()
      if (latest?.ok && text && text !== baselineText) {
        if (text !== candidate) {
          candidate = text
          candidateHtml = latest.html || ''
          unchangedAt = Date.now()
          await onProgress({ text: candidate, html: candidateHtml, phase: 'streaming' })
        }
        if (!latest.generating && Date.now() - unchangedAt > 3500) {
          return { ok: true, text: candidate, html: candidateHtml, url: latest.url || '' }
        }
      }
    } catch {
      // The page may be navigating; retry against the same tab without resending.
    }
    await new Promise((resolve) => setTimeout(resolve, 750))
  }
  if (control.stop) return { ok: false, cancelled: true, error: '已移出本轮。' }
  throw new Error('网页跳转后仍未收回回答，请在原网页确认生成状态。')
}

async function runAgentWithRecovery(tabId, payload, onProgress) {
  const control = { stop: false }
  const controlKey = `${payload.requestId}:${payload.agentId}`
  let polling = null
  roundControls.set(controlKey, control)
  try {
    let baseline
    try {
      baseline = await readLatestWithInjection(tabId)
    } catch {
      return await chrome.tabs.sendMessage(tabId, payload)
    }
    const baselineText = String(baseline?.text || '').trim()
    polling = pollAgentResult(tabId, baselineText, onProgress, control)
    const direct = chrome.tabs.sendMessage(tabId, payload).catch((error) => ({
      ok: false,
      channelClosed: true,
      error: error instanceof Error ? error.message : '网页消息通道已关闭。',
    }))
    const first = await Promise.race([direct, polling])
    if (first?.channelClosed) return await polling
    return first
  } finally {
    control.stop = true
    if (polling) await polling.catch(() => {})
    roundControls.delete(controlKey)
  }
}

async function runDiscussion(prompt, agentIds = DEFAULT_AGENTS, attachments = [], topicId = 'default', mentionSource = prompt, promptByAgent = {}, seatCodes = {}) {
  if (!prompt) throw new Error('请先写下要讨论的问题。')
  const requestedAgents = [...new Set(agentIds)].filter((agentId) => SITES[agentId])
  const selectedAgents = resolveMentionedAgents(mentionSource, requestedAgents, seatCodes) || requestedAgents
  if (!selectedAgents.length) throw new Error('请至少选择一个 AI 席位。')
  const session = await recoverOrphanRound(topicId)
  if (session.activeRound) throw new Error('当前话题的席位正在回答，请等本轮结束后再发送。')
  const requestId = `round-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  liveRoundIds.add(requestId)
  session.activeRound = {
    id: requestId,
    prompt,
    createdAt: new Date().toISOString(),
    attachments: attachments.map((file) => ({ name: String(file.name || '附件'), type: String(file.type || ''), size: Number(file.size) || 0 })),
    answers: Object.fromEntries(selectedAgents.map((agentId) => [agentId, emptyAnswer()])),
  }
  await saveSession(session, topicId)

  void Promise.all(selectedAgents.map(async (agentId) => {
    try {
      const tabId = await ensureTab(session, agentId, topicId)
      await pingTab(tabId)
      if (session.activeRound?.id !== requestId) return { agentId, ok: false }
      session.activeRound.answers[agentId].status = 'running'
      session.activeRound.answers[agentId].phase = 'thinking'
      await saveSession(session, topicId)
      const agentPrompt = String(promptByAgent?.[agentId] || prompt)
      const result = await runAgentWithRecovery(tabId, {
        type: 'AIBS_RUN', requestId, agentId, prompt: agentPrompt, attachments, topicId,
      }, async ({ text, html, phase }) => {
        if (session.activeRound?.id !== requestId) return
        const answer = session.activeRound.answers[agentId]
        if (text !== undefined) answer.text = text
        if (html !== undefined) answer.html = html || ''
        answer.phase = phase || (text ? 'streaming' : 'thinking')
        await saveSession(session, topicId)
      })
      if (session.activeRound?.id !== requestId) return { agentId, ok: false }
      if (!result?.ok) throw Object.assign(new Error(result?.error || '网页回答失败。'), result)
      session.activeRound.answers[agentId] = { status: 'done', text: result.text, html: result.html || '', error: '', url: result.url || '' }
      await saveSession(session, topicId)
      return { agentId, ok: true }
    } catch (error) {
      if (session.activeRound?.id === requestId) {
        const previous = session.activeRound.answers[agentId]
        session.activeRound.answers[agentId] = {
          status: 'error',
          text: error?.partial || previous?.text || '',
          html: error?.partialHtml || previous?.html || '',
          error: error instanceof Error ? error.message : '网页自动化失败。',
          url: error?.url || previous?.url || '',
        }
        await saveSession(session, topicId)
      }
      return { agentId, ok: false }
    }
  })).then(async () => {
    if (session.activeRound?.id !== requestId) return
    const finished = session.activeRound
    await mutateSession(topicId, (latest) => {
      if (latest.activeRound?.id !== requestId) return false
      latest.rounds.push(finished)
      latest.activeRound = null
      return true
    })
    session.rounds.push(finished)
    session.activeRound = null
    liveRoundIds.delete(requestId)
  }).catch(() => {
    liveRoundIds.delete(requestId)
  })
  return { ok: true, started: true, roundId: requestId }
}

async function cancelDiscussion(topicId, agentId = '') {
  const session = await getSession(topicId)
  const activeRound = session.activeRound
  if (!activeRound) return { ok: true, round: null }
  const targetIds = agentId ? [agentId] : Object.keys(activeRound.answers)
  for (const id of targetIds) {
    const answer = activeRound.answers[id]
    if (!answer || answer.status === 'done' || answer.status === 'error') continue
    answer.status = 'error'
    answer.error = '已移出本轮。'
    const control = roundControls.get(`${activeRound.id}:${id}`)
    if (control) control.stop = true
  }
  const finished = Object.values(activeRound.answers).every((answer) => answer.status === 'done' || answer.status === 'error')
  if (finished) {
    session.rounds.push(activeRound)
    session.activeRound = null
    liveRoundIds.delete(activeRound.id)
  }
  await saveSession(session, topicId)
  return { ok: true, round: finished ? activeRound : null }
}

async function deleteDiscussionRound(topicId, roundId, prompt = '', createdAt = '') {
  const matches = (round) => {
    if (!round) return false
    if (round.id === roundId) return true
    if (!prompt || round.prompt !== prompt) return false
    const delta = Math.abs(new Date(round.createdAt).getTime() - new Date(createdAt).getTime())
    return Number.isFinite(delta) && delta < 5000
  }
  await mutateSession(topicId, (session) => {
    session.rounds = session.rounds.filter((round) => !matches(round))
    if (matches(session.activeRound)) {
      for (const agentId of Object.keys(session.activeRound.answers)) {
        const control = roundControls.get(`${session.activeRound.id}:${agentId}`)
        if (control) control.stop = true
      }
      liveRoundIds.delete(session.activeRound.id)
      session.activeRound = null
    }
    return true
  })
  return { ok: true }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const topicId = String(message?.topicId || 'default')
  if (message?.type === 'AIBS_PROGRESS') {
    void mutateSession(topicId, (session) => {
      if (session.activeRound?.id !== message.requestId) return false
      const answer = session.activeRound.answers[message.agentId]
      if (!answer || answer.status === 'done' || answer.status === 'error') return false
      answer.status = 'running'
      if (message.text !== undefined) answer.text = message.text
      answer.html = message.html || ''
      answer.phase = message.phase || (message.text ? 'streaming' : 'thinking')
      return true
    }).catch(() => {})
    return false
  }

  const handlers = {
    AIBS_GET_STATE: async () => ({ ok: true, session: await recoverOrphanRound(topicId) }),
    AIBS_CANCEL: async () => cancelDiscussion(topicId, String(message.agentId || '')),
    AIBS_DELETE_ROUND: async () => deleteDiscussionRound(topicId, String(message.roundId || ''), String(message.prompt || ''), String(message.createdAt || '')),
    AIBS_ASK: async () => runDiscussion(
      String(message.prompt || '').trim().slice(0, 60000),
      Array.isArray(message.agentIds) ? message.agentIds : DEFAULT_AGENTS,
      Array.isArray(message.attachments) ? message.attachments.slice(0, 3) : [],
      topicId,
      String(message.mentionSource || message.prompt || ''),
      Object.fromEntries(Object.entries(message.promptByAgent || {}).map(([agentId, prompt]) => [agentId, String(prompt || '').trim().slice(0, 60000)])),
      Object.fromEntries(Object.entries(message.seatCodes || {}).map(([agentId, code]) => [agentId, String(code || '')])),
    ),
    AIBS_SYNTHESIZE: async () => runDiscussion(
      String(message.prompt || '').trim().slice(0, 60000),
      [String(message.chairmanId || '')],
      [],
      topicId,
    ),
    AIBS_OPEN_TAB: async () => openAgentTab(await getSession(topicId), message.agentId, topicId),
    AIBS_NEW: async () => {
      const previous = await getSession(topicId)
      if (previous.activeRound) throw new Error('请等本轮回答结束后再新建讨论。')
      const session = newSession()
      session.tabIds = previous.tabIds
      await saveSession(session, topicId)
      await Promise.all(Object.keys(SITES).map(async (agentId) => {
        const tabId = session.tabIds[agentId]
        if (!tabId) return
        try {
          await chrome.tabs.update(tabId, { url: SITES[agentId].url })
          await waitTabLoaded(tabId)
          await pingTab(tabId)
        } catch {
          delete session.tabIds[agentId]
        }
      }))
      await saveSession(session, topicId)
      return { ok: true, session }
    },
    AIBS_DIAGNOSE: async () => {
      const session = await getSession(topicId)
      const agentIds = Array.isArray(message.agentIds) ? message.agentIds.filter((id) => SITES[id]) : DEFAULT_AGENTS
      const results = await Promise.all(agentIds.map(async (agentId) => {
        try {
          const tabId = await ensureTab(session, agentId, topicId)
          const result = await chrome.tabs.sendMessage(tabId, { type: 'AIBS_DIAGNOSE' })
          return { agentId, ...result }
        } catch (error) {
          return { agentId, ok: false, error: error instanceof Error ? error.message : '检测失败。' }
        }
      }))
      return { ok: results.every((result) => result.ok), results }
    },
  }

  const handler = handlers[message?.type]
  if (!handler) return false
  handler().then(sendResponse).catch((error) => {
    sendResponse({ ok: false, error: error instanceof Error ? error.message : '操作失败。' })
  })
  return true
})
