const fs = require('node:fs')
const path = require('node:path')
const { bootstrapSource, dispatchSource, executeInPage } = require('./page-bridge.cjs')

function matchesPattern(pattern, url) {
  const expression = String(pattern)
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
  return new RegExp(`^${expression}$`).test(url)
}

function clone(value) {
  return value === undefined ? undefined : structuredClone(value)
}

class ChromeApiBridge {
  constructor(options) {
    this.extensionRoot = options.extensionRoot
    this.getViews = options.getViews
    this.createView = options.createView
    this.activateView = options.activateView
    this.updateView = options.updateView
    this.focusWindow = options.focusWindow
    this.onState = options.onState || (() => {})
    this.onEvent = options.onEvent || (() => {})
    this.storagePath = options.storagePath
    this.runtimeListeners = new Set()
    this.injectionTasks = new Map()
    this.writeQueue = Promise.resolve()
    this.data = this.readStorage()
    this.sources = {
      selectors: fs.readFileSync(path.join(this.extensionRoot, 'config/selectors.js'), 'utf8'),
      adapter: fs.readFileSync(path.join(this.extensionRoot, 'lib/adapter.js'), 'utf8'),
      content: fs.readFileSync(path.join(this.extensionRoot, 'content.js'), 'utf8'),
    }
    this.chrome = this.createChromeApi()
  }

  readStorage() {
    try {
      return JSON.parse(fs.readFileSync(this.storagePath, 'utf8'))
    } catch {
      return {}
    }
  }

  createChromeApi() {
    const bridge = this
    return {
      storage: {
        local: {
          async get(keys) {
            if (keys === null || keys === undefined) return clone(bridge.data)
            if (typeof keys === 'string') return { [keys]: clone(bridge.data[keys]) }
            if (Array.isArray(keys)) {
              return Object.fromEntries(keys.filter((key) => key in bridge.data).map((key) => [key, clone(bridge.data[key])]))
            }
            const result = {}
            for (const [key, fallback] of Object.entries(keys || {})) {
              result[key] = key in bridge.data ? clone(bridge.data[key]) : clone(fallback)
            }
            return result
          },
          async set(values) {
            const previous = clone(bridge.data)
            Object.assign(bridge.data, clone(values))
            await bridge.persistStorage()
            bridge.publishStorageStates(previous, values)
          },
        },
      },
      runtime: {
        onMessage: {
          addListener(listener) {
            bridge.runtimeListeners.add(listener)
          },
        },
        onInstalled: { addListener() {} },
        onStartup: { addListener() {} },
        getURL(file) {
          return path.join(bridge.extensionRoot, file)
        },
        sendMessage(message) {
          return bridge.emitRuntimeMessage(message)
        },
      },
      tabs: {
        async get(tabId) {
          return bridge.toTab(bridge.requireView(tabId))
        },
        async query(query = {}) {
          let views = bridge.getViews()
          if (query.active !== undefined) {
            views = views.filter((view) => bridge.toTab(view).active === query.active)
          }
          if (query.url) {
            const patterns = Array.isArray(query.url) ? query.url : [query.url]
            views = views.filter((view) => patterns.some((pattern) => matchesPattern(pattern, view.webContents.getURL())))
          }
          return views.map((view) => bridge.toTab(view))
        },
        async create({ url, active = false }) {
          const view = await bridge.createView(url, active)
          return bridge.toTab(view)
        },
        async update(tabId, properties) {
          const view = bridge.requireView(tabId)
          if (properties.url) await bridge.updateView(view, properties.url)
          if (properties.active) bridge.activateView(view)
          return bridge.toTab(view)
        },
        async sendMessage(tabId, message) {
          return bridge.sendTabMessage(bridge.requireView(tabId), message)
        },
      },
      scripting: {
        async executeScript({ target }) {
          await bridge.ensureInjected(bridge.requireView(target.tabId))
          return [{ result: true }]
        },
      },
      windows: {
        async update() {
          bridge.focusWindow()
        },
      },
      action: { onClicked: { addListener() {} } },
      sidePanel: { setPanelBehavior: async () => {} },
    }
  }

  start() {
    globalThis.chrome = this.chrome
    const backgroundPath = path.join(this.extensionRoot, 'background.js')
    delete require.cache[backgroundPath]
    require(backgroundPath)
    return this
  }

  async persistStorage() {
    const snapshot = JSON.stringify(this.data, null, 2)
    this.writeQueue = this.writeQueue.catch(() => {}).then(async () => {
      await fs.promises.mkdir(path.dirname(this.storagePath), { recursive: true })
      const temporary = `${this.storagePath}.tmp`
      await fs.promises.writeFile(temporary, snapshot, 'utf8')
      await fs.promises.rename(temporary, this.storagePath)
    })
    return this.writeQueue
  }

  publishStorageStates(previous, values) {
    if (Object.hasOwn(values, 'aibs-session')) {
      if (JSON.stringify(previous['aibs-session']) !== JSON.stringify(this.data['aibs-session'])) {
        this.onState('default', clone(this.data['aibs-session']))
      }
    }
    if (!Object.hasOwn(values, 'aibs-workspaces')) return
    const before = previous['aibs-workspaces'] || {}
    const after = this.data['aibs-workspaces'] || {}
    for (const topicId of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (JSON.stringify(before[topicId]) === JSON.stringify(after[topicId])) continue
      if (after[topicId]) this.onState(topicId, clone(after[topicId]))
    }
  }

  requireView(tabId) {
    const view = this.getViews().find((candidate) => candidate.webContents.id === Number(tabId))
    if (!view || view.webContents.isDestroyed()) throw new Error('对应内嵌网页已关闭。')
    return view
  }

  toTab(view) {
    return {
      id: view.webContents.id,
      windowId: 1,
      url: view.webContents.getURL(),
      status: view.webContents.isLoading() ? 'loading' : 'complete',
      active: Boolean(view.__aibsActive),
      lastAccessed: view.__aibsLastAccessed || 0,
    }
  }

  async ensureInjected(view) {
    const tabId = view.webContents.id
    if (this.injectionTasks.has(tabId)) return this.injectionTasks.get(tabId)
    const task = (async () => {
      const ready = await executeInPage(view, `Boolean(globalThis.AIBS_ADAPTER && globalThis.__AIBS_ELECTRON_LISTENER_INSTALLED__)`).catch(() => false)
      if (ready) return
      await executeInPage(view, bootstrapSource)
      await executeInPage(view, this.sources.selectors)
      await executeInPage(view, this.sources.adapter)
      await executeInPage(view, `(() => {
        if (globalThis.__AIBS_ELECTRON_LISTENER_INSTALLED__) return
        ${this.sources.content}
        globalThis.__AIBS_ELECTRON_LISTENER_INSTALLED__ = true
      })()`)
    })().finally(() => this.injectionTasks.delete(tabId))
    this.injectionTasks.set(tabId, task)
    return task
  }

  async sendTabMessage(view, message) {
    await this.ensureInjected(view)
    const envelope = await executeInPage(view, dispatchSource(message))
    for (const event of envelope.events || []) await this.emitRuntimeMessage(event)
    if (envelope.response === undefined) throw new Error('网页适配器没有返回结果。')
    return envelope.response
  }

  emitRuntimeMessage(message) {
    this.onEvent(message)
    return new Promise((resolve, reject) => {
      let settled = false
      let asynchronous = false
      const sendResponse = (response) => {
        if (settled) return
        settled = true
        resolve(response)
      }
      try {
        for (const listener of this.runtimeListeners) {
          if (listener(message, { id: 'aibs-electron' }, sendResponse) === true) asynchronous = true
        }
        if (!asynchronous && !settled) {
          settled = true
          resolve({ ok: true })
        }
      } catch (error) {
        reject(error)
      }
    })
  }

  dispatch(message) {
    return this.emitRuntimeMessage(message)
  }
}

module.exports = { ChromeApiBridge, matchesPattern }
