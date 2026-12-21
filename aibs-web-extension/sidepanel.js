const AGENTS = {
  deepseek: { name: 'D', model: 'DeepSeek' },
  kimi: { name: 'K', model: 'Kimi' },
}
const promptInput = document.querySelector('#prompt')
const askButton = document.querySelector('#ask')
const thread = document.querySelector('#thread')
const empty = document.querySelector('#empty')
const notice = document.querySelector('#notice')
let session = { rounds: [], activeRound: null }
let copiedTimer

function message(type, payload = {}) {
  return chrome.runtime.sendMessage({ type, ...payload })
}

function showNotice(text = '') {
  notice.textContent = text
  notice.hidden = !text
}

function button(label, onClick) {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = 'text-button'
  element.textContent = label
  element.addEventListener('click', onClick)
  return element
}

async function copyText(text, trigger) {
  await navigator.clipboard.writeText(text)
  const previous = trigger.textContent
  trigger.textContent = '已复制'
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => { trigger.textContent = previous }, 1200)
}

function enhanceCodeBlocks(container) {
  container.querySelectorAll('.segment-code').forEach((block) => {
    const header = block.querySelector('.segment-code-header-content')
    const code = block.querySelector('pre code')
    if (!header || !code || header.querySelector('.code-copy')) return
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.className = 'code-copy'
    copy.title = '复制代码'
    copy.setAttribute('aria-label', '复制代码')
    copy.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8h11v11H8zM5 16H4V4h12v1" /></svg>'
    copy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(code.innerText)
      copy.classList.add('copied')
      copy.title = '已复制'
      copy.setAttribute('aria-label', '已复制')
      copy.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>'
      setTimeout(() => {
        copy.classList.remove('copied')
        copy.title = '复制代码'
        copy.setAttribute('aria-label', '复制代码')
        copy.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8h11v11H8zM5 16H4V4h12v1" /></svg>'
      }, 1200)
    })
    header.append(copy)
  })
}

function answerCard(agentId, answer = { status: 'idle', text: '', html: '', error: '', url: '' }) {
  const agent = AGENTS[agentId]
  const card = document.createElement('article')
  card.className = 'answer-card'
  card.dataset.agent = agentId

  const header = document.createElement('header')
  header.className = 'answer-header'
  const avatar = document.createElement('span')
  avatar.className = 'agent-avatar'
  avatar.textContent = agent.name
  const name = document.createElement('div')
  name.className = 'agent-name'
  const strong = document.createElement('strong')
  strong.textContent = agent.name
  const model = document.createElement('span')
  model.textContent = agent.model
  name.append(strong, model)
  const status = document.createElement('span')
  const statusName = { idle: '等待', running: '思考中', done: '已完成', error: '需处理' }[answer.status] || '等待'
  status.className = `status ${answer.status}`
  status.textContent = statusName
  header.append(avatar, name, status)

  const text = document.createElement('div')
  text.className = `answer-text ${answer.status === 'running' ? 'streaming' : ''}`
  if (answer.html) {
    text.innerHTML = DOMPurify.sanitize(answer.html, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'button', 'input', 'textarea', 'select', 'svg', 'canvas'],
      FORBID_ATTR: ['style'],
    })
    text.querySelectorAll('a').forEach((link) => {
      link.target = '_blank'
      link.rel = 'noreferrer noopener'
    })
    enhanceCodeBlocks(text)
  } else {
    text.textContent = answer.text || (answer.status === 'running' ? '正在打开网页并等待回答…' : '尚未收到回答')
  }
  card.append(header, text)

  if (answer.error) {
    const error = document.createElement('p')
    error.className = 'answer-error'
    error.textContent = answer.error
    card.append(error)
  }

  const actions = document.createElement('div')
  actions.className = 'answer-actions'
  actions.append(button('打开网页', async () => {
    const result = await message('AIBS_OPEN_TAB', { agentId })
    if (!result?.ok) showNotice(result?.error || '无法打开网页。')
  }))
  if (answer.text) {
    actions.append(button('复制回答', (event) => copyText(answer.text, event.currentTarget)))
  }
  card.append(actions)
  return card
}

function render() {
  const rounds = [...session.rounds]
  if (session.activeRound) rounds.push(session.activeRound)
  thread.replaceChildren()
  empty.hidden = rounds.length > 0

  for (const round of rounds) {
    const section = document.createElement('section')
    section.className = 'round'
    const prompt = document.createElement('div')
    prompt.className = 'user-prompt'
    prompt.textContent = round.prompt
    const answers = document.createElement('div')
    answers.className = 'answers'
    for (const agentId of Object.keys(AGENTS)) {
      answers.append(answerCard(agentId, round.answers[agentId]))
    }
    section.append(prompt, answers)
    thread.append(section)
  }
  const running = Boolean(session.activeRound)
  askButton.disabled = running || !promptInput.value.trim()
  askButton.textContent = running ? 'D、K 思考中…' : '同时问 D、K'
}

async function refresh() {
  const result = await message('AIBS_GET_STATE')
  if (result?.ok) {
    session = result.session
    render()
  }
}

async function ask() {
  const prompt = promptInput.value.trim()
  if (!prompt || session.activeRound) return
  showNotice()
  askButton.disabled = true
  const result = await message('AIBS_ASK', { prompt })
  if (!result?.ok && result?.error) showNotice(result.error)
  promptInput.value = ''
  await refresh()
  window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })
}

promptInput.addEventListener('input', render)
promptInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    void ask()
  }
})
askButton.addEventListener('click', () => void ask())
document.querySelector('#new-session').addEventListener('click', async () => {
  showNotice()
  const result = await message('AIBS_NEW')
  if (!result?.ok) showNotice(result?.error || '新建讨论失败。')
  await refresh()
})
document.querySelector('#diagnose').addEventListener('click', async () => {
  showNotice('正在检测两个网页…')
  const result = await message('AIBS_DIAGNOSE')
  if (!result?.results) {
    showNotice(result?.error || '检测失败。')
    return
  }
  showNotice(result.results.map((item) => {
    const name = AGENTS[item.agentId].name
    return item.ok ? `${name}：网页就绪` : `${name}：${item.error || '请登录并打开对话页'}`
  }).join('\n'))
  await refresh()
})
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes['aibs-session']) {
    session = changes['aibs-session'].newValue
    render()
  }
})
void refresh()
