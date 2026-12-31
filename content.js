if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'AIBS_PING') {
    sendResponse({ ok: true, site: globalThis.AIBS_ADAPTER.diagnose().site })
    return false
  }
  if (message?.type === 'AIBS_DIAGNOSE') {
    sendResponse(globalThis.AIBS_ADAPTER.diagnose())
    return false
  }
  if (message?.type === 'AIBS_READ_LATEST') {
    sendResponse(globalThis.AIBS_ADAPTER.readLatest())
    return false
  }
  if (message?.type === 'AIBS_OPEN_CONVERSATION') {
    globalThis.AIBS_ADAPTER.openConversation(
      String(message.conversationTitle || '').trim().slice(0, 160),
      String(message.projectName || '').trim().slice(0, 120),
    ).then(sendResponse).catch((error) => {
      sendResponse({ ok: false, error: error instanceof Error ? error.message : '同名对话恢复失败。', code: error?.code || 'conversation_restore_failed' })
    })
    return true
  }
  if (message?.type === 'AIBS_ENSURE_PROJECT') {
    globalThis.AIBS_ADAPTER.ensureProject(String(message.projectName || '').trim().slice(0, 120)).then(sendResponse).catch((error) => {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : '项目同步失败。',
        code: error?.code || 'project_sync_failed',
        url: location.href,
      })
    })
    return true
  }
  if (message?.type !== 'AIBS_RUN') return false

  globalThis.AIBS_ADAPTER.runAgent(message.prompt, ({ text, html, phase }) => {
    chrome.runtime.sendMessage({
      type: 'AIBS_PROGRESS',
      requestId: message.requestId,
      agentId: message.agentId,
      topicId: message.topicId,
      text,
      html,
      phase,
    })
  }, message.attachments || []).then(sendResponse).catch((error) => {
    sendResponse({
      ok: false,
      error: error instanceof Error ? error.message : '网页自动化失败。',
      code: error?.code || 'dom_error',
      partial: error?.partial || '',
      partialHtml: error?.partialHtml || '',
      url: location.href,
    })
  })
  return true
})
