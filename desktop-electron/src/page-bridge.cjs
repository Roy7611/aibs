const PAGE_WORLD_ID = 47653

// Run the existing extension content script in an isolated world. The third-party
// page receives neither Node.js access nor an Electron preload bridge.
const bootstrapSource = String.raw`(() => {
  if (globalThis.__AIBS_ELECTRON_CONTENT__) return true
  const listeners = new Set()
  const events = []
  globalThis.chrome = {
    runtime: {
      onMessage: {
        addListener(listener) {
          listeners.add(listener)
        },
      },
      sendMessage(message) {
        events.push(message)
        return Promise.resolve()
      },
    },
  }
  globalThis.__AIBS_ELECTRON_DISPATCH__ = (message) => new Promise((resolve, reject) => {
    let settled = false
    const sendResponse = (response) => {
      if (settled) return
      settled = true
      resolve(response)
    }
    try {
      for (const listener of listeners) listener(message, { id: 'aibs-electron' }, sendResponse)
    } catch (error) {
      reject(error)
    }
  })
  globalThis.__AIBS_ELECTRON_DRAIN__ = () => events.splice(0)
  globalThis.__AIBS_ELECTRON_CONTENT__ = true
  return true
})()`

function executeInPage(view, code) {
  if (!view || view.webContents.isDestroyed()) throw new Error('网页已关闭。')
  return view.webContents.executeJavaScriptInIsolatedWorld(PAGE_WORLD_ID, [{ code }], true)
}

function dispatchSource(message) {
  return `(async () => {
    const response = await globalThis.__AIBS_ELECTRON_DISPATCH__(${JSON.stringify(message)})
    const events = globalThis.__AIBS_ELECTRON_DRAIN__()
    return { response, events }
  })()`
}

module.exports = { PAGE_WORLD_ID, bootstrapSource, dispatchSource, executeInPage }
