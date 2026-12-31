import { useMemo } from 'react'
import { BookOpen, ChevronRight, Copy, LoaderCircle, MessageSquarePlus, RotateCcw, SearchCheck } from 'lucide-react'
import { applyMinutesIssueAnchors, sanitizeAnswerHtml, type SeatTagDisplay } from '@/lib/answerHtml'
import { useTextSelection, type AnswerSelection, type QuoteToolAction } from '@/lib/textSelection'
import { TextSelectionToolbar } from '@/components/TextSelectionToolbar'
import type { AnswerSupplement, AnswerSupplementKind, MinutesIssue, QuoteAnnotation } from '@/types'

const KIND_LABELS: Record<AnswerSupplementKind, string> = { followup: '追问', explain: '解释', verify: '求证' }
const KIND_ICONS = { followup: MessageSquarePlus, explain: BookOpen, verify: SearchCheck }

interface AnswerSupplementViewProps {
  supplement: AnswerSupplement
  seatDisplay: SeatTagDisplay
  highlightAnnotations: QuoteAnnotation[]
  issues: MinutesIssue[]
  running: boolean
  onToolAction: (action: QuoteToolAction, selection: AnswerSelection) => void
  onOpenIssue: (issueId: string, anchor: HTMLElement) => void
  onEditAnnotation: (annotation: QuoteAnnotation) => void
  onCopy: (text: string) => void
  onRetry: () => void
}

export function AnswerSupplementView({ supplement, seatDisplay, highlightAnnotations, issues, running, onToolAction, onOpenIssue, onEditAnnotation, onCopy, onRetry }: AnswerSupplementViewProps) {
  const { answer } = supplement
  const label = KIND_LABELS[supplement.kind]
  const KindIcon = KIND_ICONS[supplement.kind]
  const highlightSignature = JSON.stringify(highlightAnnotations)
  const issueSignature = JSON.stringify(issues)
  const seatDisplaySignature = JSON.stringify(seatDisplay)
  const html = useMemo(() => {
    const template = document.createElement('template')
    template.innerHTML = sanitizeAnswerHtml(answer.html, answer.text, highlightAnnotations, seatDisplay)
    applyMinutesIssueAnchors(template.content, issues)
    return template.innerHTML
    // 选中文字时不能重建 DOM，否则浏览器选区会被清空。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answer.html, answer.text, highlightSignature, issueSignature, seatDisplaySignature])
  const { contentRef, selection, selectionMouseDownRef, choose } = useTextSelection('answer', (action, selected) => onToolAction(action, { ...selected, supplementId: supplement.id }))
  const phase = answer.status === 'running' ? answer.phase || (answer.text ? 'streaming' : 'thinking') : undefined

  return <article className={`answer-supplement ${supplement.kind} ${answer.status}`} id={supplement.id} data-supplement-kind={supplement.kind}>
    <header className="answer-supplement-heading">
      <span className="answer-supplement-kind"><KindIcon size={13} />{label}</span>
      <time>{new Date(supplement.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</time>
      {answer.text && <button type="button" title={`复制${label}结果`} onClick={() => onCopy(answer.text)}><Copy size={12} /></button>}
      <ChevronRight size={12} className="answer-supplement-branch-mark" aria-hidden="true" />
    </header>
    <div className="answer-supplement-instruction"><span>选中原文</span><blockquote>{supplement.quote}</blockquote><p>{supplement.instruction}</p></div>
    <TextSelectionToolbar selection={selection} onChoose={choose} />
    {html ? <div
      className={`answer-content answer-supplement-content ${phase === 'streaming' ? 'streaming' : ''}`}
      ref={contentRef}
      onMouseDown={(event) => { selectionMouseDownRef.current = event.button === 0 }}
      onClick={(event) => {
        const target = event.target as HTMLElement
        const issueAnchor = target.closest<HTMLElement>('[data-minutes-issue]')
        if (issueAnchor?.dataset.minutesIssue) { onOpenIssue(issueAnchor.dataset.minutesIssue, issueAnchor); return }
        const annotationButton = target.closest<HTMLElement>('[data-annotation-edit]')
        if (annotationButton) {
          const annotation = highlightAnnotations.find((item) => item.id === annotationButton.dataset.annotationEdit)
          if (annotation) onEditAnnotation(annotation)
          return
        }
        const anchor = target.closest('a')
        if (!anchor) return
        event.preventDefault()
        if (anchor.href) window.open(anchor.href, '_blank', 'noopener,noreferrer')
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    /> : <div className="answer-content answer-supplement-content" ref={contentRef} onMouseDown={(event) => { selectionMouseDownRef.current = event.button === 0 }}>
      {answer.status === 'running' || answer.status === 'idle'
        ? <span className={`answer-waiting ${phase || ''}`}><LoaderCircle size={13} className="spin" />{phase === 'streaming' ? '正在接收补充回答…' : `正在${label}，等待当前席位回答…`}</span>
        : answer.status === 'error' ? '' : '尚未收到补充回答'}
    </div>}
    {answer.error && <div className="answer-error"><span>{answer.error}</span><button type="button" className="retry-agent-button" aria-label={`重试${label}`} disabled={running} onClick={onRetry}><RotateCcw size={13} />重试</button></div>}
  </article>
}
