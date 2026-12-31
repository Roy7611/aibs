import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Gavel, LoaderCircle, RefreshCw, X } from 'lucide-react'
import { VERDICT_DECISION_LABELS } from '@/lib/discussion'
import { markdownToHtml } from '@/lib/webAI'
import { sanitizeAnswerHtml } from '@/lib/answerHtml'
import type { MinutesIssue, UserVerdict } from '@/types'

export interface IssueSeatOption {
  code: string
  label: string
  /** 各轮原始发言；只作为 AI 提炼选项及用户核对原文的依据。 */
  positions: Record<string, string>
}

interface InlineIssueVerdictProps {
  issue: MinutesIssue
  issueNumber: number
  seatOptions: IssueSeatOption[]
  top: number
  left: number
  onClose: () => void
  onSave: (issueId: string, verdict: UserVerdict) => void
  onSummarizeOptions: (issueId: string, force?: boolean) => Promise<void>
}

function OptionMarkdown({ text }: { text: string }) {
  const html = useMemo(() => sanitizeAnswerHtml(markdownToHtml(text)), [text])
  return <div className="inline-issue-option-markdown answer-content" dangerouslySetInnerHTML={{ __html: html }} />
}

export function InlineIssueVerdict({ issue, issueNumber, seatOptions, top, left, onClose, onSave, onSummarizeOptions }: InlineIssueVerdictProps) {
  const [selectedCodes, setSelectedCodes] = useState<string[]>(issue.verdict?.selectedSeatCodes || [])
  const [note, setNote] = useState(issue.verdict?.comment || (issue.verdict?.decision === 'custom' ? issue.verdict.note : ''))
  const [summaryBusy, setSummaryBusy] = useState(false)
  const [summaryError, setSummaryError] = useState('')
  const attemptedSummaryRef = useRef('')
  const positionRoundId = issue.voteRoundId || issue.roundId
  const positionedSeatOptions = positionRoundId ? seatOptions
    .map((seat) => ({ ...seat, position: seat.positions[positionRoundId]?.trim() || '' }))
    .filter((seat) => seat.position) : []
  const summarizedSeatOptions = issue.aiOptions?.roundId === positionRoundId
    ? positionedSeatOptions.flatMap((seat) => {
      const summary = issue.aiOptions?.options[seat.code]?.trim()
      return summary ? [{ ...seat, summary }] : []
    }) : []
  const needsSummary = !!positionRoundId && positionedSeatOptions.length > 0 && summarizedSeatOptions.length !== positionedSeatOptions.length
  const summaryKey = `${issue.id}:${positionRoundId || 'none'}`

  useEffect(() => {
    setSelectedCodes(issue.verdict?.selectedSeatCodes || [])
    setNote(issue.verdict?.comment || (issue.verdict?.decision === 'custom' ? issue.verdict.note : ''))
    setSummaryError('')
    setSummaryBusy(false)
    attemptedSummaryRef.current = ''
  }, [issue.id])

  useEffect(() => {
    if (!needsSummary || attemptedSummaryRef.current === summaryKey) return
    attemptedSummaryRef.current = summaryKey
    let cancelled = false
    setSummaryBusy(true)
    setSummaryError('')
    void onSummarizeOptions(issue.id)
      .catch((error) => { if (!cancelled) setSummaryError(error instanceof Error ? error.message : 'AI 提炼选项失败，请重试。') })
      .finally(() => { if (!cancelled) setSummaryBusy(false) })
    return () => { cancelled = true }
  }, [summaryKey])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  async function retrySummary() {
    setSummaryBusy(true)
    setSummaryError('')
    try {
      await onSummarizeOptions(issue.id, true)
    } catch (error) {
      setSummaryError(error instanceof Error ? error.message : 'AI 提炼选项失败，请重试。')
    } finally {
      setSummaryBusy(false)
    }
  }

  function toggleSeat(code: string) {
    setSelectedCodes((current) => current.includes(code) ? current.filter((item) => item !== code) : [...current, code])
  }

  function saveVerdict() {
    const comment = note.trim()
    const selected = summarizedSeatOptions.filter((seat) => selectedCodes.includes(seat.code))
    if (!selected.length && !comment) return
    const adoption = selected.length
      ? `采纳席位 ${selected.map((seat) => `${seat.code}${seat.label && seat.label !== seat.code ? `（${seat.label}）` : ''}`).join('、')} 的观点。`
      : ''
    const verdict: UserVerdict = {
      decision: selected.length ? (comment ? 'revise' : 'adopt') : 'custom',
      note: [adoption, comment].filter(Boolean).join('\n\n'),
      comment,
      selectedSeatCodes: selected.map((seat) => seat.code),
      decidedAt: new Date().toISOString(),
    }
    onSave(issue.id, verdict)
    onClose()
  }

  return <section className="inline-issue-verdict" role="dialog" aria-label={`裁决 Q${issueNumber}`} style={{ top, left, maxHeight: `calc(100vh - ${top + 12}px)` }}>
    <header>
      <span className="inline-issue-verdict-icon"><Gavel size={15} /></span>
      <div><strong>Q{issueNumber} · {issue.status === 'decided' ? '已裁决' : '待裁决'}</strong><span>可单选、多选组合，或填写其他答案</span></div>
      <button type="button" aria-label="关闭逐项裁决" onClick={onClose}><X size={15} /></button>
    </header>
    <blockquote>{issue.sourceQuote || issue.title}</blockquote>
    {!!positionedSeatOptions.length && <div className="inline-issue-seat-section">
      <span>{issue.voteRoundId ? '各席投票与理由 · AI 简明选项' : '各席核心主张 · AI 简明选项'}</span>
      <small>选项由记录人 AI 提炼，可展开核对原文；未回答席位不会出现在列表中。</small>
      {summaryBusy && <div className="inline-issue-summary-status" role="status"><LoaderCircle size={15} className="spin" />记录人 AI 正在提炼 A / B / C / D 选项…</div>}
      {!!summaryError && <div className="inline-issue-summary-error" role="alert"><span>{summaryError}</span><button type="button" disabled={summaryBusy} onClick={() => void retrySummary()}><RefreshCw size={13} />重新提炼</button></div>}
      {!!summarizedSeatOptions.length && <div className="inline-issue-seat-options" role="group" aria-label="可采纳的席位观点">
        {summarizedSeatOptions.map((seat) => <article className={`inline-issue-seat-option ${selectedCodes.includes(seat.code) ? 'selected' : ''}`} data-seat-code={seat.code} key={seat.code}>
          <label className="inline-issue-option-choice">
            <input type="checkbox" aria-label={`选择席位 ${seat.code} 的观点`} checked={selectedCodes.includes(seat.code)} onChange={() => toggleSeat(seat.code)} />
            <strong>{seat.code}</strong><span>{seat.label || seat.code}</span>
          </label>
          <OptionMarkdown text={seat.summary} />
          <details className="inline-issue-original"><summary>核对 {seat.code} 席原文</summary><p>{seat.position}</p></details>
        </article>)}
      </div>}
    </div>}
    {(!positionRoundId || !positionedSeatOptions.length) && <p className="inline-issue-no-source">{positionRoundId
      ? '本问题来源轮次暂无已完成的席位回答，请先补充发言依据，再填写其他答案。'
      : '此问题尚未关联原始发言轮次，暂无可供提炼的席位观点。你可以先回到讨论补充依据，再填写其他答案。'}</p>}
    <label className="inline-issue-opinion">
      <span>其他答案 / 补充意见{selectedCodes.length ? '（与已选主张组合）' : ''}</span>
      <textarea aria-label="我的裁决意见" value={note} placeholder="没有选择符合心意的选项？在这里写下你的答案；也可对已选主张补充条件。" onChange={(event) => setNote(event.target.value)} />
    </label>
    {issue.verdict && <p className="inline-issue-current-verdict">当前：{VERDICT_DECISION_LABELS[issue.verdict.decision]} · {issue.verdict.note || '无补充说明'}</p>}
    <footer>
      <small>{selectedCodes.length ? `已选 ${selectedCodes.length} 项，可与其他答案组合` : '可多选，也可只填写其他答案'}</small>
      <button type="button" className="send-button" disabled={!note.trim() && !selectedCodes.some((code) => summarizedSeatOptions.some((seat) => seat.code === code))} onClick={saveVerdict}><Check size={14} />保存裁决</button>
    </footer>
  </section>
}
