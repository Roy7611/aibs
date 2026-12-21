chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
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
