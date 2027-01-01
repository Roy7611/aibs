const { app, BaseWindow, WebContentsView, Menu, ipcMain, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { ChromeApiBridge } = require('./chrome-api.cjs')
const { ViewManager } = require('./view-manager.cjs')

const extensionRoot = path.resolve(__dirname, '../../shared/runtime')
const appDist = path.resolve(__dirname, '../../shared/workbench/dist/index.html')
let manager
let bridge
let workspace
let toolbar
let lastTopicId = 'default'

function loadSites() {
  const context = {}
  vm.createContext(context)
  vm.runInContext(fs.readFileSync(path.join(extensionRoot, 'config/selectors.js'), 'utf8'), context)
  return context.AIBS_SITES
}

function localView(preload = path.join(__dirname, 'preload.cjs')) {
  return new WebContentsView({
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
}

function publishTabs(state) {
  for (const view of [toolbar, workspace]) {
    if (view && !view.webContents.isDestroyed()) view.webContents.send('aibs-tabs-changed', state)
  }
}

function registerIpc() {
  ipcMain.handle('aibs-request', async (_event, message) => {
    if (!message || typeof message.type !== 'string') return { ok: false, error: '桌面请求格式不正确。' }
    if (message.topicId) lastTopicId = String(message.topicId)
    try {
      return await bridge.dispatch(message)
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
  ipcMain.handle('aibs-list-tabs', () => manager.getState())
  ipcMain.handle('aibs-open-agent', async (_event, agentId) => {
    return bridge.dispatch({ type: 'AIBS_OPEN_TAB', topicId: lastTopicId, agentId })
  })
  ipcMain.handle('aibs-show-tab', (_event, tabId) => manager.activateTab(tabId))
  ipcMain.handle('aibs-show-workspace', () => manager.showWorkspace())
  ipcMain.handle('aibs-open-external', async (_event, url) => {
    const parsed = new URL(String(url))
    if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('仅允许打开 HTTP 网页。')
    await shell.openExternal(parsed.toString())
  })
}

async function createWindow() {
  const window = new BaseWindow({
    width: 1500,
    height: 960,
    minWidth: 1000,
    minHeight: 700,
    show: false,
    backgroundColor: '#111722',
    title: 'AI头脑风暴 · Electron 实验版',
  })
  toolbar = localView()
  workspace = localView()
  manager = new ViewManager({ window, workspace, toolbar, sites: loadSites(), onChange: publishTabs })
  bridge = new ChromeApiBridge({
    extensionRoot,
    storagePath: path.join(app.getPath('userData'), 'chrome-storage.json'),
    getViews: () => manager.getViews(),
    createView: (url, active) => manager.createView(url, active),
    activateView: (view) => manager.activateView(view),
    updateView: (view, url) => manager.updateView(view, url),
    focusWindow: () => manager.focusWindow(),
    onState: (topicId, session) => {
      if (!workspace.webContents.isDestroyed()) workspace.webContents.send('aibs-state', { topicId, session })
    },
    onEvent: (message) => {
      if (!workspace.webContents.isDestroyed()) workspace.webContents.send('aibs-runtime-message', message)
    },
  }).start()
  registerIpc()

  workspace.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  await toolbar.webContents.loadFile(path.join(__dirname, 'tabbar.html'))
  if (process.env.AIBS_DEV_SERVER_URL) {
    await workspace.webContents.loadURL(process.env.AIBS_DEV_SERVER_URL)
  } else {
    if (!fs.existsSync(appDist)) throw new Error('工作台尚未构建，请先运行 npm run build:ui。')
    await workspace.webContents.loadFile(appDist)
  }
  window.show()
  window.on('closed', () => {
    workspace = null
    toolbar = null
  })
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  await createWindow()
}).catch((error) => {
  console.error(error)
  app.quit()
})

app.on('window-all-closed', () => app.quit())
