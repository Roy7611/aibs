import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, Gavel, Plus, Save, Trash2 } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { MinutesMarkdownEditor } from '@/components/MinutesMarkdownEditor'
import { createEmptyTopicMinutes } from '@/lib/minutes'
import { VERDICT_DECISION_LABELS } from '@/lib/discussion'
import type { DebateSide, EvidenceLevel, EvidenceVerification, MinutesEvidence, MinutesIssue, MinutesIssueStatus, TopicMinutes } from '@/types'

const LEVEL_LABELS: Record<EvidenceLevel, string> = {
  fact: '事实',
  inference: '推断',
  speculation: '猜测',
}

const VERIFICATION_LABELS: Record<EvidenceVerification, string> = {
  unverified: '待核验',
  verified: '已核验',
  disputed: '有争议',
  stale: '已失效',
}

const STATUS_LABELS: Record<MinutesIssueStatus, string> = {
  'pending-evidence': '待论证',
  'pending-vote': '待投票',
  'pending-verdict': '待裁决',
  decided: '已裁决',
}

function cloneMinutes(minutes?: TopicMinutes): TopicMinutes {
  return JSON.parse(JSON.stringify(minutes || createEmptyTopicMinutes())) as TopicMinutes
}

interface TopicMinutesPanelProps {
  topicId: string
  topicTitle: string
  minutes?: TopicMinutes
  open: boolean
  onOpenChange: (open: boolean) => void
  onSave: (minutes: TopicMinutes) => Promise<void>
  onVoteIssue: (issueId: string) => Promise<void>
  seatSides?: Record<string, DebateSide>
  showSides?: boolean
  busy: boolean
}

export function TopicMinutesPanel({ topicId, topicTitle, minutes, open, onOpenChange, onSave, onVoteIssue, seatSides, showSides, busy }: TopicMinutesPanelProps) {
  const [draft, setDraft] = useState<TopicMinutes>(() => cloneMinutes(minutes))
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [votingIssueId, setVotingIssueId] = useState('')

  useEffect(() => {
    if (!open) return
    setDraft(cloneMinutes(minutes))
    setDirty(false)
  }, [open, topicId])

  useEffect(() => {
    if (open && !dirty) setDraft(cloneMinutes(minutes))
  }, [open, topicId, minutes, dirty])

  const references = useMemo(() => draft.issues.flatMap((issue, issueIndex) => issue.evidence
    .filter((evidence) => evidence.reference.trim())
    .map((evidence) => ({ evidence, issue, issueIndex }))), [draft.issues])
  const referenceNumbers = new Map(references.map((item, index) => [item.evidence.id, index + 1]))

  function change(next: TopicMinutes) {
    setDraft(next)
    setDirty(true)
  }

  function updateIssue(id: string, patch: Partial<MinutesIssue>) {
    change({ ...draft, issues: draft.issues.map((issue) => issue.id === id ? { ...issue, ...patch, updatedAt: new Date().toISOString() } : issue) })
  }

  function updateEvidence(issueId: string, evidenceId: string, patch: Partial<MinutesEvidence>) {
    change({
      ...draft,
      issues: draft.issues.map((issue) => issue.id === issueId ? {
        ...issue,
        updatedAt: new Date().toISOString(),
        evidence: issue.evidence.map((evidence) => evidence.id === evidenceId ? { ...evidence, ...patch } : evidence),
      } : issue),
    })
  }

  function addIssue() {
    const now = new Date().toISOString()
    const issue: MinutesIssue = {
      id: `manual-${crypto.randomUUID()}`,
      title: '',
      description: '',
      sourceType: 'manual',
      sourceLabel: '【I】手动添加',
      status: 'pending-evidence',
      evidence: [],
      createdAt: now,
      updatedAt: now,
    }
    change({ ...draft, issues: [...draft.issues, issue] })
  }

  function addEvidence(issueId: string) {
    const evidence: MinutesEvidence = {
      id: `evidence-${crypto.randomUUID()}`,
      level: 'fact',
      claim: '',
      reference: '',
      excerpt: '',
      verification: 'unverified',
    }
    change({ ...draft, issues: draft.issues.map((issue) => issue.id === issueId ? { ...issue, evidence: [...issue.evidence, evidence] } : issue) })
  }

  async function save() {
    setSaving(true)
    try {
      await onSave({ ...draft, updatedAt: new Date().toISOString() })
      setDirty(false)
    } finally {
      setSaving(false)
    }
  }

  async function voteIssue(issueId: string) {
    setVotingIssueId(issueId)
    try {
      if (dirty) await save()
      await onVoteIssue(issueId)
    } finally {
      setVotingIssueId('')
    }
  }

  return (
    <Sheet open={open} onOpenChange={(nextOpen) => {
      if (!nextOpen && dirty && !window.confirm('会议纪要还有未保存的修改，确定关闭并放弃这些修改吗？')) return
      onOpenChange(nextOpen)
    }}>
      <SheetContent side="right" className="topic-minutes-sheet" aria-label="议题会议纪要">
        <SheetHeader className="topic-minutes-header">
          <SheetTitle>会议纪要</SheetTitle>
          <SheetDescription>{topicTitle}</SheetDescription>
        </SheetHeader>

        <div className="topic-minutes-body">
          <section className="minutes-section minutes-summary-section" aria-labelledby="minutes-summary-heading">
            <div className="minutes-section-heading">
              <div><h3 id="minutes-summary-heading">纪要正文</h3></div>
            </div>
            <MinutesMarkdownEditor key={topicId} value={draft.summary} onChange={(summary) => change({ ...draft, summary, summaryEdited: true })} seatSides={seatSides} showSides={showSides} />
          </section>

          <details className="minutes-section minutes-collapsible" aria-label="待裁决问题列表">
            <summary><span>待裁决问题列表 <small>{draft.issues.length}</small></span><ChevronRight className="minutes-summary-chevron" size={15} /></summary>
            <div className="minutes-collapsible-content" id="minutes-issues-content">
              <div className="minutes-collapsible-toolbar"><p>来源包括记录人整理、我的质疑和手动添加。</p><button type="button" className="minutes-icon-text-button" onClick={addIssue}><Plus size={14} />添加问题</button></div>
            {!draft.issues.length && <div className="minutes-empty">记录人输出“待裁决：……”或你在回答中添加【质疑】后，问题会自动汇入这里。</div>}
            <div className="minutes-issue-list">
              {draft.issues.map((issue, issueIndex) => <article className="minutes-issue" key={issue.id}>
                <header className="minutes-issue-header">
                  <span className="minutes-issue-number">Q{issueIndex + 1}</span>
                  <span className="minutes-issue-source">{issue.sourceLabel}</span>
                  <button type="button" className="minutes-delete-button" aria-label={`删除问题 ${issueIndex + 1}`} title="删除这个问题及其证据" onClick={() => change({ ...draft, issues: draft.issues.filter((item) => item.id !== issue.id) })}><Trash2 size={14} /></button>
                </header>
                <div className="minutes-issue-title-row">
                  <input aria-label={`问题 ${issueIndex + 1} 标题`} placeholder="填写需要论证或裁决的问题" value={issue.title} onChange={(event) => updateIssue(issue.id, { title: event.target.value })} />
                  <select aria-label={`问题 ${issueIndex + 1} 状态`} value={issue.status} onChange={(event) => updateIssue(issue.id, { status: event.target.value as MinutesIssueStatus })}>
                    {Object.entries(STATUS_LABELS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                  </select>
                </div>
                <textarea className="minutes-issue-description" aria-label={`问题 ${issueIndex + 1} 说明`} placeholder="补充背景、各方观点或需要论证的内容" value={issue.description} onChange={(event) => updateIssue(issue.id, { description: event.target.value })} />
                <div className="minutes-issue-actions">
                  <span className={`minutes-issue-status ${issue.status}`}>{STATUS_LABELS[issue.status]}</span>
                  <button type="button" aria-label={`问题 ${issueIndex + 1} ${issue.voteRoundId ? '查看投票与裁决' : '发起投票'}`} disabled={busy || saving || !!votingIssueId || !issue.title.trim()} onClick={() => void voteIssue(issue.id)}>
                    <Gavel size={13} />{votingIssueId === issue.id ? '正在进入投票…' : issue.voteRoundId ? '查看投票与裁决' : '发起投票'}
                  </button>
                </div>
                {issue.verdict && <div className="minutes-issue-verdict">
                  <strong>我的裁决：{VERDICT_DECISION_LABELS[issue.verdict.decision]}</strong>
                  {issue.verdict.note && <p>{issue.verdict.note}</p>}
                  <time>{new Date(issue.verdict.decidedAt).toLocaleString('zh-CN')}</time>
                </div>}

                <div className="minutes-evidence-heading"><h4>事实与证据</h4><button type="button" onClick={() => addEvidence(issue.id)}><Plus size={12} />添加证据</button></div>
                {!issue.evidence.length && <p className="minutes-evidence-empty">尚未添加证据。事实需要明确出处，推断需要基于事实，猜测需要进一步验证。</p>}
                {issue.evidence.map((evidence, evidenceIndex) => <div className={`minutes-evidence ${evidence.level}`} key={evidence.id}>
                  <div className="minutes-evidence-topline">
                    <span className={`evidence-level ${evidence.level}`}>【{LEVEL_LABELS[evidence.level]}】</span>
                    {referenceNumbers.has(evidence.id) && <span className="evidence-reference-number">[{referenceNumbers.get(evidence.id)}]</span>}
                    <button type="button" className="minutes-delete-button" aria-label={`删除问题 ${issueIndex + 1} 的证据 ${evidenceIndex + 1}`} onClick={() => updateIssue(issue.id, { evidence: issue.evidence.filter((item) => item.id !== evidence.id) })}><Trash2 size={13} /></button>
                  </div>
                  <div className="minutes-evidence-selects">
                    <label>等级<select aria-label={`问题 ${issueIndex + 1} 证据 ${evidenceIndex + 1} 等级`} value={evidence.level} onChange={(event) => updateEvidence(issue.id, evidence.id, { level: event.target.value as EvidenceLevel })}>{Object.entries(LEVEL_LABELS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
                    <label>核验<select aria-label={`问题 ${issueIndex + 1} 证据 ${evidenceIndex + 1} 核验状态`} value={evidence.verification} onChange={(event) => updateEvidence(issue.id, evidence.id, { verification: event.target.value as EvidenceVerification })}>{Object.entries(VERIFICATION_LABELS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
                  </div>
                  <textarea aria-label={`问题 ${issueIndex + 1} 证据 ${evidenceIndex + 1} 内容`} placeholder="填写事实、推断或猜测的具体内容" value={evidence.claim} onChange={(event) => updateEvidence(issue.id, evidence.id, { claim: event.target.value })} />
                  <input aria-label={`问题 ${issueIndex + 1} 证据 ${evidenceIndex + 1} 参考文献`} placeholder="参考文献：标题、作者 / 机构、日期、URL 或文件" value={evidence.reference} onChange={(event) => updateEvidence(issue.id, evidence.id, { reference: event.target.value })} />
                  <textarea aria-label={`问题 ${issueIndex + 1} 证据 ${evidenceIndex + 1} 原文摘录`} placeholder="原文摘录及页码、段落等定位信息" value={evidence.excerpt} onChange={(event) => updateEvidence(issue.id, evidence.id, { excerpt: event.target.value })} />
                </div>)}
              </article>)}
            </div>
            </div>
          </details>

          <details className="minutes-section minutes-collapsible minutes-references" aria-label="引用和参考文献">
            <summary><span>引用和参考文献 <small>{references.length}</small></span><ChevronRight className="minutes-summary-chevron" size={15} /></summary>
            <div className="minutes-collapsible-content">
              <p className="minutes-collapsible-description">由各问题的证据自动生成，编号随顺序更新。</p>
              {!references.length && <div className="minutes-empty">为证据填写参考文献后，会在这里形成统一引用列表。</div>}
              <ol>{references.map(({ evidence, issueIndex }) => <li key={evidence.id}><span>[{referenceNumbers.get(evidence.id)}]</span><div><strong>{evidence.reference}</strong><small>关联 Q{issueIndex + 1} · {LEVEL_LABELS[evidence.level]} · {VERIFICATION_LABELS[evidence.verification]}</small>{evidence.excerpt && <blockquote>{evidence.excerpt}</blockquote>}</div></li>)}</ol>
            </div>
          </details>
        </div>

        <SheetFooter className="topic-minutes-footer">
          <span>{dirty ? '有未保存的修改' : draft.updatedAt ? `本地已保存 · ${new Date(draft.updatedAt).toLocaleString('zh-CN')}` : '尚未保存纪要'}</span>
          <button type="button" className="send-button" disabled={!dirty || saving} onClick={() => void save()}><Save size={15} />{saving ? '保存中…' : '保存纪要'}</button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
