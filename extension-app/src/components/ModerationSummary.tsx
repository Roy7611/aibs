import { useMemo } from 'react'
import { Copy } from 'lucide-react'
import { applyMinutesIssueAnchors, sanitizeAnswerHtml, type SeatTagDisplay } from '@/lib/answerHtml'
import { useTextSelection, type AnswerSelection, type QuoteToolAction } from '@/lib/textSelection'
import { TextSelectionToolbar } from '@/components/TextSelectionToolbar'
import type { MinutesIssue, QuoteAnnotation, Synthesis } from '@/types'

interface ModerationSummaryProps {
  roundId: string
  moderation: Synthesis
  recorderLabel: string
  recorderIcon: string
  seatDisplay: SeatTagDisplay
  highlightAnnotations: QuoteAnnotation[]
  issues: MinutesIssue[]
  onCopy: () => void
  onOpenIssue: (issueId: string, anchor: HTMLElement) => void
  onToolAction: (action: QuoteToolAction, selection: AnswerSelection) => void
  onEditAnnotation: (annotation: QuoteAnnotation) => void
}

function moderationHtml(moderation: Synthesis, seatDisplay: SeatTagDisplay, annotations: QuoteAnnotation[], issues: MinutesIssue[]): string {
  const template = document.createElement('template')
  template.innerHTML = sanitizeAnswerHtml(moderation.html, moderation.text, annotations, seatDisplay)
  applyMinutesIssueAnchors(template.content, issues)
  return template.innerHTML
}

export function ModerationSummary({ roundId, moderation, recorderLabel, recorderIcon, seatDisplay, highlightAnnotations, issues, onCopy, onOpenIssue, onToolAction, onEditAnnotation }: ModerationSummaryProps) {
  const highlightSignature = JSON.stringify(highlightAnnotations)
  const issueSignature = JSON.stringify(issues)
  const seatDisplaySignature = JSON.stringify(seatDisplay)
  const html = useMemo(
    () => moderationHtml(moderation, seatDisplay, highlightAnnotations, issues),
    // 选中文字只弹出工具条，不能重建纪要 DOM，否则浏览器选区会被清空。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [moderation, highlightSignature, issueSignature, seatDisplaySignature],
  )
  const { contentRef, selection, selectionMouseDownRef, choose } = useTextSelection('minutes', onToolAction)

  return <article className="moderation-summary" id={`${roundId}-moderation`} aria-label="本轮会议纪要">
    <header>
      <span className="answer-avatar"><img src={recorderIcon} alt="" /></span>
      <div><strong>记录人 {recorderLabel} · 会议纪要</strong><span>共享上下文由记录人 AI 撰写，程序不代写，不代替你裁决</span></div>
      <time>{new Date(moderation.createdAt).toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time>
    </header>
    <TextSelectionToolbar selection={selection} onChoose={choose} allowDeepen={false} />
    <div
      className="answer-content moderation-content"
      ref={contentRef}
      onMouseDown={(event) => { selectionMouseDownRef.current = event.button === 0 }}
      onClick={(event) => {
        const target = event.target as HTMLElement
        const issueAnchor = target.closest<HTMLElement>('[data-minutes-issue]')
        if (issueAnchor?.dataset.minutesIssue) {
          onOpenIssue(issueAnchor.dataset.minutesIssue, issueAnchor)
          return
        }
        const annotationButton = target.closest<HTMLElement>('[data-annotation-edit]')
        if (!annotationButton) return
        const annotation = highlightAnnotations.find((item) => item.id === annotationButton.dataset.annotationEdit)
        if (annotation) onEditAnnotation(annotation)
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
    <footer><button type="button" onClick={onCopy}><Copy size={14} />复制小结</button></footer>
  </article>
}
