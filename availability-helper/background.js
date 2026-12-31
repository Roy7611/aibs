const STORAGE_KEY = 'aibs-helper-seat-status-v1'
const AGENT_HOSTS = {
  deepseek: ['chat.deepseek.com'],
  kimi: ['www.kimi.com', 'kimi.moonshot.cn'],
  doubao: ['www.doubao.com', 'doubao.com'],
  qwen: ['www.qianwen.com', 'qianwen.com'],
  yuanbao: ['yuanbao.tencent.com'],
  chatgpt: ['chatgpt.com'],
  claude: ['claude.ai'],
  google: ['www.google.com', 'google.com'],
  gemini: ['gemini.google.com'],
}

let statuses = {}
const loaded = chrome.storage.local.get(STORAGE_KEY).then((stored) => {
  statuses = stored[STORAGE_KEY] || {}
})

function trustedProviderTab(agentId, tab) {
  try {
    return Boolean(tab?.id && AGENT_HOSTS[agentId]?.includes(new URL(tab.url).hostname))
  } catch {
    return false
  }
}

async function saveStatus(agentId, status) {
  statuses = { ...statuses, [agentId]: status }
  await chrome.storage.local.set({ [STORAGE_KEY]: statuses })
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'AIBS_HELPER_PING') {
    sendResponse({ ok: true, version: chrome.runtime.getManifest().version })
    return false
  }
  if (message?.type === 'AIBS_HELPER_QUERY') {
    void loaded.then(() => sendResponse({ ok: true, statuses }))
    return true
  }
  if (message?.type !== 'AIBS_HELPER_STATUS') return false
  const status = message.status
  const agentId = String(status?.agentId || '')
  if (!trustedProviderTab(agentId, sender.tab)) {
    sendResponse({ ok: false })
    return false
  }
  const next = {
    agentId,
    status: status.status === 'ready' ? 'ready' : 'unavailable',
    reason: String(status.reason || '').slice(0, 500),
    url: sender.tab.url,
    updatedAt: String(status.updatedAt || new Date().toISOString()),
  }
  void loaded.then(() => saveStatus(agentId, next)).then(() => sendResponse({ ok: true }))
  return true
})

chrome.tabs.onRemoved.addListener((tabId) => {
  void loaded.then(async () => {
    const tabStatuses = await chrome.storage.local.get('aibs-helper-tab-agents')
    const agentId = tabStatuses['aibs-helper-tab-agents']?.[tabId]
    if (!agentId) return
    await saveStatus(agentId, {
      agentId,
      status: 'unavailable',
      reason: 'AI 原网页已关闭，请重新打开并检测对话框。',
      updatedAt: new Date().toISOString(),
    })
  })
})

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== 'AIBS_HELPER_STATUS' || !sender.tab?.id) return
  const agentId = String(message.status?.agentId || '')
  if (!trustedProviderTab(agentId, sender.tab)) return
  void chrome.storage.local.get('aibs-helper-tab-agents').then((stored) => {
    const tabs = stored['aibs-helper-tab-agents'] || {}
    tabs[sender.tab.id] = agentId
    return chrome.storage.local.set({ 'aibs-helper-tab-agents': tabs })
  })
})
