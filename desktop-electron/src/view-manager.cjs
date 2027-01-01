const { WebContentsView, shell } = require('electron')

const TOOLBAR_HEIGHT = 48

class ViewManager {
  constructor({ window, workspace, toolbar, sites, onChange }) {
    this.window = window
    this.workspace = workspace
    this.toolbar = toolbar
    this.sites = sites
    this.onChange = onChange
    this.views = new Map()
    this.activeTabId = null
    window.contentView.addChildView(toolbar)
    window.contentView.addChildView(workspace)
    window.on('resize', () => this.layout())
    this.layout()
    this.showWorkspace()
  }

  agentIdForUrl(url) {
    try {
      const hostname = new URL(url).hostname
      return Object.values(this.sites).find((site) => hostname === site.match || hostname.endsWith(`.${site.match}`))?.id || 'web'
    } catch {
      return 'web'
    }
  }

  getViews() {
    return [...this.views.values()].filter((view) => !view.webContents.isDestroyed())
  }

  async createView(url, active = false) {
    const agentId = this.agentIdForUrl(url)
    const existing = this.getViews().find((view) => view.__aibsAgentId === agentId)
    if (existing) {
      existing.__aibsLastAccessed = Date.now()
      // Keep one renderer per AI seat. Reopening a seat only reveals its view;
      // an identical target URL must not reload the page or lose its login state.
      const alreadyLoadingTarget = existing.webContents.isLoading() && existing.__aibsRequestedUrl === url
      if (existing.webContents.getURL() !== url && !alreadyLoadingTarget) {
        existing.__aibsRequestedUrl = url
        void existing.webContents.loadURL(url).catch(() => this.publish())
      }
      if (active) this.activateView(existing)
      this.publish()
      return existing
    }

    const view = new WebContentsView({
      webPreferences: {
        partition: `persist:aibs-${agentId}`,
        backgroundThrottling: false,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    const tabId = view.webContents.id
    view.__aibsAgentId = agentId
    view.__aibsLastAccessed = Date.now()
    view.__aibsRequestedUrl = url
    this.views.set(tabId, view)
    this.window.contentView.addChildView(view)
    view.setVisible(false)
    view.webContents.setWindowOpenHandler(() => ({
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 1100,
        height: 800,
        autoHideMenuBar: true,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
      },
    }))
    view.webContents.on('did-navigate', () => this.publish())
    view.webContents.on('did-navigate-in-page', () => this.publish())
    view.webContents.on('page-title-updated', () => this.publish())
    view.webContents.on('destroyed', () => {
      // webContents is no longer readable inside its destroyed event.
      this.views.delete(tabId)
      if (this.activeTabId === tabId) {
        if (!this.window.isDestroyed() && !this.workspace.webContents.isDestroyed()) this.showWorkspace()
        else this.activeTabId = null
      }
      this.publish()
    })
    void view.webContents.loadURL(url).catch(() => this.publish())
    if (active) this.activateView(view)
    this.publish()
    return view
  }

  async updateView(view, url) {
    if (view.webContents.getURL() !== url) {
      view.__aibsRequestedUrl = url
      await view.webContents.loadURL(url)
    }
    this.publish()
  }

  activateView(view) {
    if (!view || view.webContents.isDestroyed()) return
    this.activeTabId = view.webContents.id
    view.__aibsLastAccessed = Date.now()
    for (const candidate of this.getViews()) {
      const active = candidate === view
      candidate.__aibsActive = active
      candidate.setVisible(active)
    }
    this.workspace.setVisible(false)
    this.layout()
    this.window.show()
    this.window.focus()
    view.webContents.focus()
    this.publish()
  }

  activateTab(tabId) {
    this.activateView(this.views.get(Number(tabId)))
  }

  showWorkspace() {
    this.activeTabId = null
    for (const view of this.getViews()) {
      view.__aibsActive = false
      view.setVisible(false)
    }
    this.workspace.setVisible(true)
    this.layout()
    this.workspace.webContents.focus()
    this.publish()
  }

  focusWindow() {
    this.window.show()
    this.window.focus()
  }

  layout() {
    if (this.window.isDestroyed()) return
    const { width, height } = this.window.getContentBounds()
    this.toolbar.setBounds({ x: 0, y: 0, width, height: TOOLBAR_HEIGHT })
    const bounds = { x: 0, y: TOOLBAR_HEIGHT, width, height: Math.max(0, height - TOOLBAR_HEIGHT) }
    this.workspace.setBounds(bounds)
    for (const view of this.getViews()) view.setBounds(bounds)
  }

  getState() {
    return {
      activeTabId: this.activeTabId,
      tabs: this.getViews().map((view) => ({
        id: view.webContents.id,
        agentId: view.__aibsAgentId,
        title: view.webContents.getTitle(),
        url: view.webContents.getURL(),
        lastAccessed: view.__aibsLastAccessed,
      })).sort((a, b) => a.lastAccessed - b.lastAccessed),
    }
  }

  publish() {
    this.onChange?.(this.getState())
  }

  async openActiveInSystemBrowser() {
    const view = this.views.get(this.activeTabId)
    const url = view?.webContents.getURL()
    if (url && /^https:\/\//i.test(url)) await shell.openExternal(url)
  }
}

module.exports = { TOOLBAR_HEIGHT, ViewManager }
