import { useEffect, useState } from 'react'
import { Check, Download, ExternalLink, Gavel, LoaderCircle, RotateCcw, Save } from 'lucide-react'
import { parseVoteAnswer, VERDICT_DECISION_LABELS } from '@/lib/discussion'
import { sanitizeAnswerHtml, type SeatTagDisplay } from '@/lib/answerHtml'
import type { AgentDefinition, AgentId, Answer, Round, UserVerdict, VerdictDecision, VoteChoice } from '@/types'

const VOTE_LABELS: Record<VoteChoice, string> = {
  yes: '赞成',
  no: '反对',
  abstain: '弃权',
}

function markdownCell(text: string): string {
  return (text || '—').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>')
}

function voteConclusionMarkdown(
  round: Round,
  seatIds: AgentId[],
  agents: Record<AgentId, AgentDefinition>,
  seatLabels: Partial<Record<AgentId, string>>,
  verdict: UserVerdict,
): string {
  const rows = seatIds.map((id) => ({ id, answer: round.answers[id], vote: parseVoteAnswer(round.answers[id]) }))
  const counts: Record<VoteChoice, number> = { yes: 0, no: 0, abstain: 0 }
  rows.forEach(({ vote }) => { if (vote) counts[vote.choice] += 1 })
  const table = rows.map(({ id, answer, vote }) => {
    const choice = vote ? VOTE_LABELS[vote.choice] : answer?.status === 'error' ? '投票失败' : answer?.status === 'running' ? '投票中' : '未识别'
    const reason = vote?.reason || answer?.text || answer?.error || '尚未回答'
    return `| ${seatLabels[id] || '席位 ?'}（${agents[id].model}） | ${choice} | ${markdownCell(reason)} |`
  }).join('\n')
  const maxVotes = Math.max(counts.yes, counts.no, counts.abstain)
  const leaders = (Object.keys(counts) as VoteChoice[]).filter((choice) => counts[choice] === maxVotes && maxVotes > 0)
  const minority = leaders.length === 1
    ? rows.filter(({ vote }) => vote && vote.choice !== leaders[0])
    : []
  const minorityText = minority.length
    ? minority.map(({ id, vote }) => `- **${seatLabels[id] || '席位 ?'}（${VOTE_LABELS[vote!.choice]}）**：${vote!.reason}`).join('\n')
    : leaders.length === 1 ? '无。' : '未形成唯一多数，少数意见不作自动归类。'

  return `# 表决项\n\n${round.prompt}\n\n## 各席位投票\n\n| 席位 | 表决 | 理由 |\n| --- | --- | --- |\n${table || '| — | 尚未投票 | — |'}\n\n## 票数统计\n\n- 赞成：${counts.yes}\n- 反对：${counts.no}\n- 弃权：${counts.abstain}\n\n## 我的裁决\n\n- 决定：${VERDICT_DECISION_LABELS[verdict.decision]}\n- 说明：${verdict.note.trim() || '无补充说明'}\n- 时间：${new Date(verdict.decidedAt).toLocaleString('zh-CN')}\n\n## 少数意见\n\n${minorityText}\n`
}

function VoteStatus({ answer, vote }: { answer?: Answer; vote: ReturnType<typeof parseVoteAnswer> }) {
  if (answer?.status === 'running') return <span className="vote-choice pending"><LoaderCircle size={13} className="spin" />投票中</span>
  if (answer?.status === 'error') return <span className="vote-choice error">失败</span>
  if (vote) return <span className={`vote-choice ${vote.choice}`}>{VOTE_LABELS[vote.choice]}</span>
  if (answer?.status === 'done') return <span className="vote-choice unparsed">已回答</span>
  return <span className="vote-choice pending">未投票</span>
}

export function VoteBoard({
  round,
  roundIndex,
  seatIds,
  agents,
  seatLabels,
  seatDisplay,
  icons,
  working,
  draft,
  onDraftChange,
  onSaveVerdict,
  onSaveConclusion,
  onExport,
  onReturnToDiscussion,
  onOpenAgent,
}: {
  round: Round
  roundIndex: number
  seatIds: AgentId[]
  agents: Record<AgentId, AgentDefinition>
  seatLabels: Partial<Record<AgentId, string>>
  seatDisplay?: SeatTagDisplay
  icons: Record<AgentId, string>
  working: boolean
  draft: string
  onDraftChange: (roundId: string, value: string) => void
  onSaveVerdict: (round: Round, verdict: UserVerdict, markdown: string) => Promise<void>
  onSaveConclusion: (round: Round, markdown: string) => boolean
  onExport: (round: Round, markdown: string) => void
  onReturnToDiscussion: () => void
  onOpenAgent: (agentId: AgentId) => void
}) {
  const [decision, setDecision] = useState<VerdictDecision>(round.userVerdict?.decision || 'adopt')
  const [note, setNote] = useState(round.userVerdict?.note || '')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setDecision(round.userVerdict?.decision || 'adopt')
    setNote(round.userVerdict?.note || '')
  }, [round.id, round.userVerdict?.decision, round.userVerdict?.note, round.userVerdict?.decidedAt])

  const rows = seatIds.map((id) => ({ id, answer: round.answers[id], vote: parseVoteAnswer(round.answers[id]) }))
  const counts: Record<VoteChoice, number> = { yes: 0, no: 0, abstain: 0 }
  rows.forEach(({ vote }) => { if (vote) counts[vote.choice] += 1 })
  const hasRunning = rows.some(({ answer }) => answer?.status === 'running')
  const hasAnswers = rows.some(({ answer }) => answer?.status === 'done')
  const previewVerdict: UserVerdict = {
    decision,
    note,
    decidedAt: round.userVerdict?.decidedAt || new Date().toISOString(),
  }
  const automaticMarkdown = voteConclusionMarkdown(round, seatIds, agents, seatLabels, previewVerdict)
  const editorValue = draft || automaticMarkdown

  async function saveVerdict() {
    setSaving(true)
    try {
      const verdict: UserVerdict = { decision, note: note.trim(), decidedAt: new Date().toISOString() }
      const markdown = draft || voteConclusionMarkdown(round, seatIds, agents, seatLabels, verdict)
      await onSaveVerdict(round, verdict, markdown)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="vote-board" id={`${round.id}-answers`}>
      <div className="vote-board-heading">
        <div><Gavel size={17} /><span><strong>独立投票</strong><small>各席位未看到历史选票或本轮其他选票</small></span></div>
        <div className="vote-totals" aria-label="票数统计">
          <span className="yes">赞成 {counts.yes}</span>
          <span className="no">反对 {counts.no}</span>
          <span className="abstain">弃权 {counts.abstain}</span>
        </div>
      </div>
      <div className="vote-table-wrap">
        <table className="vote-table">
          <thead><tr><th>AI 席位</th><th>表决</th><th>理由与原文</th><th>原网页</th></tr></thead>
          <tbody>
            {rows.map(({ id, answer, vote }) => (
              <tr key={id} id={`${round.id}-${id}`} data-agent={id}>
                <th scope="row"><span className="vote-seat"><span className="answer-avatar"><img src={icons[id]} alt="" /></span><span><strong>{seatLabels[id] || '席位 ?'} · {agents[id].model}</strong><small>独立投票</small></span></span></th>
                <td><VoteStatus answer={answer} vote={vote} /></td>
                <td>
                  {answer?.status === 'done' ? <details className="vote-reason" open={!!vote}>
                    <summary>{vote ? '查看理由' : '未识别标准选票，查看原文'}</summary>
                    <div className="vote-reason-text" dangerouslySetInnerHTML={{ __html: sanitizeAnswerHtml('', vote?.reason || answer.text, [], { ...seatDisplay, showSides: false }) }} />
                  </details> : <span className="vote-waiting">{answer?.error || (answer?.status === 'running' ? '正在等待该席位独立投票…' : '本轮未提问')}</span>}
                </td>
                <td><button type="button" className="vote-open-button" aria-label={`打开 ${agents[id].model} 原网页`} onClick={() => onOpenAgent(id)}><ExternalLink size={14} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="user-verdict-block">
        <div className="user-verdict-title"><span className="user-avatar">I</span><div><strong>我的裁决</strong><small>AI 投票仅供你判断，不自动替代你的决定</small></div></div>
        <div className="user-verdict-fields">
          <label>裁决结果
            <select aria-label={`第 ${roundIndex + 1} 轮我的裁决`} value={decision} disabled={working || saving} onChange={(event) => setDecision(event.target.value as VerdictDecision)}>
              {(Object.keys(VERDICT_DECISION_LABELS) as VerdictDecision[]).map((value) => <option value={value} key={value}>{VERDICT_DECISION_LABELS[value]}</option>)}
            </select>
          </label>
          <label className="verdict-note-field">裁决说明
            <textarea aria-label={`第 ${roundIndex + 1} 轮裁决说明`} value={note} disabled={working || saving} placeholder="写明采纳、否决或修改的依据，以及仍需验证的条件。" onChange={(event) => setNote(event.target.value)} />
          </label>
        </div>
        <div className="verdict-actions">
          <button type="button" className="secondary-button" disabled={working || saving || hasRunning || !hasAnswers} onClick={() => void saveVerdict()}>{saving ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />}保存裁决与成果</button>
          <button type="button" className="secondary-button" disabled={working || saving} onClick={onReturnToDiscussion}><RotateCcw size={15} />返回讨论</button>
          <span className="saved-indicator">{round.userVerdict ? `已裁决 · ${new Date(round.userVerdict.decidedAt).toLocaleString('zh-CN')}` : '等待你的裁决'}</span>
        </div>
      </div>

      <div className="conclusion-block vote-conclusion">
        <div className="vote-conclusion-heading"><div><strong>最终成果</strong><small>已汇总表决项、选票、你的裁决与少数意见，可继续编辑 Markdown</small></div></div>
        <textarea
          className="conclusion-editor"
          aria-label={`第 ${roundIndex + 1} 轮最终成果`}
          value={editorValue}
          disabled={working || saving}
          onChange={(event) => onDraftChange(round.id, event.target.value)}
        />
        <div className="conclusion-actions">
          <button type="button" className="secondary-button" disabled={working || saving || !editorValue.trim()} onClick={() => onSaveConclusion(round, editorValue)}><Save size={15} />保存成果</button>
          <button type="button" className="secondary-button" disabled={working || saving || !editorValue.trim()} onClick={() => onExport(round, editorValue)}><Download size={15} />导出 MD</button>
          <span className="saved-indicator">{round.conclusion ? `成果已保存 · ${new Date(round.conclusion.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` : '成果尚未保存'}</span>
        </div>
      </div>
    </div>
  )
}
