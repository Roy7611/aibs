import { useEffect, useRef } from 'react'
import { useTheme } from 'next-themes'
import Vditor from 'vditor'
import 'vditor/dist/index.css'
import type { DebateSide } from '@/types'

interface SeatDisplayProps {
  seatSides?: Record<string, DebateSide>
  showSides?: boolean
}

interface MinutesMarkdownEditorProps extends SeatDisplayProps {
  value: string
  onChange: (value: string) => void
}

const TOOLBAR = [
  'headings', 'bold', 'italic', 'strike', '|',
  'list', 'ordered-list', 'check', 'quote', '|',
  'code', 'inline-code', 'link', 'table', '|',
  'undo', 'redo', '|', 'edit-mode', 'preview', 'fullscreen',
]

function markEditableAreas(host: HTMLElement) {
  host.querySelectorAll<HTMLElement>('[contenteditable="true"]').forEach((editable) => {
    editable.setAttribute('role', 'textbox')
    editable.setAttribute('aria-label', '纪要正文')
    editable.setAttribute('aria-multiline', 'true')
    editable.setAttribute('spellcheck', 'false')
  })
}

function markSeatTags(host: HTMLElement, { seatSides = {}, showSides = false }: SeatDisplayProps) {
  host.querySelectorAll<HTMLElement>('code, [data-type="codespan"]').forEach((tag) => {
    const pre = tag.closest('pre')
    if ((pre && !pre.classList.contains('vditor-reset')) || (tag.dataset.type === 'codespan' && tag.querySelector('code'))) return
    const match = (tag.textContent || '').replace(/\u200b/g, '').trim().match(/^`?(GPT|DB|CL|GE|[A-Z])·([^`\r\n]+)`?$/)
    if (!match) return
    const [, code, nickname] = match
    const side = showSides ? seatSides[code] : undefined
    tag.classList.add('seat-tag')
    tag.classList.toggle('red', side === 'red')
    tag.classList.toggle('blue', side === 'blue')
    tag.dataset.seatCode = code
    tag.title = `席位 ${code} · ${nickname.trim()}${side ? ` · ${side === 'red' ? '红方' : '蓝方'}` : ''}`
  })
}

export function MinutesMarkdownEditor({ value, onChange, seatSides, showSides }: MinutesMarkdownEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<Vditor | null>(null)
  const readyRef = useRef(false)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const displayRef = useRef<SeatDisplayProps>({ seatSides, showSides })
  const { resolvedTheme } = useTheme()
  valueRef.current = value
  onChangeRef.current = onChange
  displayRef.current = { seatSides, showSides }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let disposed = false
    const observer = new MutationObserver(() => {
      markEditableAreas(host)
      markSeatTags(host, displayRef.current)
    })
    observer.observe(host, { childList: true, subtree: true })
    const dark = document.documentElement.dataset.theme === 'dark'
    const editor = new Vditor(host, {
      mode: 'wysiwyg',
      value: valueRef.current,
      height: '100%',
      minHeight: 180,
      width: '100%',
      lang: 'zh_CN',
      placeholder: '尚无记录人纪要。你可以直接书写。',
      cache: { enable: false },
      cdn: new URL('./vditor', document.baseURI).toString().replace(/\/$/, ''),
      theme: dark ? 'dark' : 'classic',
      toolbar: TOOLBAR,
      toolbarConfig: { pin: true },
      fullscreen: { index: 120 },
      preview: {
        hljs: { enable: false },
        markdown: { codeBlockPreview: false, mathBlockPreview: false, inlineMath: false },
        render: { media: { enable: false } },
        theme: { current: dark ? 'dark' : 'light' },
      },
      input(nextValue) {
        if (!disposed) onChangeRef.current(nextValue)
      },
      blur(nextValue) {
        if (!disposed && nextValue !== valueRef.current) onChangeRef.current(nextValue)
      },
      after() {
        if (disposed) {
          if (editor.vditor?.wysiwyg) editor.destroy()
          return
        }
        // 图标已通过本地外链脚本载入，禁止 Vditor 再注入扩展 CSP 禁止的内联脚本。
        editor.vditor.options.icon = undefined
        readyRef.current = true
        editorRef.current = editor
        markEditableAreas(host)
        markSeatTags(host, displayRef.current)
        if (editor.getValue() !== valueRef.current) editor.setValue(valueRef.current, true)
      },
    })

    return () => {
      disposed = true
      readyRef.current = false
      editorRef.current = null
      observer.disconnect()
      if (editor.vditor?.wysiwyg) editor.destroy()
      else host.replaceChildren()
    }
  }, [])

  useEffect(() => {
    const editor = editorRef.current
    if (readyRef.current && editor && editor.getValue() !== value) editor.setValue(value, true)
  }, [value])

  useEffect(() => {
    if (hostRef.current) markSeatTags(hostRef.current, { seatSides, showSides })
  }, [seatSides, showSides])

  useEffect(() => {
    if (!readyRef.current || !editorRef.current) return
    const dark = resolvedTheme === 'dark'
    editorRef.current.setTheme(dark ? 'dark' : 'classic', dark ? 'dark' : 'light')
  }, [resolvedTheme])

  return <div className="minutes-vditor-shell"><div ref={hostRef} className="minutes-vditor" /></div>
}
