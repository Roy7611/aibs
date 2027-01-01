const { app, BaseWindow, WebContentsView } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { ChromeApiBridge } = require('../src/chrome-api.cjs')
const { ViewManager } = require('../src/view-manager.cjs')

const root = path.resolve(__dirname, '..')
app.setPath('userData', path.join(root, 'test-results', `electron-smoke-${process.pid}`))
app.commandLine.appendSwitch('disable-gpu')

const timeout = setTimeout(() => {
  console.error('Electron smoke test timed out')
  app.exit(2)
}, 40000)

function localView() {
  return new WebContentsView({ webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } })
}

async function run() {
  const fixture = fs.readFileSync(path.join(__dirname, 'fixture.html'), 'utf8')
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end(fixture)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await app.whenReady()
    const window = new BaseWindow({ width: 1000, height: 700, show: false })
    const manager = new ViewManager({
      window,
      workspace: localView(),
      toolbar: localView(),
      sites: {},
      onChange: () => {},
    })
    const states = []
    const events = []
    const bridge = new ChromeApiBridge({
      extensionRoot: path.resolve(root, '../shared/runtime'),
      storagePath: path.join(app.getPath('userData'), 'chrome-storage.json'),
      getViews: () => manager.getViews(),
      createView: (url, active) => manager.createView(url, active),
      activateView: (view) => manager.activateView(view),
      updateView: (view, url) => manager.updateView(view, url),
      focusWindow: () => {},
      onState: (topicId, session) => states.push({ topicId, session }),
      onEvent: (message) => events.push(message),
    }).start()

    const address = server.address()
    const url = `http://127.0.0.1:${address.port}/`
    const view = await manager.createView(url, true)
    let navigationCount = 0
    const loadURL = view.webContents.loadURL.bind(view.webContents)
    view.webContents.loadURL = (...args) => {
      navigationCount += 1
      return loadURL(...args)
    }
    const reusedWhileLoading = await manager.createView(url, true)
    assert.strictEqual(reusedWhileLoading, view)
    assert.equal(manager.getViews().length, 1)
    assert.equal(navigationCount, 0)
    if (view.webContents.isLoading()) await new Promise((resolve) => view.webContents.once('did-finish-load', resolve))
    const tabId = view.webContents.id

    const reusedAfterLoading = await manager.createView(url, true)
    assert.strictEqual(reusedAfterLoading, view)
    assert.equal(reusedAfterLoading.webContents.id, tabId)
    assert.equal(manager.getViews().length, 1)
    assert.equal(navigationCount, 0)

    const ping = await bridge.chrome.tabs.sendMessage(tabId, { type: 'AIBS_PING' })
    assert.equal(ping.ok, true)
    assert.equal(ping.site, 'deepseek')
    const diagnosis = await bridge.chrome.tabs.sendMessage(tabId, { type: 'AIBS_DIAGNOSE' })
    assert.equal(diagnosis.ok, true)
    assert.equal(diagnosis.inputFound, true)

    const requestId = 'electron-smoke-round'
    const running = bridge.chrome.tabs.sendMessage(tabId, {
      type: 'AIBS_RUN', requestId, agentId: 'deepseek', topicId: 'default', prompt: '验证 Electron 消息链路', attachments: [],
    })
    let latest
    for (let index = 0; index < 14; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 750))
      latest = await bridge.chrome.tabs.sendMessage(tabId, { type: 'AIBS_READ_LATEST' })
      if (latest.text?.includes('回答完成')) break
    }
    const submission = await running
    assert.equal(submission.ok, true)
    assert.equal(latest.ok, true)
    assert.match(latest.text, /验证 Electron 消息链路/)
    assert.match(latest.text, /回答完成/)
    assert.equal(events.some((message) => message.type === 'AIBS_PROGRESS'), true)

    const state = await bridge.dispatch({ type: 'AIBS_GET_STATE', topicId: 'default' })
    assert.equal(state.ok, true)
    assert.equal(state.session.activeRound, null)
    manager.showWorkspace()
    assert.equal(manager.getState().activeTabId, null)
    manager.activateTab(tabId)
    assert.equal(manager.getState().activeTabId, tabId)

    const navigated = await manager.createView(`${url}?reused=1`, true)
    assert.strictEqual(navigated, view)
    assert.equal(navigated.webContents.id, tabId)
    assert.equal(manager.getViews().length, 1)
    assert.equal(navigationCount, 1)
    if (view.webContents.isLoading()) await new Promise((resolve) => view.webContents.once('did-finish-load', resolve))
    assert.equal(view.webContents.getURL(), `${url}?reused=1`)

    const uncaughtErrors = []
    const captureUncaught = (error) => uncaughtErrors.push(error)
    process.on('uncaughtException', captureUncaught)
    const destroyed = new Promise((resolve) => view.webContents.once('destroyed', resolve))
    view.webContents.destroy()
    await destroyed
    await new Promise((resolve) => setImmediate(resolve))
    process.removeListener('uncaughtException', captureUncaught)
    assert.deepEqual(uncaughtErrors, [])
    assert.equal(manager.getViews().length, 0)
    assert.equal(manager.getState().activeTabId, null)

    console.log('Electron smoke test passed: injection, diagnosis, submission, streaming, state, view reuse, navigation and safe destruction.')
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

run().then(() => {
  clearTimeout(timeout)
  app.exit(0)
}).catch((error) => {
  console.error(error)
  clearTimeout(timeout)
  app.exit(1)
})
