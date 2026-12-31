const { contextBridge, ipcRenderer } = require('electron')

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('aibsElectron', {
  request: (message) => ipcRenderer.invoke('aibs-request', message),
  onState: (callback) => subscribe('aibs-state', callback),
  onMessage: (callback) => subscribe('aibs-runtime-message', callback),
  listTabs: () => ipcRenderer.invoke('aibs-list-tabs'),
  onTabsChanged: (callback) => subscribe('aibs-tabs-changed', callback),
  openAgent: (agentId) => ipcRenderer.invoke('aibs-open-agent', agentId),
  showTab: (tabId) => ipcRenderer.invoke('aibs-show-tab', tabId),
  showWorkspace: () => ipcRenderer.invoke('aibs-show-workspace'),
  openExternal: (url) => ipcRenderer.invoke('aibs-open-external', url),
})
