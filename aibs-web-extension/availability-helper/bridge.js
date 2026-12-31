window.addEventListener('message', (event) => {
  if (event.source !== window || event.origin !== location.origin) return
  const message = event.data
  if (message?.source !== 'aibs-web-workspace') return
  if (message.type !== 'AIBS_HELPER_PING' && message.type !== 'AIBS_HELPER_QUERY') return
  const requestId = String(message.requestId || '')
  void chrome.runtime.sendMessage({ type: message.type }).then((response) => {
    if (!response?.ok) return
    window.postMessage({
      source: 'aibs-seat-helper',
      type: message.type === 'AIBS_HELPER_PING' ? 'AIBS_HELPER_PONG' : 'AIBS_HELPER_STATE',
      requestId,
      statuses: response.statuses || {},
    }, location.origin)
  }).catch(() => {
    // 扩展重载后旧桥接脚本会失效；下一次页面加载会安装新的桥接脚本。
  })
})
