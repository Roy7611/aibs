import { useMemo } from 'react'
import { Copy } from 'lucide-react'
import { applyMinutesIssueAnchors, sanitizeAnswerHtml, type SeatTagDisplay } from '@/lib/answerHtml'
import { useTextSelection, type AnswerSelection, type QuoteToolAction } from '@/lib/textSelection'
import { TextSelectionToolbar } from '@/components/TextSelectionToolbar'
import type { MinutesIssue, QuoteAnnotation, Synthesis } from '@/types'

interface RoundComparisonProps {
  comparison: Synthesis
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

function comparisonHtml(comparison: Synthesis, seatDisplay: SeatTagDisplay, annotations: QuoteAnnotation[], issues: MinutesIssue[]): string {
  const template = document.createElement('template')
  template.innerHTML = sanitizeAnswerHtml(comparison.html, comparison.text, annotations, seatDisplay)
  applyMinutesIssueAnchors(template.content, issues)
  template.content.querySelectorAll('h2').forEach((heading) => {
    const text = heading.textContent || ''
    const section = text.includes('共识') ? 'consensus'
      : text.includes('对照') ? 'comparison'
        : text.includes('分歧') ? 'difference'
          : text.includes('裁决') ? 'verdict' : 'other'
    heading.dataset.comparisonSection = section
  })
  template.content.querySelectorAll('table').forEach((table) => table.classList.add('comparison-table'))
  return template.innerHTML
}

export function RoundComparison({ comparison, recorderLabel, recorderIcon, seatDisplay, highlightAnnotations, issues, onCopy, onOpenIssue, onToolAction, onEditAnnotation }: RoundComparisonProps) {
  const highlightSignature = JSON.stringify(highlightAnnotations)
  const issueSignature = JSON.stringify(issues)
  const seatDisplaySignature = JSON.stringify(seatDisplay)
  const html = useMemo(
    () => comparisonHtml(comparison, seatDisplay, highlightAnnotations, issues),
    // 选中文字只弹出工具条，不能重建对照 DOM，否则浏览器选区会被清空。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [comparison, highlightSignature, issueSignature, seatDisplaySignature],
  )
  const { contentRef, selection, selectionMouseDownRef, choose } = useTextSelection('comparison', onToolAction)

  return <article className="round-comparison" aria-label="求同存异观点对照">
    <header>
      <span className="answer-avatar"><img src={recorderIcon} alt="" /></span>
      <div><strong>求同存异 · 观点对照</strong><span>记录人 {recorderLabel} · 仅比较本轮有效回答，不代替会议纪要或你的裁决</span></div>
      <time>{new Date(comparison.createdAt).toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time>
      <button type="button" title="复制本轮观点对照" onClick={onCopy}><Copy size={14} />复制</button>
    </header>
    <TextSelectionToolbar selection={selection} onChoose={choose} />
    <div
      className="comparison-content answer-content"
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
  </article>
}
