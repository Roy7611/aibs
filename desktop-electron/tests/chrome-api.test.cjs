const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { ChromeApiBridge, matchesPattern } = require('../src/chrome-api.cjs')

function fakeView(id, url, active = false) {
  return {
    __aibsActive: active,
    webContents: {
      id,
      getURL: () => url,
      isLoading: () => false,
      isDestroyed: () => false,
    },
  }
}

function createBridge(views = []) {
  const states = []
  const bridge = new ChromeApiBridge({
    extensionRoot: path.resolve(__dirname, '../../shared/runtime'),
    storagePath: path.join(__dirname, `../test-results/unit-${process.pid}-${Date.now()}-${Math.random()}.json`),
    getViews: () => views,
    createView: async () => { throw new Error('not used') },
    activateView: () => {},
    updateView: async () => {},
    focusWindow: () => {},
    onState: (topicId, session) => states.push({ topicId, session }),
  })
  return { bridge, states }
}

test('Chrome URL patterns only adopt their intended sites', () => {
  assert.equal(matchesPattern('https://www.kimi.com/*', 'https://www.kimi.com/chat'), true)
  assert.equal(matchesPattern('https://www.kimi.com/*', 'https://www.kimi.com.evil.test/'), false)
  assert.equal(matchesPattern('https://chat.deepseek.com/*', 'https://chat.deepseek.com/'), true)
})

test('tab queries use live Electron view metadata', async () => {
  const views = [fakeView(1, 'https://www.kimi.com/chat', true), fakeView(2, 'https://chat.deepseek.com/')]
  const { bridge } = createBridge(views)
  assert.deepEqual((await bridge.chrome.tabs.query({ active: true })).map((tab) => tab.id), [1])
  assert.deepEqual((await bridge.chrome.tabs.query({ url: ['https://www.kimi.com/*'] })).map((tab) => tab.id), [1])
  assert.equal((await bridge.chrome.tabs.get(2)).status, 'complete')
})

test('storage is cloned, persisted and published as desktop state', async () => {
  const { bridge, states } = createBridge()
  const session = { id: 'session-1', tabIds: {}, rounds: [], activeRound: null }
  await bridge.chrome.storage.local.set({ 'aibs-session': session })
  session.rounds.push({ id: 'must-not-leak' })
  const stored = await bridge.chrome.storage.local.get('aibs-session')
  assert.equal(stored['aibs-session'].rounds.length, 0)
  assert.equal(states.length, 1)
  assert.equal(states[0].topicId, 'default')
  assert.equal(states[0].session.id, 'session-1')
})

test('runtime dispatch waits for an asynchronous response', async () => {
  const { bridge } = createBridge()
  bridge.runtimeListeners.add((message, _sender, sendResponse) => {
    setTimeout(() => sendResponse({ ok: true, echoed: message.type }), 10)
    return true
  })
  assert.deepEqual(await bridge.dispatch({ type: 'TEST' }), { ok: true, echoed: 'TEST' })
})
