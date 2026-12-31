import DOMPurify from 'dompurify'
import type { DebateSide, MinutesIssue, QuoteAnnotation } from '@/types'

export interface SeatTagDisplay {
  names?: Record<string, string>
  sides?: Record<string, DebateSide>
  showSides?: boolean
}

const ANNOTATION_ICONS = {
  agree: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
  disagree: '<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>',
  challenge: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  comment: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
}

function answerTextToHtml(text: string) {
  const output = document.createElement('template')
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const heading = /^(?:[一二三四五六七八九十]+、|\d+[.、]\s*)/.test(line)
    const node = document.createElement(heading ? 'h3' : 'p')
    node.textContent = line.replace(/\t/g, ' ｜ ')
    output.content.append(node)
  }
  return output.innerHTML
}

function normalizeChatgptVisualComponents(root: DocumentFragment) {
  root.querySelectorAll<HTMLElement>('[data-d-component="grid"]').forEach((node) => {
    node.classList.add('aibs-chatgpt-grid')
    const columns = Number(node.style.gridTemplateColumns.match(/repeat\(\s*(\d+)/)?.[1] || 1)
    node.dataset.aibsColumns = String(Math.max(1, Math.min(columns, 4)))
  })
  root.querySelectorAll<HTMLElement>('[data-d-component="grid-item"]').forEach((node) => {
    node.classList.add('aibs-chatgpt-grid-item')
  })
  root.querySelectorAll<HTMLElement>('[data-d-component="box"]').forEach((node) => {
    node.classList.add('aibs-chatgpt-box')
    if (node.hasAttribute('data-d-has-border')) node.dataset.aibsBordered = ''
    const channels = node.style.backgroundColor.match(/[\d.]+/g)?.map(Number) || []
    const [red = 0, green = 0, blue = 0] = channels
    if (channels.length >= 3 && node.style.backgroundColor !== 'transparent') {
      if (red > 200 && green >= 120 && green < 210 && blue < 100) node.dataset.aibsTone = 'amber'
      else if (red > 200 && green < 120) node.dataset.aibsTone = 'red'
      else if (green > red && green > blue) node.dataset.aibsTone = 'green'
      else if (blue > red && blue > green) node.dataset.aibsTone = red > 100 ? 'purple' : 'blue'
    }
  })
  root.querySelectorAll<HTMLElement>('[data-d-component="text"][data-d-size="xs"]').forEach((node) => {
    node.classList.add('aibs-chatgpt-caption')
  })
  root.querySelectorAll<SVGSVGElement>('svg[data-d-component="icon"]').forEach((node) => {
    if (!node.closest('.aibs-chatgpt-box')) return
    node.querySelectorAll('use, image, foreignObject').forEach((child) => child.remove())
    if (!node.querySelector('path')) {
      node.remove()
      return
    }
    const arrow = /M12\.707 18\.707/.test(node.innerHTML)
    node.classList.add('aibs-chatgpt-icon')
    node.dataset.aibsIcon = arrow ? 'arrow' : 'symbol'
    node.setAttribute('width', arrow ? '18' : '22')
    node.setAttribute('height', arrow ? '18' : '22')
    node.setAttribute('aria-hidden', 'true')
    node.removeAttribute('style')
  })
}

function decorateSeatTag(tag: HTMLElement, code: string, nickname: string, display: SeatTagDisplay) {
  const name = nickname.trim() || (code === 'I' ? '' : display.names?.[code]?.trim()) || ''
  const side = display.showSides ? display.sides?.[code] : undefined
  tag.classList.add('seat-tag')
  tag.classList.toggle('red', side === 'red')
  tag.classList.toggle('blue', side === 'blue')
  tag.dataset.seatCode = code
  tag.title = code === 'I'
    ? '我（用户）'
    : `席位 ${code}${name ? ` · ${name}` : ''}${side ? ` · ${side === 'red' ? '红方' : '蓝方'}` : ''}`
  tag.textContent = code === 'I' ? 'I' : `${code}·${name || code}`
}

function applySeatTags(root: DocumentFragment, display: SeatTagDisplay) {
  const doc = root.ownerDocument
  root.querySelectorAll<HTMLElement>('code').forEach((tag) => {
    if (tag.closest('pre')) return
    const match = (tag.textContent || '').trim().match(/^(GPT|DB|CL|GE|[A-Z])·([^`\r\n]+)$/)
    if (match) decorateSeatTag(tag, match[1], match[2], display)
  })
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const textNodes: Text[] = []
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if ((!node.data.includes('【') && !node.data.includes('`')) || node.parentElement?.closest('pre, code, .seat-tag')) continue
    if (/【(?:GPT|DB|CL|GE|[A-Z])】|`(?:GPT|DB|CL|GE|[A-Z])·[^`\r\n]+`/.test(node.data)) textNodes.push(node)
  }

  for (const node of textNodes) {
    const fragment = doc.createDocumentFragment()
    let lastIndex = 0
    for (const match of node.data.matchAll(/【(GPT|DB|CL|GE|[A-Z])】|`(GPT|DB|CL|GE|[A-Z])·([^`\r\n]+)`/g)) {
      const index = match.index || 0
      const code = match[1] || match[2]
      fragment.append(doc.createTextNode(node.data.slice(lastIndex, index)))
      const tag = doc.createElement('span')
      decorateSeatTag(tag, code, match[3] || '', display)
      fragment.append(tag)
      lastIndex = index + match[0].length
    }
    fragment.append(doc.createTextNode(node.data.slice(lastIndex)))
    node.replaceWith(fragment)
  }
}

function applyAnswerAnnotations(root: DocumentFragment, annotations: QuoteAnnotation[]) {
  const doc = root.ownerDocument
  const applied = new Set<string>()
  for (const annotation of annotations) {
    const quote = annotation.quote.trim()
    if (!quote || applied.has(annotation.id)) continue
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const textNodes: Text[] = []
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      if (node.parentElement?.closest('pre, code, button, .answer-quote-highlight')) continue
      textNodes.push(node)
    }
    const combined = textNodes.map((node) => node.data).join('')
    const quoteStart = combined.indexOf(quote)
    if (quoteStart < 0) continue
    const quoteEnd = quoteStart + quote.length
    let offset = 0
    let lastHighlight: HTMLElement | null = null
    for (const node of textNodes) {
      const nodeStart = offset
      const nodeEnd = nodeStart + node.data.length
      const from = Math.max(quoteStart, nodeStart)
      const to = Math.min(quoteEnd, nodeEnd)
      if (from < to) {
        const range = doc.createRange()
        range.setStart(node, from - nodeStart)
        range.setEnd(node, to - nodeStart)
        const highlight = doc.createElement('mark')
        highlight.className = `answer-quote-highlight ${annotation.stance}`
        highlight.dataset.quoteStance = annotation.stance
        highlight.dataset.annotationId = annotation.id
        range.surroundContents(highlight)
        lastHighlight = highlight
      }
      offset = nodeEnd
    }
    if (!lastHighlight) continue
    const bubble = doc.createElement('button')
    bubble.type = 'button'
    bubble.className = `answer-quote-bubble ${annotation.stance} ${annotation.note ? 'has-note' : ''}`
    bubble.dataset.annotationEdit = annotation.id
    bubble.dataset.icon = annotation.stance === 'agree' ? 'thumbs-up' : annotation.stance === 'disagree' ? 'thumbs-down' : annotation.stance === 'challenge' ? 'help-circle' : 'comment'
    bubble.setAttribute('aria-label', '编辑这条引用的批注')
    bubble.title = annotation.note ? `编辑批注：${annotation.note}` : '点击添加或编辑批注'
    const icon = annotation.stance === 'agree' ? 'agree' : annotation.stance === 'disagree' ? 'disagree' : annotation.stance === 'challenge' ? 'challenge' : 'comment'
    bubble.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ANNOTATION_ICONS[icon]}</svg>`
    lastHighlight.after(bubble)
    applied.add(annotation.id)
  }
}

function createMinutesIssueBubble(issue: MinutesIssue): HTMLButtonElement {
  const decided = issue.status === 'decided'
  const bubble = document.createElement('button')
  bubble.type = 'button'
  bubble.className = `minutes-issue-bubble ${decided ? 'decided' : 'pending'}`
  bubble.dataset.minutesIssue = issue.id
  bubble.setAttribute('aria-label', `${decided ? '查看或修改裁决' : '裁决问题'}：${issue.title}`)
  bubble.title = decided ? `已裁决：${issue.verdict?.note || '查看裁决'}` : `点击裁决：${issue.title}`
  bubble.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 13-8.5 8.5a2.12 2.12 0 1 1-3-3L11 10"/><path d="m16 16 6-6"/><path d="m8 8 6-6"/><path d="m9 7 8 8"/><path d="m21 11-8-8"/></svg>'
  return bubble
}

/** 将结构化待裁决问题锚回对照原文，气泡直接打开逐项裁决。 */
export function applyMinutesIssueAnchors(root: DocumentFragment, issues: MinutesIssue[]) {
  const doc = root.ownerDocument
  const applied = new Set<string>()
  for (const issue of issues) {
    if (issue.annotationId) {
      const escapedAnnotationId = CSS.escape(issue.annotationId)
      const annotationHighlight = root.querySelector<HTMLElement>(`[data-annotation-id="${escapedAnnotationId}"]`)
      if (annotationHighlight) {
        root.querySelectorAll(`[data-annotation-edit="${escapedAnnotationId}"]`).forEach((node) => node.remove())
        annotationHighlight.classList.add('minutes-issue-highlight', issue.status === 'decided' ? 'decided' : 'pending')
        annotationHighlight.dataset.minutesIssue = issue.id
        annotationHighlight.after(createMinutesIssueBubble(issue))
        applied.add(issue.id)
        continue
      }
    }
    const quote = issue.sourceQuote?.trim()
    if (!quote || applied.has(issue.id)) continue
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const textNodes: Text[] = []
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      if (node.parentElement?.closest('pre, code, button, .answer-quote-highlight, .minutes-issue-highlight')) continue
      textNodes.push(node)
    }
    const combined = textNodes.map((node) => node.data).join('')
    const quoteStart = combined.indexOf(quote)
    if (quoteStart < 0) continue
    const quoteEnd = quoteStart + quote.length
    let offset = 0
    let lastHighlight: HTMLElement | null = null
    for (const node of textNodes) {
      const nodeStart = offset
      const nodeEnd = nodeStart + node.data.length
      const from = Math.max(quoteStart, nodeStart)
      const to = Math.min(quoteEnd, nodeEnd)
      if (from < to) {
        const range = doc.createRange()
        range.setStart(node, from - nodeStart)
        range.setEnd(node, to - nodeStart)
        const highlight = doc.createElement('mark')
        highlight.className = `minutes-issue-highlight ${issue.status === 'decided' ? 'decided' : 'pending'}`
        highlight.dataset.minutesIssue = issue.id
        range.surroundContents(highlight)
        lastHighlight = highlight
      }
      offset = nodeEnd
    }
    if (!lastHighlight) continue
    lastHighlight.after(createMinutesIssueBubble(issue))
    applied.add(issue.id)
  }
}

function normalizeSplitTables(root: DocumentFragment) {
  root.querySelectorAll('.markdown-table').forEach((wrapper) => {
    const headerWrapper = wrapper.querySelector(':scope > .table-header')
    const bodyWrapper = wrapper.querySelector(':scope > .table-container')
    const headerTable = headerWrapper?.querySelector(':scope > table')
    const bodyTable = bodyWrapper?.querySelector(':scope > table')
    const head = headerTable?.querySelector(':scope > thead')
    if (!headerWrapper || !headerTable || !bodyTable || !head) return

    // Kimi renders the header and body as separate tables. Merge them before
    // sanitizing so one table layout controls every column width.
    bodyTable.querySelector(':scope > colgroup')?.remove()
    bodyTable.prepend(head)
    const columns = headerTable.querySelector(':scope > colgroup')
    if (columns) bodyTable.prepend(columns)
    headerWrapper.remove()
  })
}

export function sanitizeAnswerHtml(html: string, fallbackText = '', annotations: QuoteAnnotation[] = [], seatDisplay: SeatTagDisplay = {}) {
  const source = document.createElement('template')
  source.innerHTML = html
  normalizeSplitTables(source.content)
  source.content.querySelectorAll('[data-qianwen-card], [data-card-type="doc_common_card"], [data-message-attribution]').forEach((node) => node.remove())
  source.content.querySelectorAll('span[data-d-component="text"][data-d-inline]').forEach((node) => {
    // ChatGPT marks emphasis with private utility classes. Convert its semantic
    // inline component to standard HTML before stripping those page styles.
    const strong = document.createElement('strong')
    strong.innerHTML = node.innerHTML
    node.replaceWith(strong)
  })
  normalizeChatgptVisualComponents(source.content)
  source.content.querySelectorAll([
    'script', 'style', 'iframe', 'object', 'embed', 'form', 'button', 'input', 'textarea', 'select', 'svg:not(.aibs-chatgpt-icon)', 'canvas',
    '[role="button"]', '[role="toolbar"]', '[role="menu"]', '[hidden]', '[aria-hidden="true"]:not(.aibs-chatgpt-icon)',
  ].join(',')).forEach((node) => node.remove())
  const sanitized = DOMPurify.sanitize(source.innerHTML, {
    USE_PROFILES: { html: true, svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'button', 'input', 'textarea', 'select', 'canvas'],
    FORBID_ATTR: ['style'],
  })
  const output = document.createElement('template')
  output.innerHTML = sanitized
  output.content.querySelectorAll('table').forEach((table) => {
    if (!(table.textContent || '').trim()) table.remove()
  })
  output.content.querySelectorAll('div, section, span').forEach((node) => {
    if (!(node.textContent || '').trim() && !node.querySelector('img, video, audio, pre, hr, table, svg')) node.remove()
  })
  if (!(output.content.textContent || '').trim()) output.innerHTML = answerTextToHtml(fallbackText)
  applyAnswerAnnotations(output.content, annotations)
  applySeatTags(output.content, seatDisplay)
  return output.innerHTML
}
