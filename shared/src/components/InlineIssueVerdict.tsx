import { useEffect, useState } from 'react'
import { Check, Gavel, X } from 'lucide-react'
import { VERDICT_DECISION_LABELS } from '@/lib/discussion'
import type { MinutesIssue, UserVerdict } from '@/types'

export interface IssueSeatOption {
  code: string
  label: string
}

interface InlineIssueVerdictProps {
  issue: MinutesIssue
  issueNumber: number
  seatOptions: IssueSeatOption[]
  top: number
  left: number
  onClose: () => void
  onSave: (issueId: string, verdict: UserVerdict) => void
}

export function InlineIssueVerdict({ issue, issueNumber, seatOptions, top, left, onClose, onSave }: InlineIssueVerdictProps) {
  const [note, setNote] = useState(issue.verdict?.note || '')

  useEffect(() => {
    setNote(issue.verdict?.note || '')
  }, [issue.id, issue.verdict?.note, issue.verdict?.decidedAt])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  function chooseSeat(code: string, label: string) {
    const seat = label && label !== code ? `${code}（${label}）` : code
    onSave(issue.id, {
      decision: 'adopt',
      note: `采纳席位 ${seat} 的观点。`,
      decidedAt: new Date().toISOString(),
    })
    onClose()
  }

  function saveOpinion() {
    if (!note.trim()) return
    onSave(issue.id, {
      decision: 'custom',
      note: note.trim(),
      decidedAt: new Date().toISOString(),
    })
    onClose()
  }

  return <section className="inline-issue-verdict" role="dialog" aria-label={`裁决 Q${issueNumber}`} style={{ top, left }}>
    <header>
      <span className="inline-issue-verdict-icon"><Gavel size={15} /></span>
      <div><strong>Q{issueNumber} · {issue.status === 'decided' ? '已裁决' : '待裁决'}</strong><span>选择一方观点，或写下你的意见</span></div>
      <button type="button" aria-label="关闭逐项裁决" onClick={onClose}><X size={15} /></button>
    </header>
    <blockquote>{issue.sourceQuote || issue.title}</blockquote>
    {!!seatOptions.length && <div className="inline-issue-seat-section">
      <span>采纳哪一方的观点？</span>
      <div className="inline-issue-seat-options">
        {seatOptions.map((seat) => <button type="button" key={seat.code} title={`采纳席位 ${seat.code} 的观点`} onClick={() => chooseSeat(seat.code, seat.label)}>
          <strong>{seat.code}</strong><span>{seat.label || seat.code}</span>
        </button>)}
      </div>
    </div>}
    <label className="inline-issue-opinion">
      <span>或者，表达你的裁决意见</span>
      <textarea aria-label="我的裁决意见" value={note} placeholder="例如：先采用 A 的路径，但保留 B 的验证指标。" onChange={(event) => setNote(event.target.value)} />
    </label>
    {issue.verdict && <p className="inline-issue-current-verdict">当前：{VERDICT_DECISION_LABELS[issue.verdict.decision]} · {issue.verdict.note || '无补充说明'}</p>}
    <footer>
      <small>结果会保存到当前议题</small>
      <button type="button" className="send-button" disabled={!note.trim()} onClick={saveOpinion}><Check size={14} />保存意见</button>
    </footer>
  </section>
}
