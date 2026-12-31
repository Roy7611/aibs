import { useCallback, useEffect, useRef, useState } from 'react'
import type { QuoteStance } from '@/types'

export interface AnswerSelection {
  quote: string
  prefix: string
  suffix: string
  top: number
  left: number
  rects: Array<{ top: number; left: number; width: number; height: number }>
  source: 'answer' | 'comparison' | 'minutes'
  supplementId?: string
}

export type QuoteToolAction = QuoteStance | 'branch' | 'followup' | 'explain' | 'verify'

function rangeText(range: Range) {
  const content = range.cloneContents()
  content.querySelectorAll('.answer-quote-bubble, button').forEach((node) => node.remove())
  return content.textContent || ''
}

/** 让回答、观点对照和行内纪要共用同一套真实拖选、选区高亮与工具条行为。 */
export function useTextSelection(source: AnswerSelection['source'], onAction: (action: QuoteToolAction, selection: AnswerSelection) => void) {
  const [selection, setSelection] = useState<AnswerSelection | null>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const selectionMouseDownRef = useRef(false)
  const onActionRef = useRef(onAction)

  useEffect(() => {
    onActionRef.current = onAction
  }, [onAction])

  const closeSelection = useCallback(() => setSelection(null), [])

  useEffect(() => {
    if (!selection) return
    window.addEventListener('scroll', closeSelection, true)
    return () => window.removeEventListener('scroll', closeSelection, true)
  }, [selection, closeSelection])

  const captureSelection = useCallback((element: HTMLElement) => {
    const current = window.getSelection()
    if (!current || current.isCollapsed || current.rangeCount === 0) { setSelection(null); return }
    const range = current.getRangeAt(0)
    if (!element.contains(range.commonAncestorContainer)) { setSelection(null); return }
    const quote = rangeText(range).trim()
    if (!quote) { setSelection(null); return }
    const before = range.cloneRange()
    before.selectNodeContents(element)
    before.setEnd(range.startContainer, range.startOffset)
    const after = range.cloneRange()
    after.selectNodeContents(element)
    after.setStart(range.endContainer, range.endOffset)
    const rect = range.getBoundingClientRect()
    const rects = Array.from(range.getClientRects())
      .filter((item) => item.width > 0 && item.height > 0)
      .map((item) => ({ top: item.top, left: item.left, width: item.width, height: item.height }))
    setSelection({
      quote,
      prefix: rangeText(before).slice(-80),
      suffix: rangeText(after).slice(0, 80),
      top: Math.max(8, rect.top - 48),
      left: Math.max(8, Math.min(window.innerWidth - 760, rect.left)),
      rects,
      source,
    })
  }, [source])

  useEffect(() => {
    const finishSelection = (event: MouseEvent) => {
      if (event.button !== 0 || !selectionMouseDownRef.current) return
      selectionMouseDownRef.current = false
      const element = contentRef.current
      if (!element) return
      requestAnimationFrame(() => {
        if (element.isConnected) captureSelection(element)
      })
    }
    document.addEventListener('mouseup', finishSelection)
    return () => document.removeEventListener('mouseup', finishSelection)
  }, [captureSelection])

  const choose = useCallback((action: QuoteToolAction) => {
    if (!selection) return
    onActionRef.current(action, selection)
    setSelection(null)
    window.getSelection()?.removeAllRanges()
  }, [selection])

  return { contentRef, selection, selectionMouseDownRef, choose }
}
