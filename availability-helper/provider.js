(() => {
  let timer = 0
  let previousSignature = ''

  function report() {
    timer = 0
    const diagnosis = globalThis.AIBS_ADAPTER?.diagnose()
    if (!diagnosis?.site) return
    const inputFound = Boolean(diagnosis.inputFound)
    const sendFound = Boolean(diagnosis.sendFound)
    const ready = diagnosis.ok === true && inputFound && sendFound
    const reason = ready
      ? '已检测到可见、可编辑的对话框和发送控件。'
      : !inputFound
        ? (diagnosis.error || '当前网页没有可提问对话框。')
        : '已找到对话框，但没有找到发送控件。'
    const status = {
      agentId: diagnosis.site,
      status: ready ? 'ready' : 'unavailable',
      reason,
      url: location.href,
      inputFound,
      sendFound,
      authState: diagnosis.authState || 'unknown',
      updatedAt: new Date().toISOString(),
    }
    const signature = JSON.stringify([status.agentId, status.status, status.reason, status.url])
    if (signature === previousSignature) return
    previousSignature = signature
    void chrome.runtime.sendMessage({ type: 'AIBS_HELPER_STATUS', status }).catch(() => {})
  }

  function scheduleReport() {
    if (timer) return
    timer = window.setTimeout(report, 180)
  }

  const observer = new MutationObserver(scheduleReport)
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['contenteditable', 'disabled', 'readonly', 'aria-disabled', 'aria-readonly', 'class', 'style'],
  })
  window.addEventListener('pageshow', scheduleReport)
  window.addEventListener('popstate', scheduleReport)
  window.addEventListener('hashchange', scheduleReport)
  window.setInterval(scheduleReport, 1500)
  scheduleReport()
})()
