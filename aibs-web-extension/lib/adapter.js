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

  function disabled(element) {
    return Boolean(element?.disabled || element?.getAttribute('aria-disabled') === 'true' || /(?:^|\s)(?:disabled|ds-button--disabled)(?:\s|$)/.test(element?.className || ''))
  }

  async function waitForInput(site, timeout = 30000) {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      const input = query(site, 'input')[0]
      if (input) return input
      if (/\/(?:sign_in|login)/i.test(location.pathname)) {
        const error = new Error(`请先在此浏览器登录 ${site.model}，然后回到侧栏重新检测。`)
        error.code = 'not_logged_in'
        throw error
      }
      await sleep(400)
    }
    const error = new Error(`没有找到 ${site.model} 的输入框。请确认已登录并打开对话页；若网页已改版，需要更新适配器。`)
    error.code = 'dom_error'
    throw error
  }

  async function fillEditor(editor, text) {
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
    document.execCommand('insertHTML', false, escaped.replace(/\r?\n/g, '<br>'))
    if (!(editor.innerText || '').includes(text)) {
      editor.textContent = text
      editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
    }
  }

  async function clickSend(site, timeout = site.id === 'chatgpt' ? 30000 : 10000) {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      const button = query(site, 'send').find((element) => !disabled(element))
      if (button) {
        button.click()
        return
      }
      await sleep(200)
    }
    const error = new Error(`${site.model} 的发送按钮仍不可用，问题可能没有正确填入。`)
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
    await fillEditor(editor, prompt)
    await clickSend(site)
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
    const latest = responseDetails(site).at(-1)
    return {
      ok: true,
      site: site.id,
      text: latest?.text || '',
      html: latest?.html || '',
      generating: generating(site),
      url: location.href,
    }
  }

  function diagnose() {
    const site = siteForPage()
    if (!site) return { ok: false, error: '不支持的页面。' }
    const input = query(site, 'input')[0]
    return {
      ok: Boolean(input),
      site: site.id,
      url: location.href,
      inputFound: Boolean(input),
      sendFound: query(site, 'send').length > 0,
      responseCount: responses(site).length,
      loginRequired: /\/(?:sign_in|login)/i.test(location.pathname),
      error: input ? '' : '未找到输入框，请打开可正常输入的对话页；若平台要求登录，请先登录。',
    }
  }

  installOutgoingMessageStyle(siteForPage())
  globalThis.AIBS_ADAPTER = { runAgent, diagnose, readLatest }
})()
