const workspaceButton = document.querySelector('#workspace')
const externalButton = document.querySelector('#external')
const status = document.querySelector('#status')
const extraTabs = document.querySelector('#extra-tabs')
const agentButtons = new Map([...document.querySelectorAll('[data-agent]')].map((button) => [button.dataset.agent, button]))
let current = { activeTabId: null, tabs: [] }

workspaceButton.addEventListener('click', () => window.aibsElectron.showWorkspace())
for (const [agentId, button] of agentButtons) {
  button.addEventListener('click', () => window.aibsElectron.openAgent(agentId))
}
externalButton.addEventListener('click', () => {
  const active = current.tabs.find((tab) => tab.id === current.activeTabId)
  if (active?.url) window.aibsElectron.openExternal(active.url)
})

function render(state) {
  current = state
  workspaceButton.classList.toggle('active', !state.activeTabId)
  for (const button of agentButtons.values()) button.classList.remove('active')
  extraTabs.replaceChildren()
  for (const tab of state.tabs) {
    const fixed = agentButtons.get(tab.agentId)
    if (fixed) {
      fixed.classList.toggle('active', tab.id === state.activeTabId)
      fixed.title = tab.url
      continue
    }
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = tab.title || tab.agentId
    button.title = tab.url
    button.classList.toggle('active', tab.id === state.activeTabId)
    button.addEventListener('click', () => window.aibsElectron.showTab(tab.id))
    extraTabs.append(button)
  }
  const active = state.tabs.find((tab) => tab.id === state.activeTabId)
  externalButton.hidden = !active
  status.textContent = active ? `${active.title || active.agentId} · 可直接登录或完成页面验证` : `内嵌网页实验版 · 已打开 ${state.tabs.length} 个网页`
}

window.aibsElectron.listTabs().then(render)
window.aibsElectron.onTabsChanged(render)
