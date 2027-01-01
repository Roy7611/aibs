(() => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const visible = (element) => {
    if (!element || !(element.offsetWidth || element.offsetHeight || element.getClientRects().length)) return false
    const style = getComputedStyle(element)
    return style.display !== 'none' && style.visibility !== 'hidden'
  }

  function matchesSite(site) {
    const hostnameMatches = location.hostname === site.match || location.hostname.endsWith(`.${site.match}`)
    return hostnameMatches && (!site.path || location.pathname === site.path || (site.pathPrefix && location.pathname.startsWith(`${site.path}/`)))
  }

  function siteForPage() {
    const testSite = document.documentElement.dataset.aibsSite
    if (testSite && globalThis.AIBS_SITES[testSite]) return globalThis.AIBS_SITES[testSite]
    return Object.values(globalThis.AIBS_SITES).find(matchesSite)
  }

  function installOutgoingMessageStyle(site) {
    const selectors = site?.selectors?.outgoing || []
    if (!selectors.length || document.querySelector('style[data-aibs-outgoing-format]')) return
    const style = document.createElement('style')
    style.dataset.aibsOutgoingFormat = ''
    style.textContent = `${selectors.join(',\n')} {\n  white-space: pre-wrap !important;\n  overflow-wrap: anywhere;\n}`
    document.documentElement.appendChild(style)
  }

  function query(site, group) {
    for (const selector of site.selectors[group] || []) {
      try {
        const elements = [...document.querySelectorAll(selector)].filter(visible)
        if (elements.length) return elements
      } catch {
        // Ignore an outdated selector and continue with the next known variant.
      }
    }
    return []
  }

  function semanticInput(site, preferred = []) {
    const candidates = [...new Set([...preferred, ...document.querySelectorAll("textarea, [contenteditable='true'], [contenteditable='plaintext-only'], [role='textbox']")])]
      .filter((element) => {
        if (!visible(element) || element.disabled || element.readOnly || element.getAttribute('aria-disabled') === 'true' || element.getAttribute('aria-readonly') === 'true') return false
        return element instanceof HTMLTextAreaElement || element.isContentEditable
      })
    const scored = candidates.map((element, index) => {
      const technicalName = [element.id, element.getAttribute('name'), element.getAttribute('data-testid')].filter(Boolean).join(' ')
      let score = 0
      if (preferred.includes(element)) score += 20
      if (element.getAttribute('role') === 'textbox') score += 5
      if (element.isContentEditable) score += 4
      if (element instanceof HTMLTextAreaElement) score += 3
      if (/(?:prompt|composer|message|chat|editor|input)/i.test(technicalName)) score += 4
      if (element.closest('main, form')) score += 3
      if (element.closest('nav, aside, header, [role="search"], form[role="search"]') || element.getAttribute('role') === 'searchbox' || element.type === 'search') score -= 30
      return { element, score, index }
    }).filter((item) => item.score > 0)
    scored.sort((left, right) => right.score - left.score || right.index - left.index)
    return scored[0]?.element || null
  }

  function findInput(site) {
    const preferred = []
    for (const selector of site.selectors.input || []) {
      try { preferred.push(...document.querySelectorAll(selector)) } catch { /* Continue after an outdated selector. */ }
    }
    return semanticInput(site, preferred)
  }

  const SEND_LABEL = /^(?:发送|發送|送出|send|submit|送信|전송|envoyer|senden|enviar|отправить|إرسال|invia|verzenden|gửi|ส่ง|kirim|gönder|wyślij|भेजें)/i
  const SEND_TECHNICAL_NAME = /(?:^|[-_])(send|submit)(?:$|[-_])/i
  const UNSAFE_SEND_LABEL = /停止|取消|附件|上传|上傳|语音|語音|麦克风|麥克風|stop|cancel|attach|upload|voice|microphone|送信停止|キャンセル|전송 중지|취소|annuler|abbrechen|cancelar|отмена|إلغاء/i

  function semanticSend(editor) {
    if (!editor) return null
    const form = editor.closest('form')
    const editorRect = editor.getBoundingClientRect()
    const candidates = [...document.querySelectorAll("button, [role='button'], input[type='submit']")]
      .filter((element) => visible(element) && !disabled(element) && !editor.contains(element))
    const scored = candidates.map((element, index) => {
      const label = [element.getAttribute('aria-label'), element.getAttribute('title'), element.innerText].filter(Boolean).join(' ').trim()
      const technicalName = [element.id, element.getAttribute('name'), element.getAttribute('data-testid')].filter(Boolean).join(' ')
      const rect = element.getBoundingClientRect()
      const nearby = Math.abs(rect.top - editorRect.top) < 320 && Math.abs(rect.left - editorRect.left) < Math.max(editorRect.width + 360, 720)
      let score = 0
      if (element.type === 'submit') score += 12
      if (SEND_TECHNICAL_NAME.test(technicalName)) score += 12
      if (SEND_LABEL.test(label)) score += 12
      if (form && form.contains(element)) score += 5
      if (nearby) score += 3
      if (UNSAFE_SEND_LABEL.test(`${label} ${technicalName}`)) score -= 30
      return { element, score, index }
    }).filter((item) => item.score >= 12)
    scored.sort((left, right) => right.score - left.score || right.index - left.index)
    return scored[0]?.element || null
  }

  function disabled(element) {
    return Boolean(element?.disabled || element?.getAttribute('aria-disabled') === 'true' || /(?:^|\s)(?:disabled|ds-button--disabled|SendButton_disabled__\S+)(?=\s|$)/.test(element?.className || ''))
  }

  async function waitForInput(site, timeout = 30000) {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      const input = findInput(site)
      if (input) return input
      if (/\/(?:sign_in|login)/i.test(location.pathname)) {
        const error = new Error(`请先在此浏览器登录 ${site.model}，然后回到圆桌重新提问。`)
        error.code = 'not_logged_in'
        throw error
      }
      await sleep(400)
    }
    const error = new Error(`没有找到 ${site.model} 的输入框。请确认已登录并打开对话页；若网页已改版，需要更新适配器。`)
    error.code = 'dom_error'
    throw error
  }

  async function fillEditor(editor, text, site) {
    editor.focus()
    if (editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement) {
      if (editor.hasAttribute('data-octane-signal-control')) {
        // ChatGPT's Octane composer keeps its own input state and listens for
        // beforeinput before enabling submit. Fall through to a native value
        // update when the composer does not consume the insertion itself.
        const allowed = editor.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: text,
        }))
        if (!allowed) {
          editor.dispatchEvent(new Event('change', { bubbles: true }))
          return
        }
      }
      const prototype = editor instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(editor, text)
      editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
      editor.dispatchEvent(new Event('change', { bubbles: true }))
      return
    }

    const selection = window.getSelection()
    const range = document.createRange()
    range.selectNodeContents(editor)
    selection.removeAllRanges()
    selection.addRange(range)
    if (editor.hasAttribute('data-slate-editor')) {
      // Slate owns the editor state. A synthetic beforeinput lets Slate replace
      // the selected document and enable its native send button.
      const allowed = editor.dispatchEvent(new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: text,
      }))
      if (!allowed) return
    }
    const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    if (site.id === 'claude' && editor.classList.contains('ProseMirror')) {
      // Claude's TipTap/ProseMirror composer accepts native plain-text insertion.
      // This preserves line breaks and triggers its own input state so the free
      // web composer enables the same Send button used by a human.
      document.execCommand('insertText', false, text)
      if ((editor.innerText || '').trim()) return
    }
    document.execCommand('insertHTML', false, escaped.replace(/\r?\n/g, '<br>'))
    if (!(editor.innerText || '').includes(text)) {
      editor.textContent = text
      editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
    }
  }

  function editorText(editor) {
    if (!editor) return ''
    return editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement
      ? editor.value
      : editor.innerText || editor.textContent || ''
  }

  function submissionBlocker(site) {
    if (site.id !== 'kimi') return null
    const pageText = String(document.body?.innerText || '').slice(0, 30000)
    if (/微信扫码登录|手机号码登录|企业\s*SSO\s*登录/i.test(pageText)) {
      const error = new Error('Kimi 已打开登录窗口，本次问题未发送。请在该页面完成登录，然后回到工作台点【重问一次】。')
      error.code = 'not_logged_in'
      return error
    }
    const paymentPage = /\/(?:membership\/pricing|settings\/subscription)(?:\/|$)/.test(location.pathname)
    if (paymentPage || /支付宝扫码支付|大额支付推荐使用支付宝|支付即表示你已阅读/.test(pageText)) {
      const error = new Error('Kimi 已打开订阅或充值页面，本次问题未确认发送。请检查账号额度或更换可用账号后再试。')
      error.code = 'payment_required'
      return error
    }
    return null
  }

  async function clickSend(site, editor, baselineResponseCount, timeout = site.id === 'chatgpt' ? 30000 : 10000) {
    const started = Date.now()
    let button
    while (Date.now() - started < timeout) {
      button = query(site, 'send').find((element) => !disabled(element)) || semanticSend(editor)
      if (button) break
      await sleep(200)
    }
    if (!button || !editorText(editor).trim()) {
      const error = new Error(`${site.model} 的发送按钮仍不可用，问题可能没有正确填入。`)
      error.code = 'send_failed'
      throw error
    }

    const initialUrl = location.href
    const submitted = () => {
      const blocker = submissionBlocker(site)
      if (blocker) throw blocker
      if (location.href !== initialUrl) return true
      if (responses(site).length > baselineResponseCount || generating(site)) return true
      const currentEditor = editor.isConnected ? editor : findInput(site)
      return Boolean(currentEditor && !editorText(currentEditor).trim())
    }
    const confirmSubmission = async (duration) => {
      const confirmationStarted = Date.now()
      while (Date.now() - confirmationStarted < duration) {
        if (submitted()) return true
        await sleep(250)
      }
      await sleep(500)
      return submitted()
    }

    // A tool/attachment menu can consume the first click without submitting.
    // Never report "thinking" until the page shows a real submission signal.
    const attempts = site.id === 'google' ? 2 : 1
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (attempt) {
        editor.focus()
        await sleep(300)
        button = query(site, 'send').find((element) => !disabled(element)) || semanticSend(editor)
      }
      if (!button) break
      button.click()
      if (await confirmSubmission(site.id === 'google' ? 5000 : 3500)) return
    }
    const error = new Error(`${site.model} 未确认问题已发送，已停止等待。请在原网页检查输入框菜单、登录状态或真人验证，再点【重问一次】。`)
    error.code = 'send_failed'
    throw error
  }

  const RESPONSE_UI_MARKERS = /\[突显文字(?:开始|结束)\]/g

  function cleanResponseText(text) {
    return String(text || '').replace(RESPONSE_UI_MARKERS, '').replace(/^\s*\n/gm, '').trim()
  }

  function responseTextHtml(text) {
    const output = document.createElement('template')
    for (const rawLine of cleanResponseText(text).split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line) continue
      const heading = /^(?:[一二三四五六七八九十]+、|\d+[.、]\s*)/.test(line)
      const node = document.createElement(heading ? 'h3' : 'p')
      node.textContent = line.replace(/\t/g, ' ｜ ')
      output.content.append(node)
    }
    return output.innerHTML
  }

  function responseHtml(element) {
    const clone = element.cloneNode(true)
    clone.querySelectorAll('[style]').forEach((node) => {
      if (node.style.opacity === '0' || node.style.display === 'none' || node.style.visibility === 'hidden') node.remove()
    })
    const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT)
    const textNodes = []
    while (walker.nextNode()) textNodes.push(walker.currentNode)
    for (const node of textNodes) node.textContent = node.textContent.replace(RESPONSE_UI_MARKERS, '')
    return cleanResponseText(clone.textContent) ? clone.innerHTML : responseTextHtml(element.innerText)
  }

  function responseDetails(site) {
    return query(site, 'response').map((element) => ({
      text: cleanResponseText(element.innerText),
      html: responseHtml(element),
    })).filter((item) => item.text)
  }

  function responses(site) {
    return responseDetails(site).map((item) => item.text)
  }

  function generating(site) {
    // DeepSeek's enabled circular send button means idle, not generating.
    // With no reliable stop control, use answer stability as the completion signal.
    if (site.id === 'deepseek') return false
    return query(site, 'completion').some((element) => !disabled(element) || site.id === 'kimi')
  }

  async function uploadAttachments(site, attachments) {
    if (!attachments?.length) return
    const input = [...document.querySelectorAll("input[type='file']")].find((element) => !element.disabled)
    if (!input) {
      const error = new Error(`${site.model} 当前网页没有可用的附件入口，请先在原网页上传文件，或移除附件后重试。`)
      error.code = 'attachments_unsupported'
      throw error
    }
    const transfer = new DataTransfer()
    for (const attachment of attachments.slice(0, 3)) {
      const binary = atob(attachment.data)
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
      transfer.items.add(new File([bytes], attachment.name, { type: attachment.type || 'application/octet-stream' }))
    }
    if (!input.multiple && transfer.files.length > 1) {
      const error = new Error(`${site.model} 当前网页一次只能上传一个附件，请减少文件后重试。`)
      error.code = 'attachments_unsupported'
      throw error
    }
    input.files = transfer.files
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await sleep(800)
  }

  async function runAgent(prompt, onProgress = () => {}, attachments = []) {
    const site = siteForPage()
    if (!site) throw new Error('当前页面不是受支持的 AI 对话页，请从工作台重新打开对应席位。')
    const editor = await waitForInput(site)
    const baseline = responses(site)
    await uploadAttachments(site, attachments)
    await fillEditor(editor, prompt, site)
    await clickSend(site, editor, baseline.length)
    onProgress({ phase: 'thinking' })

    const started = Date.now()
    let latest = ''
    let latestHtml = ''
    let lastChange = Date.now()
    let sawGeneration = false
    let sawAnswer = false

    while (Date.now() - started < 240000) {
      const current = responseDetails(site)
      const candidateDetail = current.at(-1)
      const candidate = candidateDetail?.text || ''
      const hasNewAnswer = current.length > baseline.length || (candidate && candidate !== baseline.at(-1))
      const isGenerating = generating(site)
      sawGeneration ||= isGenerating

      if (hasNewAnswer && candidate !== latest) {
        latest = candidate
        latestHtml = candidateDetail?.html || ''
        lastChange = Date.now()
        sawAnswer = true
        onProgress({ text: latest, html: latestHtml, phase: 'streaming' })
      }

      if (sawAnswer && latest) {
        const generationFinished = sawGeneration && !isGenerating
        const fallbackFinished = !sawGeneration && Date.now() - lastChange > 4000 && Date.now() - started > 6000
        if (generationFinished || fallbackFinished) {
          await sleep(500)
          const finalDetail = responseDetails(site).at(-1)
          return {
            ok: true,
            text: finalDetail?.text || latest,
            html: finalDetail?.html || latestHtml,
            url: location.href,
          }
        }
      }
      await sleep(500)
    }

    const error = new Error(`${site.model} 的回答等待超时。可以打开网页确认是否仍在生成，或遇到登录、验证码和频率限制。`)
    error.code = 'timeout'
    error.partial = latest
    error.partialHtml = latestHtml
    throw error
  }

  function readLatest() {
    const site = siteForPage()
    if (!site) return { ok: false, error: '不支持的页面。' }
    const details = responseDetails(site)
    const latest = details.at(-1)
    return {
      ok: true,
      site: site.id,
      text: latest?.text || '',
      html: latest?.html || '',
      responseCount: details.length,
      generating: generating(site),
      url: location.href,
    }
  }

  function normalizedLabel(value) {
    return String(value || '').replace(/\s+/g, ' ').trim()
  }

  async function waitForValue(read, timeout = 10000, interval = 200) {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      const value = read()
      if (value) return value
      await sleep(interval)
    }
    return null
  }

  function projectSyncError(message) {
    const error = new Error(message)
    error.code = 'project_sync_failed'
    return error
  }

  function exactMenuItem(name) {
    const expected = normalizedLabel(name)
    return [...document.querySelectorAll("[role='menuitem']")].find((element) => visible(element) && normalizedLabel(element.innerText || element.textContent) === expected) || null
  }

  function hoverElement(element) {
    for (const type of ['pointerover', 'mouseover', 'mousemove']) {
      element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }))
    }
  }

  function kimiCurrentChat() {
    const chatId = location.pathname.match(/^\/chat\/([^/]+)/)?.[1]
    if (!chatId) return null
    return [...document.querySelectorAll('.next-sidebar-history-item[data-chat-drag-id]')]
      .find((element) => element.getAttribute('data-chat-drag-id') === chatId) || null
  }

  function kimiChatProject(chat = kimiCurrentChat()) {
    const wrap = chat?.closest('.next-sidebar-project-item-wrap')
    return {
      wrap,
      name: normalizedLabel(wrap?.querySelector('.next-sidebar-project-item__name')?.textContent),
    }
  }

  function kimiProject(name) {
    const expected = normalizedLabel(name)
    return [...document.querySelectorAll('.next-sidebar-project-item__name')]
      .find((element) => normalizedLabel(element.textContent) === expected)?.closest('.next-sidebar-project-item-wrap') || null
  }

  async function createKimiProject(projectName) {
    if (kimiProject(projectName)) return
    const createButton = await waitForValue(() => {
      try { return [...document.querySelectorAll("button[data-testid='sidebar-new-project']")].find(visible) || null } catch { return null }
    })
    if (!createButton) throw projectSyncError('没有找到 Kimi 的“新建项目”入口，已停止发送。请在 Kimi 中手动创建同名项目后重试。')
    createButton.click()
    const input = await waitForValue(() => {
      try { return [...document.querySelectorAll('form.project-create-form input.project-create-input, input.project-create-input')].find(visible) || null } catch { return null }
    })
    if (!input) throw projectSyncError('Kimi 项目创建页没有可用名称输入框，已停止发送。')
    await fillEditor(input, projectName, siteForPage())
    input.focus()
    for (const type of ['keydown', 'keyup']) {
      input.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
    }

    const confirmed = () => kimiProject(projectName)
      || (!/\/project\/create(?:\/|$)/.test(location.pathname)
        && normalizedLabel(document.querySelector("[data-testid='project-selector-trigger']")?.textContent) === projectName)
    let created = await waitForValue(confirmed, 6000)
    if (!created && input.isConnected && /\/project\/create(?:\/|$)/.test(location.pathname)) {
      const form = input.closest('form')
      if (form) {
        if (typeof form.requestSubmit === 'function') form.requestSubmit()
        else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      }
      created = await waitForValue(confirmed, 15000)
    }
    if (!created) throw projectSyncError(`未能确认 Kimi 项目“${projectName}”已创建，已停止发送，避免对话落入普通会话。`)
  }

  async function selectKimiNewChatProject(projectName) {
    const trigger = await waitForValue(() => {
      try { return [...document.querySelectorAll("button[data-testid='project-selector-trigger']")].find(visible) || null } catch { return null }
    })
    if (!trigger) throw projectSyncError('没有找到 Kimi 新会话的项目选择入口，已停止发送。')
    if (normalizedLabel(trigger.textContent) === projectName) return { ok: true, projectName }

    trigger.click()
    let option = await waitForValue(() => exactMenuItem(projectName), 8000)
    if (!option && kimiProject(projectName)) {
      throw projectSyncError(`Kimi 项目“${projectName}”已存在，但未能在新会话中选中，已停止发送。`)
    }
    if (!option) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
      await createKimiProject(projectName)
      const currentTrigger = document.querySelector("button[data-testid='project-selector-trigger']") || trigger
      if (normalizedLabel(currentTrigger.textContent) !== projectName) {
        currentTrigger.click()
        option = await waitForValue(() => exactMenuItem(projectName), 8000)
      }
    }
    if (option && normalizedLabel((document.querySelector("button[data-testid='project-selector-trigger']") || trigger).textContent) !== projectName) option.click()
    const selected = await waitForValue(() => {
      const current = document.querySelector("button[data-testid='project-selector-trigger']")
      return normalizedLabel(current?.textContent) === projectName ? current : null
    }, 12000)
    if (!selected) throw projectSyncError(`未能确认 Kimi 新会话已归入项目“${projectName}”，已停止发送。`)
    return { ok: true, projectName }
  }

  async function moveKimiChatToProject(projectName) {
    const chat = await waitForValue(kimiCurrentChat)
    if (!chat) throw projectSyncError('无法在 Kimi 侧栏定位当前会话，已停止发送。请展开会话列表后重试。')
    hoverElement(chat)
    const more = chat.querySelector("button[aria-label='更多']")
    if (!more) throw projectSyncError('没有找到 Kimi 当前会话的“更多”菜单，已停止发送。')
    if (more.getAttribute('aria-expanded') !== 'true') more.click()
    const move = await waitForValue(() => exactMenuItem('移至项目'), 6000)
    if (!move) throw projectSyncError('没有找到 Kimi 会话的“移至项目”操作，已停止发送。')
    hoverElement(move)
    const option = await waitForValue(() => exactMenuItem(projectName), 8000)
    if (!option) throw projectSyncError(`“移至项目”菜单中没有确认到“${projectName}”，已停止发送。`)
    option.click()
    const moved = await waitForValue(() => {
      const current = kimiChatProject()
      return current.wrap && current.name === projectName ? current : null
    }, 12000)
    if (!moved) throw projectSyncError(`未能确认当前 Kimi 会话已移入“${projectName}”，已停止发送。`)
    return { ok: true, projectName }
  }

  async function ensureKimiProject(projectName) {
    const site = siteForPage()
    const expected = normalizedLabel(projectName).slice(0, 120)
    if (!site || site.id !== 'kimi') return { ok: true, skipped: true }
    if (!expected) throw projectSyncError('项目名称不能为空。')

    if (/\/chat\/[^/]+/.test(location.pathname)) {
      const chat = await waitForValue(kimiCurrentChat)
      if (!chat) throw projectSyncError('无法在 Kimi 侧栏定位当前会话，已停止发送。请展开会话列表后重试。')
      // A conversation already manually placed in a project is an explicit user
      // mapping. Preserve it even when the external and internal names differ.
      const existingMapping = kimiChatProject(chat)
      if (existingMapping.wrap && existingMapping.name) {
        return { ok: true, projectName: existingMapping.name, existingMapping: true }
      }

      const originalChatId = location.pathname.match(/^\/chat\/([^/]+)/)?.[1]
      if (!kimiProject(expected)) {
        await createKimiProject(expected)
        // Project creation is an SPA route. Return to the original chat before
        // moving it; if Kimi performs a full navigation instead, fail safely.
        history.back()
        const returned = await waitForValue(() => location.pathname.includes(`/chat/${originalChatId}`) && kimiCurrentChat(), 12000)
        if (!returned) throw projectSyncError('项目已创建，但未能返回原 Kimi 会话完成归档，已停止发送。请手动移入项目后重试。')
      }
      return moveKimiChatToProject(expected)
    }

    if (/\/project\/create(?:\/|$)/.test(location.pathname)) {
      throw projectSyncError('Kimi 当前停留在项目创建页，已停止发送。请完成或取消创建后重试。')
    }
    return selectKimiNewChatProject(expected)
  }

  function controlText(element) {
    // Claude's icon font uses private-use characters that become visible text.
    return normalizedLabel(String(element?.innerText || element?.textContent || '').replace(/[\uE000-\uF8FF]/g, ''))
  }

  function exactControl(selector, name, root = document) {
    const expected = normalizedLabel(name)
    return [...root.querySelectorAll(selector)].find((element) => visible(element) && controlText(element) === expected) || null
  }

  function exactControlAny(selector, names, root = document) {
    for (const name of names) {
      const element = exactControl(selector, name, root)
      if (element) return element
    }
    return null
  }

  function closeTransientUi() {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
  }

  function projectIdFromChatGptUrl() {
    return location.pathname.match(/\/g\/(g-p-[^/]+)/)?.[1] || ''
  }

  function chatGptProject(projectName) {
    const roots = [...document.querySelectorAll('[data-app-action-sidebar-scroll], nav, aside')]
    const candidates = roots.flatMap((root) => [...root.querySelectorAll('a, button, [role="button"], span, div')])
      .filter((element) => visible(element) && !element.closest('[role="menu"], [role="dialog"]') && controlText(element) === projectName)
      .filter((element) => ![...element.children].some((child) => controlText(child) === projectName))
    return candidates[0] || null
  }

  function chatGptNewChatButton(projectName) {
    return [...document.querySelectorAll('button[aria-label]')].find((element) => {
      const label = normalizedLabel(element.getAttribute('aria-label'))
      return visible(element) && label.includes(projectName) && /开启新聊天|新建聊天|new chat/i.test(label)
    }) || null
  }

  function chatGptProjectContext(projectName) {
    if (!projectIdFromChatGptUrl()) return null
    const editorLabel = normalizedLabel(findInput(globalThis.AIBS_SITES.chatgpt)?.getAttribute('aria-label'))
    if (editorLabel.includes(projectName) || chatGptNewChatButton(projectName)) return true
    return [...document.querySelectorAll('main h1, main h2, main button, [role="main"] h1, [role="main"] h2')]
      .some((element) => visible(element) && (controlText(element) === projectName || normalizedLabel(element.getAttribute('aria-label')).includes(projectName)))
  }

  async function openChatGptProject(projectName) {
    const project = chatGptProject(projectName)
    if (!project) throw projectSyncError(`没有找到 ChatGPT 项目“${projectName}”，已停止发送。`)
    project.click()
    const opened = await waitForValue(() => chatGptProjectContext(projectName), 15000)
    if (!opened) throw projectSyncError(`未能确认已打开 ChatGPT 项目“${projectName}”，已停止发送。`)
  }

  async function createChatGptProject(projectName) {
    const existing = () => chatGptProject(projectName) || chatGptProjectContext(projectName)
    // The composer becomes ready before the asynchronous project sidebar on
    // some accounts. Wait for that sidebar instead of mistaking "not rendered
    // yet" for "not created", then check again immediately before every
    // creation step. This is the client-side duplicate-project guard.
    if (await waitForValue(existing, 5000)) return
    const createButton = await waitForValue(() => {
      const technical = document.querySelector('button[data-app-action-sidebar-project-create]')
      if (visible(technical)) return technical
      return [...document.querySelectorAll('button[aria-label]')].find((element) => visible(element) && /^(?:添加新项目|新建项目|创建项目|new project|create project)$/i.test(normalizedLabel(element.getAttribute('aria-label')))) || null
    })
    if (existing()) return
    if (!createButton) throw projectSyncError('没有找到 ChatGPT 的“新建项目”入口，已停止发送。请手动创建同名项目后重试。')
    createButton.click()
    const input = await waitForValue(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find(visible)
      return dialog?.querySelector('input[name="project-name"]') || null
    })
    if (existing()) {
      closeTransientUi()
      return
    }
    if (!input) throw projectSyncError('ChatGPT 项目创建窗口没有名称输入框，已停止发送。')
    await fillEditor(input, projectName, siteForPage())
    const dialog = input.closest('[role="dialog"]')
    const submit = [...dialog.querySelectorAll('button[type="submit"]')].find((element) => visible(element) && /^(?:创建项目|新建项目|create project|new project)$/i.test(controlText(element)))
    if (!submit) throw projectSyncError('没有找到 ChatGPT 项目创建确认按钮，已停止发送。')
    if (existing()) {
      closeTransientUi()
      return
    }
    submit.click()
    const created = await waitForValue(existing, 15000)
    if (!created) throw projectSyncError(`未能确认 ChatGPT 项目“${projectName}”已创建，已停止发送。`)
  }

  async function selectChatGptNewChatProject(projectName) {
    if (chatGptProjectContext(projectName) && findInput(siteForPage())) return { ok: true, projectName }
    if (!chatGptProject(projectName)) await createChatGptProject(projectName)
    if (!chatGptProjectContext(projectName)) await openChatGptProject(projectName)
    const newChat = chatGptNewChatButton(projectName)
    if (newChat) newChat.click()
    const selected = await waitForValue(() => chatGptProjectContext(projectName) && findInput(siteForPage()), 12000)
    if (!selected) throw projectSyncError(`未能确认 ChatGPT 新会话已归入项目“${projectName}”，已停止发送。`)
    return { ok: true, projectName }
  }

  function chatGptCurrentChat() {
    const chatId = location.pathname.match(/\/c\/([^/]+)/)?.[1]
    if (!chatId) return null
    const link = [...document.querySelectorAll(`a[href*='/c/${chatId}']`)].find(visible)
    if (!link) return null
    let current = link
    for (let index = 0; current && index < 7; index += 1, current = current.parentElement) {
      if (current.querySelector?.("button[aria-label='聊天操作'], button[aria-label='Chat options'], button[aria-label='Conversation options']")) return current
    }
    return link.closest('[role="group"]') || link.parentElement
  }

  async function returnToOriginalChat(chatId, kind) {
    const fragment = kind === 'chatgpt' ? `/c/${chatId}` : `/chat/${chatId}`
    if (!location.pathname.includes(fragment)) history.back()
    const returned = await waitForValue(() => location.pathname.includes(fragment) && findInput(siteForPage()), 15000)
    if (!returned) throw projectSyncError('项目归属已核验，但未能返回原会话，已停止发送。请手动回到原会话后重试。')
  }

  async function verifyMovedChat(chatId, projectName, kind) {
    if (kind === 'chatgpt') await openChatGptProject(projectName)
    else {
      const project = claudeProject(projectName)
      if (!project) throw projectSyncError(`没有找到 Claude 项目“${projectName}”，无法核验会话归属。`)
      project.click()
      await waitForValue(() => /^\/project\//.test(location.pathname), 12000)
    }
    const fragment = kind === 'chatgpt' ? `/c/${chatId}` : `/chat/${chatId}`
    const link = await waitForValue(() => [...document.querySelectorAll(`a[href*='${fragment}']`)].find(visible) || null, 15000)
    if (!link || !/^\/project\/|\/g\/g-p-/.test(location.pathname)) {
      throw projectSyncError(`未能在项目“${projectName}”中确认当前会话，已停止发送。`)
    }
    await returnToOriginalChat(chatId, kind)
  }

  async function moveChatGptChatToProject(projectName) {
    const chatId = location.pathname.match(/\/c\/([^/]+)/)?.[1]
    const chat = await waitForValue(chatGptCurrentChat)
    if (!chatId || !chat) throw projectSyncError('无法在 ChatGPT 侧栏定位当前会话，已停止发送。请展开会话列表后重试。')
    hoverElement(chat)
    const more = [...chat.querySelectorAll('button[aria-label]')].find((element) => /^(?:聊天操作|chat options|conversation options)$/i.test(normalizedLabel(element.getAttribute('aria-label'))))
    if (!more) throw projectSyncError('没有找到 ChatGPT 当前会话的“聊天操作”菜单，已停止发送。')
    if (more.getAttribute('aria-expanded') !== 'true') more.click()
    const move = await waitForValue(() => exactControlAny('[role="menuitem"]', ['移至项目', 'Move to project']), 6000)
    if (!move) throw projectSyncError('没有找到 ChatGPT 会话的“移至项目”操作，已停止发送。')
    hoverElement(move)
    const option = await waitForValue(() => exactControl('[role="menuitem"], [role="option"]', projectName), 8000)
    if (!option) throw projectSyncError(`“移至项目”菜单中没有确认到“${projectName}”，已停止发送。`)
    option.click()
    await verifyMovedChat(chatId, projectName, 'chatgpt')
    return { ok: true, projectName }
  }

  async function ensureChatGptProject(projectName) {
    const expected = normalizedLabel(projectName).slice(0, 120)
    if (!expected) throw projectSyncError('项目名称不能为空。')
    if (/\/c\/[^/]+/.test(location.pathname)) {
      // A project-scoped chat URL is explicit evidence of a user-created mapping.
      if (projectIdFromChatGptUrl()) return { ok: true, projectName: expected, existingMapping: true }
      if (!chatGptProject(expected)) await createChatGptProject(expected)
      const chatId = location.pathname.match(/\/c\/([^/]+)/)?.[1]
      if (chatId && !location.pathname.includes(`/c/${chatId}`)) await returnToOriginalChat(chatId, 'chatgpt')
      return moveChatGptChatToProject(expected)
    }
    return selectChatGptNewChatProject(expected)
  }

  function claudeProject(projectName) {
    return [...document.querySelectorAll("a[href^='/project/']")].find((element) => visible(element) && controlText(element) === projectName) || null
  }

  function claudeComposer() {
    const input = findInput(globalThis.AIBS_SITES.claude)
    return input?.closest('form') || input?.closest('fieldset') || document.querySelector('main') || document
  }

  function claudeProjectTrigger(projectName = '') {
    const root = claudeComposer()
    return [...root.querySelectorAll('button')].find((element) => {
      if (!visible(element)) return false
      const text = controlText(element)
      return (projectName && text === projectName) || /^(?:项目|project)(?:\s|$)/i.test(text)
    }) || null
  }

  function claudeProjectContext(projectName) {
    const trigger = claudeProjectTrigger(projectName)
    if (trigger && controlText(trigger) === projectName && findInput(siteForPage())) return true
    if (!/^\/project\//.test(location.pathname) || !findInput(siteForPage())) return false
    return [...document.querySelectorAll('main h1, main h2, main button, [role="main"] h1, [role="main"] h2')]
      .some((element) => visible(element) && (controlText(element) === projectName || normalizedLabel(element.getAttribute('aria-label')).includes(projectName)))
  }

  function claudeProjectPicker() {
    return [...document.querySelectorAll('[role="menu"]')].find((element) => visible(element) && element.querySelector("input[role='combobox']")) || null
  }

  async function createClaudeProject(projectName) {
    if (claudeProject(projectName)) return
    let picker = claudeProjectPicker()
    let create = picker && exactControlAny('[role="option"], [role="menuitem"]', ['新建项目', '创建项目', 'New project', 'Create project'], picker)
    if (!create) {
      create = [...document.querySelectorAll('button')].find((element) => {
        const label = normalizedLabel(element.getAttribute('aria-label') || element.getAttribute('data-tip'))
        return visible(element) && /^(?:新建项目|创建项目|new project|create project)$/i.test(label)
      }) || null
    }
    if (!create) throw projectSyncError('没有找到 Claude 的“新建项目”入口，已停止发送。请手动创建同名项目后重试。')
    create.click()
    const input = await waitForValue(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find(visible)
      return dialog?.querySelector('input[name="name"]') || null
    })
    if (!input) throw projectSyncError('Claude 项目创建窗口没有名称输入框，已停止发送。')
    await fillEditor(input, projectName, siteForPage())
    const dialog = input.closest('[role="dialog"]')
    const submit = [...dialog.querySelectorAll('button[type="submit"]')].find((element) => visible(element) && /^(?:新建项目|创建项目|create project|new project)$/i.test(controlText(element)))
    if (!submit) throw projectSyncError('没有找到 Claude 项目创建确认按钮，已停止发送。')
    submit.click()
    const created = await waitForValue(() => claudeProject(projectName) || claudeProjectContext(projectName), 15000)
    if (!created) throw projectSyncError(`未能确认 Claude 项目“${projectName}”已创建，已停止发送。`)
  }

  async function selectClaudeNewChatProject(projectName) {
    if (claudeProjectContext(projectName)) return { ok: true, projectName }
    let trigger = await waitForValue(() => claudeProjectTrigger(projectName))
    if (!trigger) throw projectSyncError('没有找到 Claude 新会话的项目选择入口，已停止发送。')
    trigger.click()
    let picker = await waitForValue(claudeProjectPicker, 8000)
    let option = picker && exactControl('[role="option"]', projectName, picker)
    if (!option && claudeProject(projectName)) throw projectSyncError(`Claude 项目“${projectName}”已存在，但未能在新会话中选中，已停止发送。`)
    let selectionAttempted = false
    if (option) {
      option.click()
      selectionAttempted = true
    } else {
      if (!picker) throw projectSyncError('Claude 项目选择弹层未能打开，已停止发送。')
      await createClaudeProject(projectName)
    }
    let selected = await waitForValue(() => claudeProjectContext(projectName), 12000)
    if (!selected && !selectionAttempted) {
      trigger = await waitForValue(() => claudeProjectTrigger(projectName))
      if (!trigger) throw projectSyncError('创建项目后未找到 Claude 项目选择入口，已停止发送。')
      if (controlText(trigger) !== projectName) {
        trigger.click()
        picker = await waitForValue(claudeProjectPicker, 8000)
        option = picker && exactControl('[role="option"]', projectName, picker)
        if (!option) throw projectSyncError(`未能在 Claude 项目选择器中找到“${projectName}”，已停止发送。`)
        option.click()
      }
      selected = await waitForValue(() => claudeProjectContext(projectName), 12000)
    }
    if (!selected) throw projectSyncError(`未能确认 Claude 新会话已归入项目“${projectName}”，已停止发送。`)
    return { ok: true, projectName }
  }

  function claudeCurrentChat() {
    const chatId = location.pathname.match(/^\/chat\/([^/]+)/)?.[1]
    if (!chatId) return null
    return document.querySelector(`li[data-row-key='chat:${chatId}']`)
      || [...document.querySelectorAll(`a[href*='/chat/${chatId}']`)].find(visible)?.closest('li[data-row-key]') || null
  }

  function claudeChatProject(chat = claudeCurrentChat()) {
    const projectWrap = chat?.closest('[data-box^="box:project:"]')
    const projectLink = projectWrap?.querySelector("a[href^='/project/']")
      || document.querySelector("main a[href^='/project/'], [role='main'] a[href^='/project/']")
    return projectLink ? controlText(projectLink) : ''
  }

  async function moveClaudeChatToProject(projectName) {
    const chatId = location.pathname.match(/^\/chat\/([^/]+)/)?.[1]
    const chat = await waitForValue(claudeCurrentChat)
    if (!chatId || !chat) throw projectSyncError('无法在 Claude 侧栏定位当前会话，已停止发送。请展开会话列表后重试。')
    hoverElement(chat)
    const more = chat.querySelector('button[data-row-action], button[data-action="row"]')
    if (!more) throw projectSyncError('没有找到 Claude 当前会话的“更多选项”菜单，已停止发送。')
    if (more.getAttribute('aria-expanded') !== 'true') more.click()
    const move = await waitForValue(() => document.querySelector('[data-testid="move-to-project-trigger"]')
      || exactControlAny('[role="menuitem"]', ['添加到项目', '移至项目', 'Add to project', 'Move to project']), 6000)
    if (!move) throw projectSyncError('没有找到 Claude 会话的“添加到项目”操作，已停止发送。')
    hoverElement(move)
    const option = await waitForValue(() => exactControl('[role="menuitem"], [role="option"]', projectName), 8000)
    if (!option) throw projectSyncError(`“添加到项目”菜单中没有确认到“${projectName}”，已停止发送。`)
    option.click()
    await verifyMovedChat(chatId, projectName, 'claude')
    return { ok: true, projectName }
  }

  async function ensureClaudeProject(projectName) {
    const expected = normalizedLabel(projectName).slice(0, 120)
    if (!expected) throw projectSyncError('项目名称不能为空。')
    if (/\/chat\/[^/]+/.test(location.pathname)) {
      const existingMapping = claudeChatProject()
      if (existingMapping) return { ok: true, projectName: existingMapping, existingMapping: true }
      if (!claudeProject(expected)) await createClaudeProject(expected)
      const chatId = location.pathname.match(/^\/chat\/([^/]+)/)?.[1]
      if (chatId && !location.pathname.includes(`/chat/${chatId}`)) await returnToOriginalChat(chatId, 'claude')
      return moveClaudeChatToProject(expected)
    }
    return selectClaudeNewChatProject(expected)
  }

  function inProviderConversation(site) {
    const path = location.pathname
    if (site.id === 'chatgpt') return /\/c\/[^/]+/.test(path)
    return /^\/chat\/[^/]+/.test(path)
  }

  function conversationByTitle(conversationTitle) {
    const site = siteForPage()
    const expected = normalizedLabel(conversationTitle)
    if (!site || !expected) return null
    const selector = site.id === 'kimi'
      ? '.next-sidebar-history-item'
      : site.id === 'chatgpt'
        ? "nav a[href*='/c/'], aside a[href*='/c/'], [data-app-action-sidebar-scroll] a[href*='/c/']"
        : "nav a[href*='/chat/'], aside a[href*='/chat/'], li[data-row-key^='chat:']"
    const matches = [...document.querySelectorAll(selector)]
      .filter((element) => visible(element) && controlText(element) === expected)
    return matches.find((element) => ![...element.children].some((child) => controlText(child) === expected)) || matches[0] || null
  }

  async function openConversation(conversationTitle, projectName = '') {
    const site = siteForPage()
    if (!site || !['kimi', 'chatgpt', 'claude'].includes(site.id)) return { ok: true, restored: false, skipped: true }
    if (inProviderConversation(site)) return { ok: true, restored: true, url: location.href }
    const expected = normalizedLabel(conversationTitle).slice(0, 160)
    if (!expected) return { ok: true, restored: false }
    let conversation = await waitForValue(() => conversationByTitle(expected), 5000)
    if (!conversation && projectName) {
      // Older records may not contain an ID. Reveal the project history first,
      // then use the exact title only as a compatibility fallback.
      if (site.id === 'kimi') {
        const project = kimiProject(projectName)?.querySelector('.next-sidebar-project-item__name')
        if (project) project.click()
      } else if (site.id === 'chatgpt' && chatGptProject(projectName)) {
        await openChatGptProject(projectName)
      } else if (site.id === 'claude') {
        const project = claudeProject(projectName)
        if (project) project.click()
      }
      conversation = await waitForValue(() => conversationByTitle(expected), 5000)
    }
    if (!conversation) return { ok: true, restored: false }
    conversation.click()
    const opened = await waitForValue(() => inProviderConversation(site) && findInput(site), 12000)
    if (!opened) throw projectSyncError(`已找到同名对话“${expected}”，但未能确认它已打开。`)
    return { ok: true, restored: true, url: location.href }
  }

  async function ensureProject(projectName) {
    const site = siteForPage()
    if (!site || !['kimi', 'chatgpt', 'claude'].includes(site.id)) return { ok: true, skipped: true }
    if (site.id === 'kimi') return ensureKimiProject(projectName)
    if (site.id === 'chatgpt') return ensureChatGptProject(projectName)
    return ensureClaudeProject(projectName)
  }

  function diagnose() {
    const site = siteForPage()
    if (!site) return { ok: false, status: 'error', error: '不支持的页面。' }
    const input = findInput(site)
    const pathLoginRequired = /\/(?:sign_in|login)(?:\/|$)/i.test(location.pathname)
    const pageText = String(document.body?.innerText || '').slice(0, 30000)
    const loginDialog = site.id === 'kimi' && /微信扫码登录|手机号码登录|企业\s*SSO\s*登录/i.test(pageText)
    const loginControl = [...document.querySelectorAll("button, a, [role='button']")].some((element) => {
      if (!visible(element)) return false
      const label = normalizedLabel(element.innerText || element.getAttribute('aria-label'))
      return /^(?:登录|登錄|log\s*in|sign\s*in)$/i.test(label)
    })
    const loginEvidence = pathLoginRequired || query(site, 'loginError').length > 0 || loginControl || loginDialog
      || (site.id === 'kimi' && /登录以同步历史会话/.test(pageText))
    const verificationSelector = [
      "iframe[src*='captcha' i]", "iframe[src*='challenge' i]",
      "[data-testid*='captcha' i]", "[class*='captcha-container' i]",
      "[id*='captcha' i]", "[class*='challenge-platform' i]",
    ].some((selector) => {
      try { return [...document.querySelectorAll(selector)].some(visible) } catch { return false }
    })
    const verificationRequired = verificationSelector || /请完成.{0,12}(?:安全)?验证|真人验证|验证您?是真人|证明.{0,8}人类|点击.{0,8}图案|verify you are human|are you a robot|unusual traffic/i.test(pageText)
    const restricted = /too many requests|rate limit|usage limit|unsupported[_ ]country|country or region|not available in your (?:country|region)|region not supported|access denied|unavailable in your region|请求过于频繁|访问频繁|额度.{0,8}(?:用完|达到)|当前地区.{0,20}(?:不可用|不支持)|所在地区.{0,20}(?:不可用|不支持)/i.test(pageText)
    const projectEvidence = (site.selectors.project || []).some((selector) => {
      try { return [...document.querySelectorAll(selector)].some(visible) } catch { return false }
    })
    const inProject = /\/project(?:\/|$)|\/projects(?:\/|$)/i.test(location.pathname)
    const authState = loginEvidence ? 'anonymous' : projectEvidence ? 'signed-in' : 'unknown'
    const base = {
      site: site.id,
      url: location.href,
      inputFound: Boolean(input),
      sendFound: query(site, 'send').length > 0 || Boolean(semanticSend(input)),
      responseCount: responses(site).length,
      loginRequired: Boolean(loginDialog),
      verificationRequired,
      authState,
      projectCapability: (projectEvidence || inProject) && !loginEvidence ? 'available' : 'unknown',
      conversationMode: inProject ? 'project' : 'plain',
    }
    if (verificationRequired) return { ...base, ok: false, status: 'verification-required', error: '请在原网页完成真人或安全验证，然后重新检测。' }
    if (restricted) return { ...base, ok: false, status: 'restricted', error: `${site.model} 在当前网络或地区不可用，或访问额度受限；请检查代理节点后重新检测。` }
    if (loginDialog) return { ...base, ok: false, status: 'login-required', error: 'Kimi 已打开登录窗口，请完成登录后重新检测。' }
    if (!input && pathLoginRequired) return { ...base, ok: false, status: 'login-required', loginRequired: true, error: `请先登录 ${site.model}，然后重新检测。` }
    if (!input && loginEvidence) return { ...base, ok: false, status: 'login-required', loginRequired: true, error: `当前网页需要登录 ${site.model} 后才能提问。` }
    if (input) return { ...base, ok: true, status: 'ready', error: '' }
    return { ...base, ok: false, status: 'error', error: '未找到可用输入框；请检查网页是否打开正确，或刷新后重新检测。' }
  }

  installOutgoingMessageStyle(siteForPage())
  globalThis.AIBS_ADAPTER = { runAgent, diagnose, readLatest, ensureProject, openConversation }
})()
