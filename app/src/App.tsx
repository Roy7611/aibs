import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from 'next-themes'
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  BookOpenText,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleHelp,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Folder,
  FolderOpen,
  Gavel,
  HardDrive,
  ListTree,
  LayoutTemplate,
  ListFilter,
  LoaderCircle,
  LocateFixed,
  Maximize2,
  MessageSquare,
  MessageSquarePlus,
  MessageSquareQuote,
  MessagesSquare,
  Mic,
  Minimize2,
  Moon,
  MoreVertical,
  NotebookPen,
  PanelLeftClose,
  Paperclip,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Scale,
  Send,
  Settings,
  Square,
  SquarePen,
  Sun,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { appendDiscussionEvents, clearProjects, clearTopics, listAllDiscussionEvents, listCustomTemplates, listDiscussionEvents, listProjects, listTopics, putCustomTemplate, putProject, putTopic, removeCustomTemplate, removeDiscussionEvent, removeProject as removeProjectRecord, removeRoundEvents, removeTopic, syncRoundEvents } from '@/lib/db'
import { sortProjects } from '@/lib/projects'
import { fileToPayload, isExtension, sendExtensionMessage } from '@/lib/extension'
import { buildContextPackets, buildDebateModerationPrompt, createRoundEventDrafts, formatQuotedQuestion, normalizeDiscussionEvents, normalizeDiscussionStage, QUOTE_STANCE_LABELS, recorderAgentId, resolveMentionedAgents, seatCodeAt, seatCodeForAgent, seatNickname, seatRole, seatSide, snapshotSeatCodes, snapshotSeatSides, VERDICT_DECISION_LABELS } from '@/lib/discussion'
import { sanitizeAnswerHtml, type SeatTagDisplay } from '@/lib/answerHtml'
import { collectTopicMinutes, patchTopicMinutesIssue } from '@/lib/minutes'
import { VoteBoard } from '@/components/VoteBoard'
import { TopicMinutesPanel } from '@/components/TopicMinutesPanel'
import { ProjectTemplateManager } from '@/components/ProjectTemplateManager'
import { ProjectTemplateIcon } from '@/components/ProjectTemplateIcon'
import { DEFAULT_PROJECT_TEMPLATE_ID, OUTPUT_FORMAT_LABELS, PRESET_PROJECT_TEMPLATES, projectTemplateById } from '@/lib/templates'
import type { AgentDefinition, AgentId, Answer, ContextBrief, ContextPacket, DebateSide, DiscussionEvent, DiscussionStage, ExtensionResult, Project, ProjectTemplate, QuoteAnnotation, QuoteStance, Round, Synthesis, Topic, TopicMinutes, UserVerdict } from '@/types'

const AGENTS: Record<AgentId, AgentDefinition> = {
  deepseek: { id: 'deepseek', shortName: 'D', model: 'DeepSeek', color: '#65b9f2', description: '深度推理与技术拆解' },
  kimi: { id: 'kimi', shortName: 'K', model: 'Kimi', color: '#8a9cff', description: '独立分析与方案组织' },
  doubao: { id: 'doubao', shortName: 'DB', model: '豆包', color: '#6f9ff8', description: '字节跳动豆包网页对话' },
  qwen: { id: 'qwen', shortName: 'Q', model: '通义千问', color: '#c69bf2', description: '阿里通义千问网页对话' },
  yuanbao: { id: 'yuanbao', shortName: 'Y', model: '腾讯元宝', color: '#68c8ad', description: '腾讯元宝网页对话' },
  chatgpt: { id: 'chatgpt', shortName: 'GPT', model: 'ChatGPT', color: '#8ab5a8', description: 'OpenAI 网页对话' },
  claude: { id: 'claude', shortName: 'CL', model: 'Claude', color: '#d69a78', description: 'Anthropic 网页对话' },
  google: { id: 'google', shortName: 'G', model: 'Google AI', color: '#a6d85f', description: '搜索 AI 模式与资料视角' },
  gemini: { id: 'gemini', shortName: 'GE', model: 'Gemini', color: '#6f9ff8', description: 'Google Gemini 网页对话' },
}
const PRESET_AGENTS: AgentId[] = ['deepseek', 'kimi', 'doubao', 'qwen', 'yuanbao', 'chatgpt', 'claude', 'google', 'gemini']
const DEFAULT_AGENTS: AgentId[] = ['deepseek', 'kimi']
const DEFAULT_AGENT_NICKNAMES: Partial<Record<AgentId, string>> = {
  deepseek: '老弟',
  kimi: '老K',
  doubao: '老豆',
  yuanbao: '阿宝',
  google: '老哥',
  gemini: '阿娟',
}
const AGENT_ICONS: Record<AgentId, string> = {
  deepseek: './deepseek.png',
  kimi: './kimi.ico',
  doubao: './doubao.svg',
  qwen: './qwen.png',
  yuanbao: './yuanbao.ico',
  chatgpt: './chatgpt.ico',
  claude: './claude.svg',
  google: './google.png',
  gemini: './gemini.png',
}
const MAX_FILE_SIZE = 8 * 1024 * 1024
const STAGES: Array<{ id: DiscussionStage; label: string; title: string; description: string }> = [
  { id: 'think', label: '各抒己见', title: '各席位独立问答', description: '各 AI 只保留自己与你的问答上下文，充分发散不同视角。' },
  { id: 'debate', label: '自由辩论', title: '共享上下文讨论流', description: '围绕异同点相互评价、反驳和追问，支持 @ 指定席位。' },
  { id: 'vote', label: '投票表决', title: '独立投票与你的裁决', description: '各 AI 独立投票并说明理由，最终由你裁决和输出成果。' },
]
const STAGE_ICONS = { think: MessagesSquare, debate: Scale, vote: Gavel }
const WORK_MODES = STAGES.filter((stage) => stage.id !== 'vote')
type WorkMode = 'think' | 'debate'

interface SpeechResultEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>
}
interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: SpeechResultEventLike) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

function emptyAnswer(status: Answer['status'] = 'idle'): Answer {
  return {
    status,
    text: '',
    html: '',
    error: '',
    url: '',
    phase: status === 'idle' ? 'connecting' : status === 'running' ? 'thinking' : undefined,
  }
}

function answerAttachments(html: string) {
  const source = document.createElement('template')
  source.innerHTML = html
  return [...source.content.querySelectorAll<HTMLElement>('[data-qianwen-card], [data-card-type="doc_common_card"]')].map((card, index) => {
    let format = ''
    try {
      const extra = JSON.parse(card.getAttribute('data-exposure-extra') || '{}')
      format = String(extra.format || '').toUpperCase()
    } catch {
      // Keep the attachment readable even when its tracking metadata changes.
    }
    const title = card.querySelector('[class^="title-"]')?.textContent?.trim() || '未命名附件'
    const tag = card.querySelector('[class^="tag-"]')?.textContent?.trim() || ''
    const description = card.querySelector('[class^="description-"]')?.textContent?.trim() || ''
    return { id: card.getAttribute('data-message-id') || String(index), title, format, meta: [tag, description].filter(Boolean).join(' · ') }
  })
}

function mergeRecoveredRounds(topic: Topic, session?: { rounds: Round[] }): Topic {
  if (!session?.rounds.length) return topic
  const rounds = [...topic.rounds]
  for (const recovered of session.rounds) {
    if (rounds.some((round) => round.id === recovered.id)) continue
    const recoveredTime = new Date(recovered.createdAt).getTime()
    const index = rounds.findIndex((local) => {
      const interrupted = Object.values(local.answers).some((answer) => /message channel closed|asynchronous response/i.test(answer?.error || ''))
      return interrupted && local.prompt === recovered.prompt && Math.abs(new Date(local.createdAt).getTime() - recoveredTime) < 5000
    })
    if (index < 0) continue
    const local = rounds[index]
    rounds[index] = { ...recovered, id: local.id, prompt: local.prompt, stage: local.stage, seatCodes: local.seatCodes, seatSides: local.seatSides, attachments: local.attachments, minutesIssueId: local.minutesIssueId, returnStage: local.returnStage }
  }
  return { ...topic, rounds }
}

function createProject(name = '未命名项目', template: ProjectTemplate = PRESET_PROJECT_TEMPLATES.at(-1)!): Project {
  const now = new Date().toISOString()
  return { id: `project-${crypto.randomUUID()}`, name, template: { ...template, outputFormats: [...template.outputFormats], seatRoles: { ...(template.seatRoles || {}) } }, createdAt: now, updatedAt: now }
}

function defaultSeatNicknames(seatOrder: AgentId[]): Record<string, string> {
  return Object.fromEntries(seatOrder.map((id, index) => [seatCodeAt(index), DEFAULT_AGENT_NICKNAMES[id] || AGENTS[id].model]))
}

function defaultSeatSides(seatOrder: AgentId[]): Record<string, DebateSide> {
  return Object.fromEntries(seatOrder.map((_, index) => [seatCodeAt(index), index % 2 === 0 ? 'red' : 'blue']))
}

function createTopic(projectId: string, id = `topic-${crypto.randomUUID()}`, title = '新话题', projectTemplate?: ProjectTemplate): Topic {
  const now = new Date().toISOString()
  return { id, projectId, title, createdAt: now, updatedAt: now, rounds: [], selectedAgentIds: DEFAULT_AGENTS, seatOrder: DEFAULT_AGENTS, seatRoles: { ...(projectTemplate?.seatRoles || {}) }, seatNicknames: defaultSeatNicknames(DEFAULT_AGENTS), seatSides: defaultSeatSides(DEFAULT_AGENTS), recorderSeat: 'A', activeStage: 'think', moderatorEnabled: true, deliveries: {} }
}

function normalizeTopic(topic: Topic, fallbackProjectId: string): Topic {
  const seatOrder = topic.seatOrder?.length ? [...topic.seatOrder] : [...topic.selectedAgentIds]
  const legacyRecorder = topic.chairmanId && seatOrder.includes(topic.chairmanId) ? topic.chairmanId : topic.selectedAgentIds[0]
  const migratedRecorderSeat = seatCodeAt(Math.max(0, seatOrder.indexOf(legacyRecorder)))
  const recorderSeat = topic.selectedAgentIds.some((id) => seatCodeAt(seatOrder.indexOf(id)) === topic.recorderSeat)
    ? topic.recorderSeat
    : topic.selectedAgentIds.some((id) => seatCodeAt(seatOrder.indexOf(id)) === migratedRecorderSeat)
      ? migratedRecorderSeat
      : seatCodeAt(seatOrder.indexOf(topic.selectedAgentIds[0]))
  const seatCodes = Object.fromEntries(seatOrder.map((id, index) => [id, seatCodeAt(index)]))
  const defaultNicknames = defaultSeatNicknames(seatOrder)
  const seatNicknames = Object.fromEntries(seatOrder.map((id, index) => {
    const code = seatCodeAt(index)
    return [code, topic.seatNicknames?.[code] || topic.seatNicknames?.[id] || defaultNicknames[code]]
  }))
  const defaultSides = defaultSeatSides(seatOrder)
  const seatSides = Object.fromEntries(seatOrder.map((_, index) => {
    const code = seatCodeAt(index)
    return [code, topic.seatSides?.[code] || defaultSides[code]]
  })) as Record<string, DebateSide>
  const roundSeatSides = Object.fromEntries(seatOrder.map((id) => [id, seatSides[seatCodes[id]]])) as Partial<Record<AgentId, DebateSide>>
  return {
    ...topic,
    projectId: topic.projectId || fallbackProjectId,
    activeStage: normalizeDiscussionStage(topic.activeStage),
    seatOrder,
    seatRoles: topic.seatRoles || {},
    seatNicknames,
    seatSides,
    recorderSeat,
    chairmanId: undefined,
    moderatorEnabled: topic.moderatorEnabled !== false,
    deliveries: topic.deliveries || {},
    rounds: topic.rounds.flatMap((round) => {
      if (round.stage) return [{ ...round, stage: normalizeDiscussionStage(round.stage) }]
      const base = { ...round, stage: 'think' as DiscussionStage, analysis: undefined, verdict: undefined, conclusion: undefined }
      const migrated: Round[] = [base]
      if (round.analysis) {
        const answer = { ...emptyAnswer('done'), text: round.analysis.text, html: round.analysis.html }
        migrated.push({ id: `${round.id}-analysis`, prompt: '异同与裁决分析', createdAt: round.analysis.createdAt, stage: 'debate', answers: { [round.analysis.chairmanId]: answer } })
      }
      if (round.verdict) migrated.push({ id: `${round.id}-verdict`, prompt: round.verdict, createdAt: round.createdAt, stage: 'vote', answers: {} })
      if (round.conclusion) {
        const answer = { ...emptyAnswer('done'), text: round.conclusion.markdown, html: '' }
        migrated.push({ id: `${round.id}-summary`, prompt: '最终结论', createdAt: round.conclusion.updatedAt, stage: 'vote', answers: round.conclusion.chairmanId === 'user' ? {} : { [round.conclusion.chairmanId]: answer }, conclusion: round.conclusion })
      }
      return migrated
    }).map((round) => ({
      ...round,
      seatCodes: round.seatCodes || seatCodes,
      seatSides: round.seatSides || roundSeatSides,
    })),
  }
}

function mockDiscussion(prompt: string, selected: AgentId[], stage: DiscussionStage): Round {
  return {
    id: `preview-${Date.now()}`,
    prompt,
    createdAt: new Date().toISOString(),
    stage,
    answers: Object.fromEntries(selected.map((id) => {
      const vote = id === 'kimi' ? '反对' : '赞成'
      return [id, {
        ...emptyAnswer('done'),
        text: stage === 'vote'
          ? `表决：${vote}\n理由：【演示回答】${AGENTS[id].model} 根据当前材料独立判断，仍需用小范围实验验证关键假设。`
          : `【演示回答，未连接真实 AI】${AGENTS[id].model} 对“${prompt}”的${stage === 'debate' ? '辩论回应' : '独立分析'}`,
        html: stage === 'vote'
          ? `<p><strong>表决：${vote}</strong></p><p>理由：【演示回答】根据当前材料独立判断，仍需验证关键假设。</p>`
          : `<h3>演示回答 · ${AGENTS[id].model}</h3><p><strong>当前预览未连接真实 AI。</strong></p><p>围绕“${prompt}”，先明确目标与约束，再用小范围实验验证关键假设。</p><ul><li>拆解问题与现有条件</li><li>给出可执行的第一步</li><li>标注需要进一步验证的风险</li></ul>`,
      }]
    })) as Round['answers'],
  }
}

function mockModeration(round: Round, chairmanId: AgentId): Synthesis {
  return {
    chairmanId,
    createdAt: new Date().toISOString(),
    text: `## 研究目标与当前问题\n围绕“${round.prompt}”形成可验证的方案。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n各方保留关于优先约束的不同理由。\n\n## 共识与核心分歧\n共识是先用小范围实验验证；分歧在于优先验证哪项约束。\n\n## 下一步与所需证据\n补充一个可比较的实验指标；下一轮只讨论验证指标。`,
    html: '<h2>研究目标与当前问题</h2><p>形成可验证的方案。</p><h2>用户确认与裁决</h2><p>暂无。</p><h2>各方关键立场与依据</h2><p>各方保留关于优先约束的不同理由。</p><h2>共识与核心分歧</h2><p>先用小范围实验验证。</p><h2>下一步与所需证据</h2><p>下一轮只讨论验证指标。</p>',
  }
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function AnswerSeatPlaceholder({ agentId, seatCode, nickname, role, side, disabled, onFollowUp }: { agentId: AgentId; seatCode: string; nickname?: string; role?: string; side?: DebateSide; disabled: boolean; onFollowUp: () => void }) {
  const agent = AGENTS[agentId]
  return (
    <div className={`answer-seat-placeholder ${side ? `side-${side}` : ''}`} data-agent={agentId} aria-label={`席位 ${seatCode}本轮未提问`}>
      <span className="answer-avatar"><img src={AGENT_ICONS[agentId]} alt="" /></span>
      <span>{nickname || `席位 ${seatCode}`}{role ? ` · ${role}` : ''}{side ? ` · ${side === 'red' ? '红方' : '蓝方'}` : ''} · {agent.model} · 本轮未提问</span>
      <button type="button" className="follow-up-agent-button" aria-label={`补问 ${agent.model}`} title={`只向 ${agent.model} 补发本轮问题，不影响其他席位`} disabled={disabled} onClick={onFollowUp}><MessageSquarePlus size={13} />补问</button>
    </div>
  )
}

interface AnswerSelection {
  quote: string
  prefix: string
  suffix: string
  top: number
  left: number
  rects: Array<{ top: number; left: number; width: number; height: number }>
}

type QuoteToolAction = QuoteStance

function rangeText(range: Range) {
  const content = range.cloneContents()
  content.querySelectorAll('.answer-quote-bubble, button').forEach((node) => node.remove())
  return content.textContent || ''
}

function AnswerCard({ roundId, agentId, seatCode, nickname, role, side, seatDisplay, answer, annotations, highlightAnnotations, collapsed, reading, retryDisabled, onOpen, onCopy, onToolAction, onEditAnnotation, onDeleteAnnotation, onQuoteAnnotation, onToggleCollapsed, onToggleRead, onSkip, onRetry, onDelete }: {
  roundId: string
  agentId: AgentId
  seatCode: string
  nickname?: string
  role?: string
  side?: DebateSide
  seatDisplay: SeatTagDisplay
  answer: Answer
  annotations: QuoteAnnotation[]
  highlightAnnotations: QuoteAnnotation[]
  collapsed: boolean
  reading: boolean
  retryDisabled: boolean
  onOpen: (agentId: AgentId) => void
  onCopy: (text: string) => void
  onToolAction: (action: QuoteToolAction, selection: AnswerSelection) => void
  onEditAnnotation: (annotation: QuoteAnnotation) => void
  onDeleteAnnotation: (annotation: QuoteAnnotation) => void
  onQuoteAnnotation: (annotation: QuoteAnnotation) => void
  onToggleCollapsed: () => void
  onToggleRead: () => void
  onSkip: (agentId: AgentId) => void
  onRetry: () => void
  onDelete: () => void
}) {
  const agent = AGENTS[agentId]
  const attachments = answerAttachments(answer.html)
  const highlightSignature = JSON.stringify(highlightAnnotations)
  const seatDisplaySignature = JSON.stringify(seatDisplay)
  const html = useMemo(
    () => sanitizeAnswerHtml(answer.html, answer.text, highlightAnnotations, seatDisplay),
    // 选中文字只弹出工具条，不能重建回答 DOM，否则浏览器选区会被清空。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [answer.html, answer.text, highlightSignature, seatDisplaySignature],
  )
  const phase = answer.status === 'idle'
    ? 'connecting'
    : answer.status === 'running'
      ? answer.phase || (answer.text ? 'streaming' : 'thinking')
      : undefined
  const status = answer.status === 'done'
    ? '已完成'
    : answer.status === 'error'
      ? ''
      : phase === 'connecting'
        ? '连接中'
        : phase === 'streaming'
          ? '回答中'
          : '思考中'
  const waitingText = phase === 'connecting' ? '正在连接 AI 网页…' : phase === 'streaming' ? '正在接收回答…' : '正在思考，等待首个回答…'
  const [selection, setSelection] = useState<AnswerSelection | null>(null)
  const [annotationsExpanded, setAnnotationsExpanded] = useState(true)
  const contentRef = useRef<HTMLDivElement>(null)
  const selectionMouseDownRef = useRef(false)

  function closeSelection() {
    setSelection(null)
  }

  function toggleCollapsed() {
    onToggleCollapsed()
    if (!collapsed) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => document.getElementById(`${roundId}-${agentId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
      })
    }
  }

  useEffect(() => {
    if (!selection) return
    const close = () => closeSelection()
    window.addEventListener('scroll', close, true)
    return () => window.removeEventListener('scroll', close, true)
  }, [selection])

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
      left: Math.max(8, Math.min(window.innerWidth - 448, rect.left)),
      rects,
    })
  }, [])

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

  function choose(action: QuoteToolAction) {
    if (!selection) return
    onToolAction(action, selection)
    closeSelection()
    window.getSelection()?.removeAllRanges()
  }

  function locateSource(annotation: QuoteAnnotation) {
    const card = document.getElementById(`${roundId}-${agentId}`)
    const target = card?.querySelector<HTMLElement>(`[data-annotation-id="${annotation.id}"]`)
    if (!target) return
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    target.classList.add('source-located')
    window.setTimeout(() => target.classList.remove('source-located'), 1600)
  }

  return (
    <article className={`answer-card ${reading ? 'reading' : ''} ${collapsed ? 'collapsed' : ''} ${side ? `side-${side}` : ''}`} id={`${roundId}-${agentId}`} data-agent={agentId}>
      <header className="answer-header">
        <span className="answer-avatar"><img src={AGENT_ICONS[agentId]} alt="" /></span>
        <div><strong>{agent.model}</strong><span>{nickname || `席位 ${seatCode}`}{role ? ` · ${role}` : ''}{side ? ` · ${side === 'red' ? '红方' : '蓝方'}` : ''}</span></div>
        <span className="compact-seat-code">{nickname || seatCode}</span>
        {answer.status !== 'error' && <span className={`answer-status ${answer.status} ${phase || ''}`} aria-live="polite">
          {(answer.status === 'running' || answer.status === 'idle') && <LoaderCircle size={12} className="spin" />}{status}
        </span>}
        {answer.text && <button type="button" className="answer-collapse-button" aria-expanded={!collapsed} aria-label={collapsed ? `展开 ${agent.model} 回答` : `收起 ${agent.model} 回答`} title={collapsed ? '展开这份回答' : '收起为短预览'} onClick={toggleCollapsed}>{collapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}</button>}
        <button type="button" className="answer-read-button" aria-pressed={reading} aria-label={reading ? '退出整栏' : '整栏阅读'} title={reading ? '还原这张卡片' : `集中阅读 ${agent.model}`} onClick={onToggleRead}>{reading ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</button>
        <button type="button" className="answer-delete-button" aria-label={`删除 ${agent.model} 的这条记录`} title="删除这份席位记录" onClick={onDelete}><Trash2 size={13} /></button>
      </header>
      <div className="answer-card-body">
      {selection && <>
        <div className="selection-highlight-layer" aria-hidden="true">
          {selection.rects.map((rect, index) => <span className="selection-highlight" key={`${rect.top}-${rect.left}-${index}`} style={rect} />)}
        </div>
        <div className="selection-toolbar" role="toolbar" aria-label="选中文字操作" style={{ top: selection.top, left: selection.left }} onMouseDown={(event) => event.preventDefault()}>
          <button type="button" onClick={() => choose('quote')}><MessageSquareQuote size={14} />添加到对话框</button>
          <button type="button" className="agree" onClick={() => choose('agree')}><ThumbsUp size={14} />赞同</button>
          <button type="button" className="disagree" onClick={() => choose('disagree')}><ThumbsDown size={14} />反对</button>
          <button type="button" className="challenge" onClick={() => choose('challenge')}><CircleHelp size={14} />质疑</button>
          <button type="button" onClick={() => choose('note')}><NotebookPen size={14} />批注</button>
        </div>
      </>}
      {html ? <div
        className={`answer-content ${phase === 'streaming' ? 'streaming' : ''}`}
        ref={contentRef}
        onMouseDown={(event) => { selectionMouseDownRef.current = event.button === 0 }}
        onClick={(event) => {
          const annotationButton = (event.target as HTMLElement).closest<HTMLElement>('[data-annotation-edit]')
          if (annotationButton) {
            const annotation = highlightAnnotations.find((item) => item.id === annotationButton.dataset.annotationEdit)
            if (annotation) onEditAnnotation(annotation)
            return
          }
          const anchor = (event.target as HTMLElement).closest('a')
          if (!anchor) return
          event.preventDefault()
          if (anchor.href) window.open(anchor.href, '_blank', 'noopener,noreferrer')
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      /> : <div className={`answer-content ${phase === 'streaming' ? 'streaming' : ''}`} ref={contentRef}
        onMouseDown={(event) => { selectionMouseDownRef.current = event.button === 0 }}>
        {answer.text || (answer.status === 'running' || answer.status === 'idle'
          ? <span className={`answer-waiting ${phase || ''}`}><span className="answer-waiting-pulse" />{waitingText}</span>
          : '尚未收到回答')}
      </div>}
      {!!annotations.length && <section className={`answer-annotations ${annotationsExpanded ? '' : 'collapsed'}`} aria-label="我的引用批注">
        <button type="button" className="annotations-toggle" aria-label={annotationsExpanded ? '收起批注' : '展开批注'} aria-expanded={annotationsExpanded} onClick={() => setAnnotationsExpanded((current) => !current)}>
          {annotationsExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}<span>批注</span><small>{annotations.length} 条</small>
        </button>
        {annotationsExpanded && <div className="answer-annotation-list">
          {annotations.map((annotation) => <article className={`answer-annotation ${annotation.stance}`} id={annotation.id} key={annotation.id}>
            <header><span>I · {annotation.stance === 'quote' ? '批注' : QUOTE_STANCE_LABELS[annotation.stance]}</span><time>{new Date(annotation.updatedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</time></header>
            <div className="annotation-source"><span>原文</span><blockquote>{annotation.quote}</blockquote></div>
            {annotation.note && <div className="annotation-note"><span>批注</span><p>{annotation.note}</p></div>}
            <footer>
              <button type="button" onClick={() => locateSource(annotation)}><LocateFixed size={12} />原文出处</button>
              <button type="button" onClick={() => onQuoteAnnotation(annotation)}><MessageSquareQuote size={12} />加入对话框</button>
              <button type="button" onClick={() => onEditAnnotation(annotation)}><SquarePen size={12} />编辑</button>
              <button type="button" aria-label={`删除批注 ${annotation.quote.slice(0, 18)}`} onClick={() => onDeleteAnnotation(annotation)}><Trash2 size={12} />删除</button>
            </footer>
          </article>)}
        </div>}
      </section>}
      {!!attachments.length && <div className="answer-attachments" aria-label="回答附件">
        {attachments.map((attachment) => <button type="button" className="answer-attachment" key={attachment.id} aria-label={`在原网页打开附件 ${attachment.title}`} onClick={() => onOpen(agentId)}>
          <FileText size={18} />
          <span><strong>{attachment.title}</strong><small>{[attachment.format, attachment.meta].filter(Boolean).join(' · ') || '附件'}</small></span>
          <ExternalLink size={13} />
        </button>)}
      </div>}
      {answer.error && <div className="answer-error">
        <span>{answer.error}</span>
        {answer.status === 'error' && <button type="button" className="retry-agent-button" aria-label={`重试 ${agent.model}`} title={`只重新询问 ${agent.model}，不影响其他席位`} disabled={retryDisabled} onClick={onRetry}><RotateCcw size={14} />重试</button>}
      </div>}
      <footer className="answer-actions">
        <button type="button" onClick={() => onOpen(agentId)}><ExternalLink size={14} />原网页</button>
        {answer.text && <button type="button" onClick={() => onCopy(answer.text)}><Copy size={14} />复制</button>}
        {(answer.status === 'running' || answer.status === 'idle') && <button type="button" className="skip-agent-button" onClick={() => onSkip(agentId)}><Square size={13} />移出本轮</button>}
        {collapsed && <button type="button" className="answer-expand-preview" onClick={toggleCollapsed}><span>展开阅读全文</span><ChevronDown size={14} /></button>}
      </footer>
      </div>
    </article>
  )
}

export default function App() {
  const [projects, setProjects] = useState<Project[]>([])
  const [activeProjectId, setActiveProjectId] = useState('')
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({})
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [newTopicOpen, setNewTopicOpen] = useState(false)
  const [topicTitle, setTopicTitle] = useState('')
  const [topicProjectId, setTopicProjectId] = useState('')
  const [topicProjectName, setTopicProjectName] = useState('')
  const [topicTemplateId, setTopicTemplateId] = useState(DEFAULT_PROJECT_TEMPLATE_ID)
  const [customTemplates, setCustomTemplates] = useState<ProjectTemplate[]>([])
  const [templateManagerOpen, setTemplateManagerOpen] = useState(false)
  const [actionMenu, setActionMenu] = useState<{ kind: 'project' | 'topic'; id: string } | null>(null)
  const [renameTarget, setRenameTarget] = useState<{ kind: 'project' | 'topic'; id: string; name: string } | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [topics, setTopics] = useState<Topic[]>([])
  const [activeTopicId, setActiveTopicId] = useState('')
  const [prompt, setPrompt] = useState('')
  const [composerQuotes, setComposerQuotes] = useState<QuoteAnnotation[]>([])
  const [annotationDraft, setAnnotationDraft] = useState<{ roundId: string; annotation: QuoteAnnotation } | null>(null)
  const [mentionQuery, setMentionQuery] = useState<string | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [files, setFiles] = useState<File[]>([])
  const [notice, setNotice] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [minutesOpen, setMinutesOpen] = useState(false)
  const [voteIssuePickerOpen, setVoteIssuePickerOpen] = useState(false)
  const [seatConfigOpen, setSeatConfigOpen] = useState(false)
  const [seatRoleDrafts, setSeatRoleDrafts] = useState<Record<string, string>>({})
  const [seatNicknameDrafts, setSeatNicknameDrafts] = useState<Record<string, string>>({})
  const [seatSideDrafts, setSeatSideDrafts] = useState<Record<string, DebateSide>>({})
  const [seatAgentDrafts, setSeatAgentDrafts] = useState<Record<string, AgentId>>({})
  const [recorderDraft, setRecorderDraft] = useState('A')
  const [sendShortcut, setSendShortcut] = useState<'enter' | 'ctrl-enter'>(() => localStorage.getItem('aibs-send-shortcut') === 'ctrl-enter' ? 'ctrl-enter' : 'enter')
  const [diagnosing, setDiagnosing] = useState(false)
  const [sending, setSending] = useState(false)
  const [retryingKey, setRetryingKey] = useState('')
  const [moderatingRoundIds, setModeratingRoundIds] = useState<string[]>([])
  const [listening, setListening] = useState(false)
  const [activeNav, setActiveNav] = useState('all-discussion')
  const [topicsCollapsed, setTopicsCollapsed] = useState(() => localStorage.getItem('aibs-topics-collapsed') === 'true')
  const [expandedRounds, setExpandedRounds] = useState<Record<string, boolean>>({})
  const [collapsedCards, setCollapsedCards] = useState<Record<string, boolean>>({})
  const [readingCards, setReadingCards] = useState<Record<string, boolean>>({})
  const [answerOnlyRounds, setAnswerOnlyRounds] = useState<Record<string, boolean>>({})
  const [summaryDrafts, setSummaryDrafts] = useState<Record<string, string>>({})
  const [discussionEvents, setDiscussionEvents] = useState<DiscussionEvent[]>([])
  const { resolvedTheme, setTheme } = useTheme()
  const brandLogo = resolvedTheme === 'dark' ? './aibs-logo-dark.svg' : './aibs-logo-light.svg'
  const topicsRef = useRef<Topic[]>([])
  const moderationQueuesRef = useRef(new Map<string, Promise<void>>())
  const moderationPendingJobsRef = useRef(new Set<string>())
  const composerInputRef = useRef<HTMLTextAreaElement>(null)
  const conversationAreaRef = useRef<HTMLElement>(null)
  const composerZoneRef = useRef<HTMLDivElement>(null)
  const mentionStartRef = useRef(0)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const projectTemplates = useMemo(() => [...PRESET_PROJECT_TEMPLATES, ...customTemplates], [customTemplates])
  const activeTopic = topics.find((topic) => topic.id === activeTopicId) || topics.find((topic) => topic.projectId === activeProjectId) || topics[0]
  const activeProject = projects.find((project) => project.id === activeTopic?.projectId)
  const selectedTopicTemplate = projectTemplateById(projectTemplates, topicTemplateId)
  const discussionRounds = activeTopic?.rounds || []
  const latestWorkMode = [...discussionRounds].reverse().find((round) => normalizeDiscussionStage(round.stage) !== 'vote')
  const currentStage: WorkMode = activeTopic?.activeStage === 'think' || activeTopic?.activeStage === 'debate'
    ? activeTopic.activeStage
    : latestWorkMode ? normalizeDiscussionStage(latestWorkMode.stage) as WorkMode : 'debate'
  const agentSeatCode = (agentId: AgentId, round?: Round) => activeTopic ? seatCodeForAgent(activeTopic, agentId, round) : '?'
  const working = sending || !!retryingKey
  const mentionOptions: Array<{ id: AgentId; token: string; label: string; description: string }> = mentionQuery === null ? [] : [
    ...(activeTopic?.selectedAgentIds || DEFAULT_AGENTS).map((id) => {
      const code = activeTopic ? seatCodeForAgent(activeTopic, id) : seatCodeAt(DEFAULT_AGENTS.indexOf(id))
      const nickname = activeTopic ? seatNickname(activeTopic, code) : ''
      const role = activeTopic ? seatRole(activeTopic, code) : ''
      return { id, token: `@${code}`, label: `${code}·${nickname || code}${role ? ` · ${role}` : ''}`, description: `${AGENTS[id].model} · ${role || '未限定角色'}` }
    }),
  ].filter((option) => {
    const query = mentionQuery.toLowerCase()
    return !query || option.label.toLowerCase().includes(query) || option.token.toLowerCase().includes(query) || option.description.toLowerCase().includes(query)
  })

  const contextPreview = useMemo(() => {
    if (!activeTopic) return ''
    const responders = resolveMentionedAgents(prompt, activeTopic.selectedAgentIds, activeTopic) || activeTopic.selectedAgentIds
    const seq = discussionEvents.reduce((max, event) => Math.max(max, event.seq), 0) + 1
    const previewEvent: DiscussionEvent = {
      id: 'preview:user', topicId: activeTopic.id, seq, createdAt: new Date().toISOString(),
      actorType: 'user', actorId: 'user', seatCode: 'I', stage: currentStage, kind: 'message',
      text: prompt, roundId: 'preview', references: [], contextVersion: activeTopic.contextBrief?.version || 1, status: 'done',
    }
    const packets = buildContextPackets(activeTopic, formatQuotedQuestion(prompt || '本轮问题', composerQuotes, activeTopic), responders, [...discussionEvents, previewEvent], previewEvent, activeProject?.template)
    return responders.map((id) => packets[id]?.preview).filter(Boolean).join('；')
  }, [activeTopic, activeProject?.template, discussionEvents, prompt, composerQuotes, currentStage])

  useEffect(() => { topicsRef.current = topics }, [topics])

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.key.toLowerCase() !== 'k') return
      event.preventDefault()
      if (working || settingsOpen || renameTarget) return
      openNewTopicDialog()
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [working, activeProjectId, projects, settingsOpen, renameTarget])

  useEffect(() => {
    if (!actionMenu) return
    const closeOnOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('.row-actions')) setActionMenu(null)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActionMenu(null)
    }
    document.addEventListener('pointerdown', closeOnOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [actionMenu])

  const commitTopic = useCallback((nextTopic: Topic) => {
    const collectedMinutes = collectTopicMinutes(nextTopic)
    const updated: Topic = { ...nextTopic, minutes: collectedMinutes, updatedAt: new Date().toISOString() }
    topicsRef.current = topicsRef.current.map((topic) => topic.id === updated.id ? updated : topic)
    setTopics((current) => current.map((topic) => topic.id === updated.id ? updated : topic))
    void putTopic(updated)
  }, [])

  function openTopicMinutes() {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!source) return
    commitTopic(source)
    setMinutesOpen(true)
  }

  async function saveTopicMinutes(minutes: TopicMinutes) {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!source) throw new Error('当前议题不存在，无法保存会议纪要。')
    const collectedMinutes = collectTopicMinutes({ ...source, minutes })
    const updated: Topic = { ...source, minutes: collectedMinutes, updatedAt: new Date().toISOString() }
    await putTopic(updated)
    topicsRef.current = topicsRef.current.map((topic) => topic.id === updated.id ? updated : topic)
    setTopics((current) => current.map((topic) => topic.id === updated.id ? updated : topic))
    setNotice('会议纪要已保存到当前议题的本地记录。')
  }

  useEffect(() => {
    const area = conversationAreaRef.current
    const zone = composerZoneRef.current
    if (!area || !zone) return
    const updateClearance = () => {
      const height = Math.ceil(zone.getBoundingClientRect().height)
      area.style.setProperty('--composer-clearance', `${height + 40}px`)
    }
    const observer = new ResizeObserver(updateClearance)
    observer.observe(zone)
    updateClearance()
    return () => {
      observer.disconnect()
      area.style.removeProperty('--composer-clearance')
    }
  }, [activeTopic?.id])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [storedTemplates, initialProjects] = await Promise.all([listCustomTemplates(), listProjects()])
        let storedProjects = initialProjects
        if (!storedProjects.length) {
          const project = { ...createProject('我的项目'), id: 'project-default' }
          await putProject(project)
          storedProjects = [project]
        }
        const fallbackProjectId = storedProjects[0].id
        let stored = (await listTopics()).map((topic) => normalizeTopic(topic, fallbackProjectId))
        if (!stored.length) {
          let topic = createTopic(fallbackProjectId, 'default', '新话题', storedProjects[0].template)
          if (isExtension) {
            const result = await sendExtensionMessage('AIBS_GET_STATE', { topicId: 'default' })
            if (result.session?.rounds.length) {
              topic.rounds = result.session.rounds
              topic.title = result.session.rounds[0]?.prompt.slice(0, 36) || topic.title
              topic = normalizeTopic(topic, fallbackProjectId)
            }
          }
          await putTopic(topic)
          stored = [topic]
        }
        stored = await Promise.all(stored.map(async (topic) => {
          let recoveredTopic = topic
          if (isExtension) {
            try {
              const state = await sendExtensionMessage('AIBS_GET_STATE', { topicId: topic.id })
              recoveredTopic = mergeRecoveredRounds(topic, state.session)
            } catch {
              // Local history remains readable even when the background worker is unavailable.
            }
          }
          const contextBrief = recoveredTopic.contextBrief
          const migrated = { ...recoveredTopic, contextBrief }
          await syncRoundEvents(migrated, contextBrief?.version || 0)
          await putTopic(migrated)
          return migrated
        }))
        if (cancelled) return
        setProjects(storedProjects)
        setCustomTemplates(storedTemplates)
        setTopics(stored)
        topicsRef.current = stored
        const preferred = localStorage.getItem('aibs-active-topic')
        const selectedTopic = stored.find((topic) => topic.id === preferred) || stored[0]
        const preferredProject = localStorage.getItem('aibs-active-project')
        const projectId = storedProjects.some((project) => project.id === preferredProject) ? preferredProject! : selectedTopic.projectId
        setActiveProjectId(projectId)
        const projectTopic = stored.find((topic) => topic.projectId === projectId && topic.id === selectedTopic.id) || stored.find((topic) => topic.projectId === projectId) || selectedTopic
        setActiveTopicId(projectTopic.id)
      } catch (error) {
        if (!cancelled) setNotice(error instanceof Error ? error.message : '本地话题加载失败。')
      }
    })()
    return () => { cancelled = true }
  }, [])

  useEffect(() => () => recognitionRef.current?.stop(), [])

  useEffect(() => {
    let cancelled = false
    if (!activeTopic?.id) {
      setDiscussionEvents([])
      return
    }
    void listDiscussionEvents(activeTopic.id).then((events) => {
      if (!cancelled) setDiscussionEvents(normalizeDiscussionEvents(activeTopic, events))
    }).catch(() => {
      if (!cancelled) setNotice('本地讨论事件读取失败。')
    })
    return () => { cancelled = true }
  }, [activeTopic?.id])

  useEffect(() => {
    const root = document.querySelector('.conversation-scroll')
    const sections = document.querySelectorAll('.discussion-round')
    if (!root || !sections.length) return
    const observer = new IntersectionObserver((entries) => {
      const current = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
      if (current) setActiveNav(current.target.id)
    }, { root, rootMargin: '-4% 0px -72% 0px', threshold: 0 })
    sections.forEach((section) => observer.observe(section))
    return () => observer.disconnect()
  }, [activeTopic?.id, activeTopic?.activeStage, activeTopic?.rounds.length])

  function toggleTopicsSidebar() {
    setTopicsCollapsed((current) => {
      localStorage.setItem('aibs-topics-collapsed', String(!current))
      return !current
    })
  }

  function toggleRound(roundId: string) {
    setExpandedRounds((current) => ({ ...current, [roundId]: !current[roundId] }))
  }

  function toggleRoundContent(roundId: string, agentIds: AgentId[]) {
    setCollapsedCards((current) => {
      const collapsed = !agentIds.every((id) => current[`${roundId}-${id}`])
      const next = { ...current }
      agentIds.forEach((id) => { next[`${roundId}-${id}`] = collapsed })
      return next
    })
  }

  function toggleReadingCard(roundId: string, agentId: AgentId) {
    const key = `${roundId}-${agentId}`
    setReadingCards((current) => ({ ...current, [key]: !current[key] }))
  }

  function updateMention(value: string, caret: number) {
    const match = value.slice(0, caret).match(/@([^\s@]*)$/)
    if (!match || match.index === undefined) {
      setMentionQuery(null)
      return
    }
    mentionStartRef.current = match.index
    setMentionQuery(match[1])
    setMentionIndex(0)
  }

  function selectMention(token: string) {
    const caret = composerInputRef.current?.selectionStart ?? prompt.length
    const start = mentionStartRef.current
    const nextPrompt = `${prompt.slice(0, start)}${token} ${prompt.slice(caret)}`
    const nextCaret = start + token.length + 1
    setPrompt(nextPrompt)
    setMentionQuery(null)
    requestAnimationFrame(() => {
      composerInputRef.current?.focus()
      composerInputRef.current?.setSelectionRange(nextCaret, nextCaret)
    })
  }

  function addQuoteToComposer(annotation: QuoteAnnotation, suggestedPrompt = '') {
    setComposerQuotes((current) => {
      const index = current.findIndex((item) => item.id === annotation.id || (item.agentId === annotation.agentId && item.quote === annotation.quote && item.stance === annotation.stance))
      if (index < 0) return [...current, annotation]
      return current.map((item, itemIndex) => itemIndex === index ? annotation : item)
    })
    if (suggestedPrompt) setPrompt((current) => current.trim() ? current : suggestedPrompt)
    setAnnotationDraft(null)
    requestAnimationFrame(() => composerInputRef.current?.focus())
  }

  function annotationPrompt(annotation: QuoteAnnotation) {
    const mention = activeTopic ? `@${seatCodeForAgent(activeTopic, annotation.agentId)} ` : ''
    if (annotation.stance === 'agree') return `${mention}我对上述观点表示赞同。`
    if (annotation.stance === 'disagree') return `${mention}我对上述观点表示反对。`
    if (annotation.stance === 'challenge') return `${mention}我对上述观点有疑问，请给出依据并回应我的质疑。`
    if (annotation.stance === 'note') return `${mention}${annotation.note.trim() || '请回应我的批注。'}`
    return ''
  }

  function handleQuoteToolAction(roundId: string, agentId: AgentId, action: QuoteToolAction, selection: AnswerSelection) {
    const now = new Date().toISOString()
    const sourceRound = activeTopic?.rounds.find((round) => round.id === roundId)
    const existing = (sourceRound?.annotations || []).find((item) =>
      item.agentId === agentId
      && item.quote === selection.quote
      && (item.prefix || '') === selection.prefix
      && (item.suffix || '') === selection.suffix
    )
    const annotation: QuoteAnnotation = {
      id: existing?.id || `annotation-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      roundId,
      agentId,
      quote: selection.quote,
      prefix: selection.prefix,
      suffix: selection.suffix,
      stance: action === 'quote' && existing ? existing.stance : action,
      note: existing?.note || '',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    }
    if (action === 'quote') {
      void persistAnnotation(annotation).then((saved) => {
        if (!saved) return
        addQuoteToComposer(saved)
        setNotice('引用已自动保存并加入对话框，未发送给 AI。')
      })
      return
    }
    if (action === 'agree' || action === 'disagree' || action === 'challenge') {
      void persistAnnotation(annotation).then((saved) => {
        if (saved) setNotice(`已记录【I】的${QUOTE_STANCE_LABELS[action]}，仅保存在本地，未发送给 AI。`)
      })
      return
    }
    setAnnotationDraft({ roundId, annotation })
  }

  async function persistAnnotation(annotation: QuoteAnnotation) {
    if (!activeTopic) return null
    const source = topicsRef.current.find((topic) => topic.id === activeTopic.id)
    const round = source?.rounds.find((item) => item.id === annotation.roundId)
    if (!source || !round) return null
    const savedAnnotation = { ...annotation, note: annotation.note.trim(), updatedAt: new Date().toISOString() }
    const annotations = [...(round.annotations || []).filter((item) => item.id !== savedAnnotation.id), savedAnnotation]
    const updatedRound = { ...round, annotations }
    const updatedTopic = { ...source, rounds: source.rounds.map((item) => item.id === round.id ? updatedRound : item) }
    commitTopic(updatedTopic)
    const events = await appendDiscussionEvents(source.id, createRoundEventDrafts(source, updatedRound, source.contextBrief?.version || 0).filter((event) => event.id === `${round.id}:annotation:${savedAnnotation.id}`))
    setDiscussionEvents(events)
    return savedAnnotation
  }

  async function saveAnnotationDraft(joinToConversation: boolean) {
    if (!annotationDraft) return
    const annotation = await persistAnnotation(annotationDraft.annotation)
    if (!annotation) return
    setNotice(joinToConversation ? '批注已保存并加入输入框，发送前仍可修改。' : '批注已保存到本地会议记录，未调用 AI。')
    if (joinToConversation) addQuoteToComposer(annotation, annotationPrompt(annotation))
    else {
      setComposerQuotes((current) => current.filter((item) => item.id !== annotation.id))
      setAnnotationDraft(null)
    }
  }

  async function deleteAnnotation(round: Round, annotation: QuoteAnnotation) {
    if (!activeTopic) return
    const source = topicsRef.current.find((topic) => topic.id === activeTopic.id)
    if (!source) return
    const updatedRound = { ...round, annotations: (round.annotations || []).filter((item) => item.id !== annotation.id) }
    commitTopic({ ...source, rounds: source.rounds.map((item) => item.id === round.id ? updatedRound : item) })
    await removeDiscussionEvent(`${round.id}:annotation:${annotation.id}`)
    setDiscussionEvents((current) => current.filter((event) => event.id !== `${round.id}:annotation:${annotation.id}`))
    setComposerQuotes((current) => current.filter((item) => item.id !== annotation.id))
    setNotice('批注已删除，原始回答保持不变。')
  }

  async function deleteCurrentAnnotationDraft() {
    if (!annotationDraft) return
    const draft = annotationDraft
    setAnnotationDraft(null)
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    const round = source?.rounds.find((item) => item.id === draft.roundId)
    if (round && (round.annotations || []).some((item) => item.id === draft.annotation.id)) {
      await deleteAnnotation(round, draft.annotation)
      return
    }
    setComposerQuotes((current) => current.filter((item) => item.id !== draft.annotation.id))
    setNotice('未保存的批注已删除，原始回答保持不变。')
  }

  function selectTopic(id: string) {
    const topic = topicsRef.current.find((item) => item.id === id)
    setActiveTopicId(id)
    localStorage.setItem('aibs-active-topic', id)
    if (topic) {
      setActiveProjectId(topic.projectId)
      localStorage.setItem('aibs-active-project', topic.projectId)
      setExpandedProjects((current) => ({ ...current, [topic.projectId]: true }))
    }
    setPrompt('')
    setComposerQuotes([])
    setAnnotationDraft(null)
    setMentionQuery(null)
    setFiles([])
    setNotice('')
    setActiveNav('all-discussion')
    setExpandedRounds({})
    setCollapsedCards({})
    setReadingCards({})
  }

  function changeStage(stage: WorkMode) {
    if (!activeTopic || working || stage === currentStage) return
    commitTopic({ ...activeTopic, activeStage: stage })
    setNotice('')
    setMentionQuery(null)
  }

  function returnToDiscussion(round: Round) {
    const target = round.returnStage || 'debate'
    changeStage(target)
    setNotice(`已返回${target === 'think' ? '各抒己见（独立上下文）' : '自由辩论（共享上下文）'}。`)
    composerInputRef.current?.focus()
  }

  async function newTopic(projectId = activeProjectId || projects[0]?.id, title = '新话题', projectTemplate?: ProjectTemplate) {
    if (working || !projectId) return
    const template = projectTemplate || projects.find((project) => project.id === projectId)?.template
    const topic = createTopic(projectId, undefined, title, template)
    await putTopic(topic)
    topicsRef.current = [topic, ...topicsRef.current]
    setTopics((current) => [topic, ...current])
    selectTopic(topic.id)
    if (isExtension) void sendExtensionMessage('AIBS_NEW', { topicId: topic.id })
  }

  async function saveCustomProjectTemplate(template: ProjectTemplate) {
    await putCustomTemplate(template)
    setCustomTemplates((current) => {
      const exists = current.some((item) => item.id === template.id)
      return exists ? current.map((item) => item.id === template.id ? template : item) : [...current, template]
    })
    setNotice(`项目模板“${template.name}”已保存。`)
  }

  async function deleteCustomProjectTemplate(id: string) {
    await removeCustomTemplate(id)
    setCustomTemplates((current) => current.filter((template) => template.id !== id))
    if (topicTemplateId === id) setTopicTemplateId(DEFAULT_PROJECT_TEMPLATE_ID)
    setNotice('自定义模板已删除；已有项目仍保留原模板快照。')
  }

  function openNewTopicDialog(projectId?: string) {
    setTopicTitle('')
    setTopicProjectId(projectId || activeProjectId || projects[0]?.id || '__new__')
    setTopicProjectName('')
    setTopicTemplateId(DEFAULT_PROJECT_TEMPLATE_ID)
    setNewTopicOpen(true)
  }

  async function createTopicFromDialog() {
    const title = topicTitle.trim()
    if (working || !topicProjectId) return
    let projectId = topicProjectId
    let createdProjectName = ''
    if (topicProjectId === '__new__') {
      const name = topicProjectName.trim()
      if (!name) return
      const project = createProject(name, selectedTopicTemplate)
      await putProject(project)
      setProjects((current) => sortProjects([...current, project]))
      projectId = project.id
      createdProjectName = name
    }
    setNewTopicOpen(false)
    setTopicTitle('')
    setTopicProjectName('')
    await newTopic(projectId, title || '新话题', createdProjectName ? selectedTopicTemplate : undefined)
    if (createdProjectName) setNotice(`已创建项目“${createdProjectName}”和新话题。`)
  }

  function openRename(kind: 'project' | 'topic', id: string, name: string) {
    setActionMenu(null)
    setRenameTarget({ kind, id, name })
    setRenameValue(name)
  }

  async function saveRename() {
    const name = renameValue.trim()
    if (!renameTarget || !name || working) return
    if (renameTarget.kind === 'project') {
      const source = projects.find((project) => project.id === renameTarget.id)
      if (!source) return
      const updated = { ...source, name, updatedAt: new Date().toISOString() }
      await putProject(updated)
      setProjects((current) => sortProjects(current.map((project) => project.id === updated.id ? updated : project)))
      setNotice(`项目已重命名为“${name}”。`)
    } else {
      const source = topicsRef.current.find((topic) => topic.id === renameTarget.id)
      if (!source) return
      commitTopic({ ...source, title: name })
      setNotice(`话题已重命名为“${name}”。`)
    }
    setRenameTarget(null)
    setRenameValue('')
  }

  async function toggleProjectPin(projectId: string) {
    const source = projects.find((project) => project.id === projectId)
    if (!source) return
    const now = new Date().toISOString()
    const updated = { ...source, pinnedAt: source.pinnedAt ? undefined : now, updatedAt: now }
    await putProject(updated)
    setProjects((current) => sortProjects(current.map((project) => project.id === updated.id ? updated : project)))
    setActionMenu(null)
    setNotice(updated.pinnedAt ? `已置顶项目“${source.name}”。` : `已取消置顶项目“${source.name}”。`)
  }

  async function toggleProjectArchive(projectId: string) {
    const source = projects.find((project) => project.id === projectId)
    if (!source) return
    const now = new Date().toISOString()
    const archiving = !source.archivedAt
    const updated = { ...source, archivedAt: archiving ? now : undefined, pinnedAt: archiving ? undefined : source.pinnedAt, updatedAt: now }
    await putProject(updated)
    setProjects((current) => sortProjects(current.map((project) => project.id === updated.id ? updated : project)))
    setActionMenu(null)
    if (!archiving) setArchiveOpen(false)
    setNotice(archiving ? `已归档项目“${source.name}”，可随时恢复。` : `已恢复项目“${source.name}”。`)
  }

  async function selectProject(projectId: string) {
    if (working) return
    setActiveProjectId(projectId)
    localStorage.setItem('aibs-active-project', projectId)
    setExpandedProjects((current) => ({ ...current, [projectId]: true }))
    const topic = topicsRef.current.find((item) => item.projectId === projectId)
    if (topic) selectTopic(topic.id)
    else await newTopic(projectId)
  }

  async function deleteProject(projectId: string) {
    const source = projects.find((project) => project.id === projectId)
    if (!source || (working && projectId === activeProjectId)) return
    const topicCount = topicsRef.current.filter((topic) => topic.projectId === projectId).length
    if (!window.confirm(`删除项目“${source.name}”及其中的 ${topicCount} 个话题？本地讨论记录将无法恢复。`)) return
    await removeProjectRecord(projectId)
    const remainingProjects = projects.filter((project) => project.id !== projectId)
    const remainingTopics = topicsRef.current.filter((topic) => topic.projectId !== projectId)
    topicsRef.current = remainingTopics
    setTopics(remainingTopics)
    setProjects(remainingProjects)
    if (projectId === activeProjectId) {
      const nextProject = remainingProjects.find((project) => !project.archivedAt) || remainingProjects[0]
      if (nextProject) {
        if (nextProject.archivedAt) setArchiveOpen(true)
        await selectProject(nextProject.id)
      } else {
        const project = createProject('我的项目')
        await putProject(project)
        setProjects([project])
        setActiveProjectId(project.id)
        localStorage.setItem('aibs-active-project', project.id)
        await newTopic(project.id)
      }
    }
    setNotice(`已删除项目“${source.name}”及其 ${topicCount} 个话题。`)
  }

  async function deleteTopic(id: string) {
    const topic = topicsRef.current.find((item) => item.id === id)
    if (!topic || (working && id === activeTopicId)) return
    if (!window.confirm(`删除话题“${topic.title}”？本地记录将无法恢复。`)) return
    await removeTopic(id)
    const remaining = topicsRef.current.filter((item) => item.id !== id)
    topicsRef.current = remaining
    setTopics(remaining)
    if (id === activeTopicId) {
      const nextInProject = remaining.find((item) => item.projectId === activeProjectId)
      if (nextInProject) selectTopic(nextInProject.id)
      else await newTopic(activeProjectId)
    }
  }

  async function deleteRound(round: Round) {
    const latest = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!latest || !window.confirm('删除这一轮记录？此操作无法恢复。')) return
    const nextTopic = { ...latest, rounds: latest.rounds.filter((item) => item.id !== round.id) }
    commitTopic(nextTopic)
    await removeRoundEvents(round.id)
    setDiscussionEvents((current) => current.filter((event) => event.roundId !== round.id))
    if (isExtension) {
      const result = await sendExtensionMessage('AIBS_DELETE_ROUND', {
        topicId: latest.id,
        roundId: round.id,
        prompt: round.prompt,
        createdAt: round.createdAt,
      })
      if (!result.ok) setNotice(`本轮已从工作台删除；扩展记录清理失败：${result.error || '请稍后重试。'}`)
      else setNotice('本轮记录已删除。')
    } else {
      setNotice('本轮记录已删除。')
    }
  }

  async function deleteAnswer(round: Round, agentId: AgentId) {
    const latest = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!latest || !window.confirm(`删除 ${AGENTS[agentId].model} 在这轮的记录？`)) return
    const nextTopic = {
      ...latest,
      rounds: latest.rounds.map((item) => {
        if (item.id !== round.id) return item
        const answers = { ...item.answers }
        delete answers[agentId]
        return { ...item, answers, deletedAgentIds: [...new Set([...(item.deletedAgentIds || []), agentId])] }
      }),
    }
    commitTopic(nextTopic)
    await removeDiscussionEvent(`${round.id}:${agentId}`)
    setDiscussionEvents((current) => current.filter((event) => event.id !== `${round.id}:${agentId}`))
    setNotice(`${AGENTS[agentId].model} 的这条记录已删除，其他席位不受影响。`)
  }

  function toggleAgent(agentId: AgentId) {
    if (!activeTopic || working) return
    const current = activeTopic.selectedAgentIds
    const selected = current.includes(agentId) ? current.filter((id) => id !== agentId) : [...current, agentId]
    if (!selected.length) {
      setNotice('至少保留一个参与回答的席位。')
      return
    }
    setNotice('')
    const seatOrder = activeTopic.seatOrder?.length ? activeTopic.seatOrder : [...current]
    const nextSeatOrder = seatOrder.includes(agentId) ? seatOrder : [...seatOrder, agentId]
    const recorderStillPresent = selected.some((id) => seatCodeAt(nextSeatOrder.indexOf(id)) === activeTopic.recorderSeat)
    const recorderSeat = recorderStillPresent ? activeTopic.recorderSeat : seatCodeAt(nextSeatOrder.indexOf(selected[0]))
    const seatNicknames = { ...(activeTopic.seatNicknames || {}) }
    const seatSides = { ...(activeTopic.seatSides || {}) }
    if (!current.includes(agentId)) {
      const code = seatCodeAt(nextSeatOrder.indexOf(agentId))
      seatNicknames[code] ||= DEFAULT_AGENT_NICKNAMES[agentId] || AGENTS[agentId].model
      const occupiedSides = nextSeatOrder.flatMap((id) => {
        if (id === agentId) return []
        const side = seatSides[seatCodeAt(nextSeatOrder.indexOf(id))]
        return side ? [side] : []
      })
      seatSides[code] = occupiedSides.at(-1) === 'red' ? 'blue' : 'red'
    }
    commitTopic({ ...activeTopic, selectedAgentIds: selected, seatOrder: nextSeatOrder, recorderSeat, seatNicknames, seatSides })
  }

  function openSeatConfig() {
    const latest = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!latest || working) return
    setSeatRoleDrafts({ ...(latest.seatRoles || {}) })
    setSeatNicknameDrafts(Object.fromEntries(latest.selectedAgentIds.map((id) => {
      const code = seatCodeForAgent(latest, id)
      return [code, seatNickname(latest, code) || DEFAULT_AGENT_NICKNAMES[id] || AGENTS[id].model]
    })))
    setSeatSideDrafts(Object.fromEntries(latest.selectedAgentIds.map((id) => {
      const code = seatCodeForAgent(latest, id)
      return [code, seatSide(latest, code) || 'red']
    })))
    setSeatAgentDrafts(Object.fromEntries(latest.selectedAgentIds.map((id) => [seatCodeForAgent(latest, id), id])))
    setRecorderDraft(latest.recorderSeat || seatCodeForAgent(latest, recorderAgentId(latest)))
    setSeatConfigOpen(true)
  }

  function saveSeatConfig() {
    const latest = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!latest) return
    const codes = Object.keys(seatAgentDrafts).sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0))
    const selectedAgentIds = codes.map((code) => seatAgentDrafts[code])
    if (!selectedAgentIds.length || new Set(selectedAgentIds).size !== selectedAgentIds.length) {
      setNotice('每个席位必须选择不同的 AI。')
      return
    }
    const seatOrder = [...(latest.seatOrder || latest.selectedAgentIds)]
    const deliveries = { ...(latest.deliveries || {}) }
    for (const code of codes) {
      const index = seatOrder.findIndex((_, seatIndex) => seatCodeAt(seatIndex) === code)
      const oldId = seatOrder[index]
      const newId = seatAgentDrafts[code]
      if (!oldId || oldId === newId) continue
      const existingIndex = seatOrder.indexOf(newId)
      if (existingIndex >= 0 && existingIndex !== index) seatOrder[existingIndex] = oldId
      seatOrder[index] = newId
      delete deliveries[oldId]
      delete deliveries[newId]
    }
    const currentSeatCodes = snapshotSeatCodes(latest)
    const currentSeatSides = snapshotSeatSides(latest)
    const rounds = latest.rounds.map((round) => ({
      ...round,
      seatCodes: { ...currentSeatCodes, ...round.seatCodes },
      seatSides: { ...currentSeatSides, ...round.seatSides },
    }))
    const seatRoles = Object.fromEntries(Object.entries(seatRoleDrafts).map(([code, role]) => [code, role.replace(/\s+/g, ' ').trim().slice(0, 20)]).filter(([, role]) => role))
    const seatNicknames = { ...(latest.seatNicknames || {}) }
    const seatSides = { ...(latest.seatSides || {}) }
    codes.forEach((code, index) => {
      const agentId = seatAgentDrafts[code]
      seatNicknames[code] = (seatNicknameDrafts[code] || '').replace(/[`\r\n]/g, '').trim().slice(0, 12) || DEFAULT_AGENT_NICKNAMES[agentId] || AGENTS[agentId].model
      seatSides[code] = seatSideDrafts[code] || (index % 2 === 0 ? 'red' : 'blue')
    })
    commitTopic({
      ...latest,
      selectedAgentIds,
      seatOrder,
      seatRoles,
      seatNicknames,
      seatSides,
      recorderSeat: codes.includes(recorderDraft) ? recorderDraft : codes[0],
      rounds,
      deliveries,
      chairmanId: undefined,
    })
    setSeatConfigOpen(false)
    setNotice('席位昵称、角色、阵营和记录人已保存；换入的 AI 将接手对应席位职责与相关上下文。')
  }

  async function diagnose() {
    if (!activeTopic || diagnosing || working) return
    setDiagnosing(true)
    setNotice('正在检测所选席位的网页…')
    let timeoutId = 0
    try {
      const timeout = new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(() => reject(new Error('网页检测超时，已结束等待。请检查对应网页或暂时停用该席位。')), 15000)
      })
      const result = await Promise.race([
        sendExtensionMessage('AIBS_DIAGNOSE', {
          topicId: activeTopic.id,
          agentIds: activeTopic.selectedAgentIds,
        }),
        timeout,
      ])
      if (result.results) {
        setNotice(result.results.map((item) => `席位 ${agentSeatCode(item.agentId)}：${item.ok ? '网页就绪' : item.error || '请检查登录状态'}`).join('\n'))
      } else {
        setNotice(result.error || '预览模式不连接真实网页。')
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '网页检测失败，已结束等待。')
    } finally {
      if (timeoutId) window.clearTimeout(timeoutId)
      setDiagnosing(false)
    }
  }

  function formatRoundAnswers(round: Round) {
    if (!activeTopic) return ''
    const answers = Object.entries(round.answers)
      .filter(([, answer]) => answer?.status === 'done')
      .map(([id, answer]) => `#### 席位 ${seatCodeForAgent(activeTopic, id as AgentId, round)} · ${AGENTS[id as AgentId].model}\n${answer?.text || '无回答'}`)
      .join('\n\n')
    const quotes = (round.quotes || []).map((item) => `#### I · ${QUOTE_STANCE_LABELS[item.stance]}【${seatCodeForAgent(activeTopic, item.agentId, round)}】\n> ${item.quote}${item.note ? `\n\n批注：${item.note}` : ''}`).join('\n\n')
    const annotations = (round.annotations || []).map((item) => `#### I · ${QUOTE_STANCE_LABELS[item.stance]}【${seatCodeForAgent(activeTopic, item.agentId, round)}】的批注\n> ${item.quote}${item.note ? `\n\n${item.note}` : ''}`).join('\n\n')
    return [quotes, annotations, answers, round.moderation ? `#### 记录人【${round.moderation.seatCode || seatCodeForAgent(activeTopic, round.moderation.chairmanId, round)}】纪要\n${round.moderation.text}` : ''].filter(Boolean).join('\n\n')
  }

  async function waitForExtensionRound(topicId: string, requestId: string, onActive?: (round: Round) => void): Promise<ExtensionResult> {
    let missingSince = 0
    while (true) {
      const state = await sendExtensionMessage('AIBS_GET_STATE', { topicId })
      const activeRound = state.session?.activeRound
      if (activeRound?.id === requestId) onActive?.(activeRound)
      const finished = state.session?.rounds.find((round) => round.id === requestId)
      if (finished) return { ok: Object.values(finished.answers).every((answer) => answer.status === 'done'), round: finished }
      if (!activeRound) {
        missingSince ||= Date.now()
        if (Date.now() - missingSince > 10000) throw new Error('本轮讨论状态丢失，请检查本地记录。')
      } else {
        missingSince = 0
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }

  async function skipAgent(agentId: AgentId) {
    if (!activeTopic) return
    await sendExtensionMessage('AIBS_CANCEL', { topicId: activeTopic.id, agentId })
    setNotice(`${agentSeatCode(agentId)} 已移出本轮，其他席位继续。`)
  }

  async function cancelCurrentRound() {
    if (!activeTopic) return
    await sendExtensionMessage('AIBS_CANCEL', { topicId: activeTopic.id })
    setNotice('已结束本轮等待，已完成的回答保留。')
  }

  async function requestChiefBrief(source: Topic, materialRound: Round): Promise<{ brief: ContextBrief; synthesis: Synthesis }> {
    const recorderId = recorderAgentId(source)
    const recorderSeat = source.recorderSeat || seatCodeForAgent(source, recorderId)
    const previousBrief = source.contextBrief?.authorId ? source.contextBrief : undefined
    const previousModeration = previousBrief
      ? undefined
      : [...source.rounds].reverse().find((round) => round.moderation)?.moderation
    let synthesis: Synthesis
    if (isExtension) {
      // 记录人使用独立后台会话，避免 activeRound 锁住同一议题的下一轮提问。
      const recorderSessionTopicId = `${source.id}::recorder`
      const started = await sendExtensionMessage('AIBS_SYNTHESIZE', {
        topicId: recorderSessionTopicId,
        prompt: buildDebateModerationPrompt(source, materialRound, previousBrief, previousModeration, projects.find((project) => project.id === source.projectId)?.template),
        chairmanId: recorderId,
      })
      if (!started.ok) throw new Error(started.error || '记录人纪要未能启动。')
      const result = started.round ? started : await waitForExtensionRound(recorderSessionTopicId, started.roundId!)
      const answer = result.round?.answers[recorderId]
      if (answer?.status !== 'done' || !answer.text.trim()) throw new Error(answer?.error || result.error || '记录人没有返回有效纪要。')
      synthesis = { chairmanId: recorderId, seatCode: recorderSeat, text: answer.text, html: answer.html, createdAt: new Date().toISOString() }
    } else {
      await new Promise((resolve) => setTimeout(resolve, 500))
      synthesis = { ...mockModeration(materialRound, recorderId), seatCode: recorderSeat }
    }
    const brief: ContextBrief = {
      version: (previousBrief?.version || 0) + 1,
      text: synthesis.text,
      updatedAt: synthesis.createdAt,
      sourceRoundIds: [...new Set([...(previousBrief?.sourceRoundIds || []), materialRound.id])],
      authorId: recorderId,
      authorSeat: recorderSeat,
    }
    return { brief, synthesis }
  }

  async function performBackgroundModeration(topicId: string, materialRound: Round) {
    const source = topicsRef.current.find((topic) => topic.id === topicId)
    if (!source) return
    const chairmanId = recorderAgentId(source)
    const recorderSeat = seatCodeForAgent(source, chairmanId)
    setNotice(`记录人【${recorderSeat}】正在后台整理纪要，你可以继续开会。`)
    try {
      const { brief, synthesis } = await requestChiefBrief(source, materialRound)
      const current = topicsRef.current.find((topic) => topic.id === topicId)
      const currentRound = current?.rounds.find((item) => item.id === materialRound.id)
      if (!current || !currentRound) return
      const moderatedRound = { ...currentRound, moderation: synthesis }
      const moderatedTopic = {
        ...current,
        contextBrief: brief,
        contextBriefError: undefined,
        rounds: current.rounds.map((item) => item.id === materialRound.id ? moderatedRound : item),
      }
      const moderationDrafts = createRoundEventDrafts(moderatedTopic, moderatedRound, brief.version).filter((event) => event.id.endsWith(':moderation'))
      const events = await appendDiscussionEvents(topicId, moderationDrafts)
      setDiscussionEvents(events)
      commitTopic(moderatedTopic)
      setNotice(`记录人【${recorderSeat}】已在后台更新会议纪要；你可以继续提问或发起表决。`)
    } catch (error) {
      setNotice(`记录人后台整理失败：${error instanceof Error ? error.message : '请稍后重试。'} 本轮回答已保存，会议可以继续。`)
    }
  }

  function queueBackgroundModeration(topicId: string, materialRound: Round): Promise<void> {
    const jobKey = `${topicId}:${materialRound.id}`
    const existing = moderationQueuesRef.current.get(topicId)
    if (moderationPendingJobsRef.current.has(jobKey)) return existing || Promise.resolve()
    moderationPendingJobsRef.current.add(jobKey)
    setModeratingRoundIds((current) => current.includes(materialRound.id) ? current : [...current, materialRound.id])
    const previous = existing || Promise.resolve()
    const task = previous.catch(() => {}).then(() => performBackgroundModeration(topicId, materialRound))
    moderationQueuesRef.current.set(topicId, task)
    void task.finally(() => {
      moderationPendingJobsRef.current.delete(jobKey)
      setModeratingRoundIds((current) => current.filter((id) => id !== materialRound.id))
      if (moderationQueuesRef.current.get(topicId) === task) moderationQueuesRef.current.delete(topicId)
    }).catch(() => {})
    return task
  }

  async function reconcileRound(round: Round) {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!source || working || moderationPendingJobsRef.current.has(`${source.id}:${round.id}`)) return
    const completedAnswers = Object.values(round.answers).filter((answer) => answer?.status === 'done' && answer.text.trim())
    if (completedAnswers.length < 2) return
    void queueBackgroundModeration(source.id, round)
    setNotice('求同存异已转入后台，你可以继续开会。')
  }

  async function handleMinutesIssueVote(issueId: string) {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    const issue = source?.minutes?.issues.find((item) => item.id === issueId)
    if (!source || !issue || working) return
    setMinutesOpen(false)
    setVoteIssuePickerOpen(false)
    if (issue.voteRoundId) {
      scrollToSection(issue.voteRoundId)
      return
    }
    await ask({ issueId })
    const voteRoundId = topicsRef.current.find((topic) => topic.id === source.id)?.minutes?.issues.find((item) => item.id === issueId)?.voteRoundId
    if (voteRoundId) scrollToSection(voteRoundId)
  }

  async function ask(options: { issueId?: string } = {}) {
    const startingTopic = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!startingTopic || working) return
    const voteCommand = options.issueId ? null : prompt.trim().match(/^\/投票表决(?:\s+(?:Q)?(\d+))?$/i)
    if (voteCommand) {
      setPrompt('')
      setMentionQuery(null)
      setNotice('')
      const issueNumber = voteCommand[1] ? Number(voteCommand[1]) : 0
      const issue = issueNumber ? startingTopic.minutes?.issues[issueNumber - 1] : undefined
      if (issueNumber) {
        if (issue) await handleMinutesIssueVote(issue.id)
        else setNotice(`问题 Q${issueNumber} 不存在，请输入“/投票表决”从列表中选择。`)
      } else {
        setVoteIssuePickerOpen(true)
      }
      return
    }
    const minutesIssue = options.issueId ? startingTopic.minutes?.issues.find((issue) => issue.id === options.issueId) : undefined
    if ((options.issueId && !minutesIssue) || (!minutesIssue && !prompt.trim())) return
    const topicId = startingTopic.id
    const stage: DiscussionStage = minutesIssue ? 'vote' : currentStage
    const question = minutesIssue?.title.trim() || prompt.trim()
    const quotes = minutesIssue ? [] : composerQuotes
    const questionForAgents = formatQuotedQuestion(question, quotes, startingTopic)
    const mentionedAgents = resolveMentionedAgents(question, startingTopic.selectedAgentIds, startingTopic)
    const selected = stage === 'vote' ? startingTopic.selectedAgentIds : mentionedAgents || startingTopic.selectedAgentIds
    setSending(true)
    setMentionQuery(null)
    setNotice('')
    const localRoundId = `local-${Date.now()}`
    let currentUserSeq = 0
    try {
      const attachmentPayloads = minutesIssue ? [] : await Promise.all(files.map(fileToPayload))
      const localRound: Round = {
        id: localRoundId,
        prompt: question,
        quotes,
        createdAt: new Date().toISOString(),
        seatCodes: snapshotSeatCodes(startingTopic),
        seatSides: snapshotSeatSides(startingTopic),
        stage,
        attachments: minutesIssue ? [] : files.map((file) => ({ name: file.name, type: file.type, size: file.size })),
        minutesIssueId: minutesIssue?.id,
        returnStage: minutesIssue ? currentStage : undefined,
        answers: Object.fromEntries(selected.map((id) => [id, emptyAnswer('running')])) as Round['answers'],
      }
      const source = topicsRef.current.find((topic) => topic.id === topicId)!
      const sourceWithIssue = minutesIssue ? {
        ...source,
        activeStage: currentStage,
        minutes: patchTopicMinutesIssue(source, minutesIssue.id, { status: 'pending-vote', voteRoundId: localRoundId }),
      } : source
      if (minutesIssue) commitTopic(sourceWithIssue)
      let contextBrief = sourceWithIssue.contextBrief
      if (stage !== 'think' && !contextBrief?.authorId) {
        const materialRound = [...sourceWithIssue.rounds].reverse().find((round) => round.moderation || Object.values(round.answers).some((answer) => answer?.status === 'done' && answer.text))
        if (materialRound) void queueBackgroundModeration(topicId, materialRound)
      }
      const latestSource = topicsRef.current.find((topic) => topic.id === topicId) || sourceWithIssue
      const outgoingBrief = latestSource.contextBrief?.authorId ? latestSource.contextBrief : contextBrief
      const optimisticTopic: Topic = {
        ...latestSource,
        contextBrief: outgoingBrief,
        contextBriefError: undefined,
        activeStage: currentStage,
        title: latestSource.rounds.length || latestSource.title !== '新话题' ? latestSource.title : question.slice(0, 36),
        rounds: [...latestSource.rounds, localRound],
      }
      commitTopic(optimisticTopic)
      const [userDraft] = createRoundEventDrafts(optimisticTopic, localRound, outgoingBrief?.version || 0)
      let events = await appendDiscussionEvents(topicId, [userDraft])
      setDiscussionEvents(events)
      const currentUserEvent = events.find((event) => event.id === userDraft.id)
      if (!currentUserEvent) throw new Error('本轮用户发言未能写入本地事件记录。')
      currentUserSeq = currentUserEvent.seq
      const packets: Partial<Record<AgentId, ContextPacket>> = {}
      Object.assign(packets, buildContextPackets({ ...optimisticTopic, contextBrief: outgoingBrief }, questionForAgents, selected, events, currentUserEvent, activeProject?.template))
      const promptByAgent = Object.fromEntries(selected.map((id) => [id, packets[id]?.prompt || questionForAgents]))
      let result: ExtensionResult
      if (isExtension) {
        const started = await sendExtensionMessage('AIBS_ASK', {
          topicId,
          prompt: questionForAgents,
          promptByAgent,
          agentIds: selected,
          seatCodes: Object.fromEntries(selected.map((id) => [id, seatCodeForAgent(source, id)])),
          mentionSource: question,
          attachments: attachmentPayloads,
        })
        if (!started.ok) throw new Error(started.error || '本轮讨论未能启动。')
        result = started.round ? started : await waitForExtensionRound(topicId, started.roundId!, (activeRound) => {
          const latestTopic = topicsRef.current.find((topic) => topic.id === topicId)
          if (!latestTopic?.rounds.some((round) => round.id === localRoundId)) return
          commitTopic({
            ...latestTopic,
            rounds: latestTopic.rounds.map((round) => round.id === localRoundId
              ? { ...round, answers: { ...round.answers, ...activeRound.answers } }
              : round),
          })
        })
      } else {
        await new Promise((resolve) => setTimeout(resolve, 900))
        result = { ok: true, round: mockDiscussion(questionForAgents, selected, stage) }
      }
      if (!result.round) throw new Error(result.error || '本轮讨论没有返回结果。')
      const latest = topicsRef.current.find((topic) => topic.id === topicId)!
      const returnedRound: Round = { ...result.round, id: localRoundId, prompt: question, quotes, stage, seatCodes: localRound.seatCodes, seatSides: localRound.seatSides, attachments: localRound.attachments, minutesIssueId: localRound.minutesIssueId, returnStage: localRound.returnStage }
      const rounds = latest.rounds.map((round) => round.id === localRoundId ? returnedRound : round)
      const finalizedTopic = { ...latest, rounds }
      const finalBrief = latest.contextBrief
      const answerDrafts = createRoundEventDrafts(finalizedTopic, returnedRound, finalBrief?.version || 0, new Date().toISOString()).filter((event) => event.actorType === 'agent')
      events = await appendDiscussionEvents(topicId, answerDrafts)
      setDiscussionEvents(events)
      const currentAfterAnswers = topicsRef.current.find((topic) => topic.id === topicId) || finalizedTopic
      const completedRound = currentAfterAnswers.rounds.find((round) => round.id === localRoundId)?.moderation
        ? { ...returnedRound, moderation: currentAfterAnswers.rounds.find((round) => round.id === localRoundId)!.moderation }
        : returnedRound
      const deliveries = { ...currentAfterAnswers.deliveries }
      for (const id of selected) {
        if (returnedRound.answers[id]?.status !== 'done') continue
        deliveries[id] = {
          briefVersion: finalBrief?.version || 0,
          lastEventSeq: currentUserSeq,
          mode: stage,
          setupKey: packets[id]?.setupKey,
          updatedAt: new Date().toISOString(),
        }
      }
      commitTopic({
        ...currentAfterAnswers,
        deliveries,
        rounds: currentAfterAnswers.rounds.map((round) => round.id === localRoundId ? completedRound : round),
      })
      const answeredAgentIds = selected.filter((id) => returnedRound.answers[id]?.status === 'done')
      if (minutesIssue) {
        const current = topicsRef.current.find((topic) => topic.id === topicId)
        if (current) commitTopic({
          ...current,
          minutes: patchTopicMinutesIssue(current, minutesIssue.id, { status: answeredAgentIds.length ? 'pending-verdict' : 'pending-vote', voteRoundId: localRoundId }),
        })
      }
      const shouldModerate = answeredAgentIds.length > 0
      if (shouldModerate) void queueBackgroundModeration(topicId, returnedRound)
      if (!result.ok) setNotice('部分席位未成功回答；失败席位的上下文位置未推进，可在其卡片中查看原因。')
      else setNotice(isExtension
        ? shouldModerate
          ? `${minutesIssue ? '该问题的选票' : '各方回答'}已保存，记录人正在后台整理；你可以继续开会。`
          : '本轮原文与上下文进度已保存，可继续提问或切换模式。'
        : '以下为模拟回答，未连接真实 AI；真实提问请使用 AI头脑风暴扩展工作台。')
      if (!minutesIssue) {
        setPrompt('')
        setComposerQuotes([])
        setAnnotationDraft(null)
        setFiles([])
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '发送失败，请稍后重试。'
      setNotice(message)
      const latest = topicsRef.current.find((topic) => topic.id === topicId)
      if (latest) {
        commitTopic({
          ...latest,
          rounds: latest.rounds.map((round) => round.id === localRoundId ? {
            ...round,
            answers: Object.fromEntries(selected.map((id) => [id, { ...emptyAnswer('error'), error: message }])) as Round['answers'],
          } : round),
        })
      }
    } finally {
      setSending(false)
    }
  }

  async function retryAnswer(round: Round, agentId: AgentId, followUp = false) {
    const retryKey = `${round.id}:${agentId}`
    if (retryingKey || sending || !activeTopic) return
    const topicId = activeTopic.id
    const source = topicsRef.current.find((topic) => topic.id === topicId)
    const sourceRound = source?.rounds.find((item) => item.id === round.id)
    const existingAnswer = sourceRound?.answers[agentId]
    if (!source || !sourceRound || (followUp ? !!existingAnswer : existingAnswer?.status !== 'error')) return
    const actionLabel = followUp ? '补问' : '重试'
    const sourcePrompt = followUp ? sourceRound.prompt.replace(/^\s*(?:@[^\s@]+\s*)+/, '') : sourceRound.prompt

    const updateAnswer = (answer: Answer) => {
      const latest = topicsRef.current.find((topic) => topic.id === topicId)
      const latestRound = latest?.rounds.find((item) => item.id === round.id)
      if (!latest || !latestRound || (!followUp && !latestRound.answers[agentId])) return
      commitTopic({
        ...latest,
        rounds: latest.rounds.map((item) => item.id === round.id
          ? { ...item, answers: { ...item.answers, [agentId]: answer } }
          : item),
      })
    }

    setRetryingKey(retryKey)
    setNotice(followUp
      ? `正在补问 ${agentSeatCode(agentId)}，其他席位不受影响…`
      : `正在只重新询问 ${agentSeatCode(agentId)}，其他席位不受影响…`)
    updateAnswer(emptyAnswer('running'))
    try {
      const previousEvents = normalizeDiscussionEvents(source, await listDiscussionEvents(topicId))
      const currentUserEvent = previousEvents.find((event) => event.id === `${round.id}:user`)
        || previousEvents.find((event) => event.roundId === round.id && event.actorType === 'user')
      const sourceTemplate = projects.find((project) => project.id === source.projectId)?.template
      const packet = currentUserEvent
        ? buildContextPackets(source, sourcePrompt, [agentId], previousEvents, currentUserEvent, sourceTemplate)[agentId]
        : undefined
      let result: ExtensionResult
      if (isExtension) {
        const started = await sendExtensionMessage('AIBS_ASK', {
          topicId,
          prompt: sourcePrompt,
          promptByAgent: { [agentId]: packet?.prompt || sourcePrompt },
          agentIds: [agentId],
          seatCodes: { [agentId]: agentSeatCode(agentId) },
          mentionSource: `@${agentSeatCode(agentId)}`,
          attachments: [],
        })
        if (!started.ok) throw new Error(started.error || `${actionLabel}未能启动。`)
        result = started.round ? started : await waitForExtensionRound(topicId, started.roundId!, (activeRound) => {
          const activeAnswer = activeRound.answers[agentId]
          if (activeAnswer) updateAnswer(activeAnswer)
        })
      } else {
        await new Promise((resolve) => setTimeout(resolve, 600))
        result = { ok: true, round: mockDiscussion(sourcePrompt, [agentId], normalizeDiscussionStage(sourceRound.stage)) }
      }
      const answer = result.round?.answers[agentId]
      if (!answer) throw new Error(result.error || `这次${actionLabel}没有返回结果。`)

      const latest = topicsRef.current.find((topic) => topic.id === topicId)
      const latestRound = latest?.rounds.find((item) => item.id === round.id)
      if (!latest || !latestRound || (!followUp && !latestRound.answers[agentId])) return
      const nextRound = { ...latestRound, answers: { ...latestRound.answers, [agentId]: answer } }
      const nextTopic = {
        ...latest,
        rounds: latest.rounds.map((item) => item.id === round.id ? nextRound : item),
      }
      const answerDraft = createRoundEventDrafts(nextTopic, nextRound, latest.contextBrief?.version || 0, new Date().toISOString())
        .find((event) => event.id === retryKey)
      const events = await appendDiscussionEvents(topicId, answerDraft ? [answerDraft] : [])
      setDiscussionEvents(events)
      const deliveries = { ...latest.deliveries }
      if (answer.status === 'done' && currentUserEvent) {
        deliveries[agentId] = {
          briefVersion: latest.contextBrief?.version || 0,
          lastEventSeq: currentUserEvent.seq,
          mode: normalizeDiscussionStage(nextRound.stage),
          setupKey: packet?.setupKey,
          updatedAt: new Date().toISOString(),
        }
      }
      commitTopic({ ...nextTopic, deliveries })
      const shouldModerateFollowUp = followUp && answer.status === 'done' && normalizeDiscussionStage(nextRound.stage) === 'debate'
      if (shouldModerateFollowUp) void queueBackgroundModeration(topicId, nextRound)
      setNotice(answer.status === 'done'
        ? followUp
          ? shouldModerateFollowUp
            ? `${agentSeatCode(agentId)} 的补问回答已保存，记录人正在后台纳入新观点；你可以继续开会。`
            : `${agentSeatCode(agentId)} 的补问回答已加入本轮，其他席位未重新提问。`
          : `${agentSeatCode(agentId)} 的重试回答已更新到原卡片，其他席位未重新提问。`
        : `${agentSeatCode(agentId)} ${actionLabel}仍未成功：${answer.error || '请检查原网页。'}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : `${actionLabel}失败，请检查原网页。`
      updateAnswer({ ...emptyAnswer('error'), error: message })
      setNotice(`${agentSeatCode(agentId)} ${actionLabel}失败：${message}`)
    } finally {
      setRetryingKey('')
    }
  }

  async function saveUserVerdict(round: Round, userVerdict: UserVerdict, markdown: string) {
    const latestTopic = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    const currentRound = latestTopic?.rounds.find((item) => item.id === round.id)
    if (!latestTopic || !currentRound) {
      setNotice('当前表决轮次不存在，请刷新后重试。')
      return
    }
    const now = userVerdict.decidedAt
    const nextRound: Round = {
      ...currentRound,
      userVerdict,
      conclusion: {
        chairmanId: 'user',
        markdown,
        createdAt: currentRound.conclusion?.createdAt || now,
        updatedAt: now,
      },
    }
    const nextTopic: Topic = {
      ...latestTopic,
      minutes: currentRound.minutesIssueId
        ? patchTopicMinutesIssue(latestTopic, currentRound.minutesIssueId, { status: 'decided', verdict: userVerdict, voteRoundId: currentRound.id })
        : latestTopic.minutes,
      rounds: latestTopic.rounds.map((item) => item.id === round.id ? nextRound : item),
    }
    const contextBrief = latestTopic.contextBrief
    commitTopic(nextTopic)
    setSummaryDrafts((current) => ({ ...current, [round.id]: markdown }))
    const events = await appendDiscussionEvents(latestTopic.id, [{
      id: `${round.id}:user-verdict:${now}`,
      topicId: latestTopic.id,
      createdAt: now,
      actorType: 'user',
      actorId: 'user',
      seatCode: 'I',
      stage: 'vote',
      kind: 'milestone',
      text: `我的裁决：${VERDICT_DECISION_LABELS[userVerdict.decision]}\n${userVerdict.note || '无补充说明'}`,
      roundId: round.id,
      references: [`${round.id}:user`],
      contextVersion: contextBrief?.version || 0,
      status: 'done',
    }])
    setDiscussionEvents(events)
    setNotice(currentRound.minutesIssueId ? '你的裁决和最终成果已保存，并回写到会议纪要中的对应问题。' : '你的裁决、裁决时间和最终成果已保存到本地。')
  }

  function persistConclusion(round: Round, markdown: string, notify = true) {
    if (!markdown.trim()) {
      setNotice('请先形成或填写最终结论。')
      return false
    }
    const latestTopic = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    const currentRound = latestTopic?.rounds.find((item) => item.id === round.id)
    if (!latestTopic || !currentRound) return false
    const now = new Date().toISOString()
    const nextTopic: Topic = {
      ...latestTopic,
      rounds: latestTopic.rounds.map((item) => item.id === round.id ? {
        ...item,
        conclusion: {
          chairmanId: 'user',
          markdown,
          createdAt: item.conclusion?.createdAt || now,
          updatedAt: now,
        },
      } : item),
    }
    commitTopic(nextTopic)
    if (notify) setNotice('最终结论已保存到当前话题。')
    return true
  }

  function exportConclusion(round: Round, markdownOverride?: string) {
    if (!activeTopic) return
    const markdown = markdownOverride ?? summaryDrafts[round.id] ?? round.conclusion?.markdown ?? ''
    if (!persistConclusion(round, markdown, false)) return
    const projectName = projects.find((project) => project.id === activeTopic.projectId)?.name || '未分组项目'
    const sections = STAGES.map((stage) => {
      const rounds = activeTopic.rounds.filter((item) => normalizeDiscussionStage(item.stage) === stage.id)
      const discussions = rounds.map((item, index) => {
        const parts = [formatRoundAnswers(item)]
        if (item.userVerdict) parts.push(`#### 我的裁决\n${VERDICT_DECISION_LABELS[item.userVerdict.decision]}：${item.userVerdict.note || '无补充说明'}`)
        if (item.id === round.id && stage.id === 'vote') parts.push(`#### 最终成果\n${markdown}`)
        else if (item.conclusion) parts.push(`#### 最终成果\n${item.conclusion.markdown}`)
        return `### 第 ${index + 1} 轮\n\n${item.prompt}${parts.filter(Boolean).length ? `\n\n${parts.filter(Boolean).join('\n\n')}` : ''}`
      }).join('\n\n')
      return `## ${stage.label}｜${stage.title}\n\n${discussions || '本模式暂无讨论。'}`
    }).join('\n\n')
    const markdownDocument = `# ${activeTopic.title}\n\n- 项目：${projectName}\n- 导出时间：${new Date().toLocaleString('zh-CN')}\n- 组织方式：各抒己见（独立上下文）、自由辩论（共享上下文），投票表决作为问题动作\n\n${sections}\n`
    const blob = new Blob([markdownDocument], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    const safeTitle = activeTopic.title.replace(/[\\/:*?"<>|]/g, '-').slice(0, 48)
    anchor.href = url
    anchor.download = `${safeTitle}-脑暴成果.md`
    anchor.click()
    URL.revokeObjectURL(url)
    setNotice('两种工作模式的讨论、独立投票、你的裁决和最终成果已导出为 Markdown。')
  }

  async function openAgent(agentId: AgentId) {
    if (!activeTopic) return
    const result = await sendExtensionMessage('AIBS_OPEN_TAB', { topicId: activeTopic.id, agentId })
    if (!result.ok) setNotice(result.error || '预览模式没有真实网页。')
  }

  function scrollToSection(id: string, roundId?: string) {
    setActiveNav(id)
    if (roundId) setCollapsedCards((current) => {
      const next = { ...current }
      Object.keys(next).forEach((key) => {
        if (key === id || (id === `${roundId}-answers` && key.startsWith(`${roundId}-`))) next[key] = false
      })
      return next
    })
    requestAnimationFrame(() => {
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    })
  }

  function scrollConversationTo(edge: 'top' | 'bottom') {
    const root = conversationAreaRef.current?.querySelector<HTMLElement>('.conversation-scroll')
    if (!root) return
    setActiveNav(edge === 'top' ? 'all-discussion' : 'discussion-bottom')
    const scroll = () => root.scrollTo({ top: edge === 'top' ? 0 : root.scrollHeight, behavior: 'smooth' })
    scroll()
    window.setTimeout(() => { if (root.isConnected) scroll() }, 180)
  }

  function toggleListening() {
    if (listening) {
      recognitionRef.current?.stop()
      setListening(false)
      setNotice('语音输入已停止。')
      return
    }
    const speechWindow = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike
      webkitSpeechRecognition?: new () => SpeechRecognitionLike
    }
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition
    if (!Recognition) {
      setNotice('当前浏览器不支持网页语音识别，请使用最新版 Edge 或 Chrome。')
      return
    }
    const recognition = new Recognition()
    const basePrompt = prompt
    recognition.lang = 'zh-CN'
    recognition.continuous = false
    recognition.interimResults = true
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results).map((result) => result[0]?.transcript || '').join('')
      setPrompt(`${basePrompt}${basePrompt && transcript ? ' ' : ''}${transcript}`)
    }
    recognition.onerror = () => {
      setNotice('语音输入未启动，请检查麦克风权限后重试。')
      setListening(false)
    }
    recognition.onend = () => {
      setListening(false)
      setNotice('语音输入已结束。')
    }
    recognitionRef.current = recognition
    try {
      recognition.start()
      setListening(true)
      setNotice('正在聆听，再次点击话筒可停止。')
    } catch {
      setNotice('无法启动语音输入，请检查浏览器麦克风权限。')
    }
  }

  async function exportTopics() {
    const events = await listAllDiscussionEvents()
    const backup = { version: 5, projects, topics: topicsRef.current, events, customTemplates }
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `AI头脑风暴话题-${new Date().toISOString().slice(0, 10)}.json`
    anchor.click()
    URL.revokeObjectURL(url)
    setNotice('话题已导出为 JSON 文件。')
  }

  async function resetWorkspace() {
    if (!window.confirm('清空全部本地项目与话题？建议先导出备份。')) return
    await clearTopics()
    await clearProjects()
    const project = { ...createProject('我的项目'), id: 'project-default' }
    const topic = createTopic(project.id, undefined, '新话题', project.template)
    await putProject(project)
    await putTopic(topic)
    setProjects([project])
    setActiveProjectId(project.id)
    topicsRef.current = [topic]
    setTopics([topic])
    selectTopic(topic.id)
    setSettingsOpen(false)
    if (isExtension) void sendExtensionMessage('AIBS_NEW', { topicId: topic.id })
  }

  return (
    <div className={`app-shell ${topicsCollapsed ? 'topics-collapsed' : ''}`}>
      <header className="topbar">
        <div className="brand-zone">
          {topicsCollapsed ? <button type="button" className="brand-block" aria-label="展开话题栏" title="展开话题栏" onClick={toggleTopicsSidebar}>
            <img src={brandLogo} alt="AI头脑风暴" />
          </button> : <div className="brand-block">
            <img src={brandLogo} alt="AI头脑风暴" />
            <div><strong>AI头脑风暴</strong><span>多智能体圆桌会议</span></div>
          </div>}
          {!topicsCollapsed && <button
            type="button"
            className="icon-button sidebar-collapse-button"
            aria-label="收起话题栏"
            title="收起话题栏"
            onClick={toggleTopicsSidebar}
          >
            <PanelLeftClose size={18} />
          </button>}
        </div>
        <div className="seat-strip" aria-label="参会席位">
          {PRESET_AGENTS.map((id) => {
            const agent = AGENTS[id]
            const selected = activeTopic?.selectedAgentIds.includes(id) ?? true
            const seatCode = activeTopic && selected ? seatCodeForAgent(activeTopic, id) : ''
            const nickname = activeTopic && seatCode ? seatNickname(activeTopic, seatCode) : ''
            const role = activeTopic && seatCode ? seatRole(activeTopic, seatCode) : ''
            const side = activeTopic && seatCode && currentStage === 'debate' ? seatSide(activeTopic, seatCode) : undefined
            return (
              <button
                type="button"
                key={id}
                data-agent={id}
                className={`seat-button ${selected ? 'selected' : ''} ${side ? `side-${side}` : ''}`}
                aria-pressed={selected}
                title={selected ? `席位 ${seatCode} · ${nickname || seatCode} · ${agent.model}${role ? ` · ${role}` : ''}${side ? ` · ${side === 'red' ? '红方' : '蓝方'}` : ''}：已入会，点击移出会议` : `${agent.model}：未入会，点击加入会议`}
                onClick={() => toggleAgent(id)}
              >
                <span className="seat-avatar"><img src={AGENT_ICONS[id]} alt="" /></span>
                <span className="seat-label"><strong>{agent.model}</strong><small>{selected ? `${nickname || seatCode}${role ? ` · ${role}` : ''}${side ? ` · ${side === 'red' ? '红方' : '蓝方'}` : ''}` : '未入会'}</small></span>
                {selected && <Check size={14} className="seat-check" />}
              </button>
            )
          })}
        </div>
        <div className="topbar-actions">
          <button type="button" className="icon-button seat-nickname-button" aria-label="席位与角色" title="设置 A/B/C 席位角色、当前 AI 和会议记录人" disabled={!activeTopic || working} onClick={openSeatConfig}><NotebookPen size={18} /></button>
          <button
            type="button"
            className="icon-button theme-button"
            aria-label={resolvedTheme === 'dark' ? '切换为明亮模式' : '切换为暗黑模式'}
            title={resolvedTheme === 'dark' ? '切换为明亮模式' : '切换为暗黑模式'}
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          >
            {resolvedTheme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button type="button" className="diagnose-button" onClick={() => void diagnose()} disabled={diagnosing || working || !activeTopic}>
            {diagnosing ? <LoaderCircle size={15} className="spin" /> : <span className="status-dot" />}检测网页
          </button>
        </div>
      </header>

      <div className={`app-body ${topicsCollapsed ? 'topics-collapsed' : ''}`}>
        <aside className="topic-sidebar" aria-label="话题侧栏">
          <div className="topic-sidebar-tools">
            <button type="button" className="new-topic-button" aria-label="新话题" title="选择项目并新建话题（Ctrl K）" onClick={() => openNewTopicDialog()} disabled={working}><MessageSquarePlus size={17} /><span>新话题</span><kbd>Ctrl K</kbd></button>
          </div>
          <div className="sidebar-section-title project-heading"><span className="project-heading-label">项目 <span className="project-count-badge">{projects.length} 个</span></span></div>
          <nav className={`project-list ${archiveOpen ? 'archive-open' : ''}`} aria-label="项目与脑暴话题">
            {projects.map((project) => {
              const projectTopics = topics.filter((topic) => topic.projectId === project.id)
              const expanded = expandedProjects[project.id] !== false
              const projectActive = project.id === activeProjectId
              return (
                <section className={`project-group ${projectActive ? 'active' : ''} ${project.archivedAt ? 'archived' : ''}`} key={project.id}>
                  <div className={`project-row ${actionMenu?.kind === 'project' && actionMenu.id === project.id ? 'menu-open' : ''}`}>
                    <button type="button" className="project-expander" aria-label={`${expanded ? '收起' : '展开'}项目 ${project.name}`} onClick={() => setExpandedProjects((current) => ({ ...current, [project.id]: !expanded }))}>
                      {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    </button>
                    <button type="button" className="project-select" onClick={() => void selectProject(project.id)} title={project.name}>
                      {expanded && projectActive ? <FolderOpen size={16} /> : <Folder size={16} />}
                      <span className="project-copy"><span>{project.name}</span>{project.pinnedAt && <Pin className="project-pin" size={11} aria-label="已置顶" />}</span>
                    </button>
                    <div className="project-actions row-actions">
                      <button type="button" className="row-action-button project-menu-button" aria-label={`项目 ${project.name} 的更多操作`} aria-haspopup="menu" aria-expanded={actionMenu?.kind === 'project' && actionMenu.id === project.id} title="项目操作" onClick={() => setActionMenu((current) => current?.kind === 'project' && current.id === project.id ? null : { kind: 'project', id: project.id })}><MoreVertical size={15} /></button>
                      {actionMenu?.kind === 'project' && actionMenu.id === project.id && <div className="row-action-menu" role="menu" aria-label={`项目 ${project.name} 的操作`}>
                        <button type="button" role="menuitem" disabled={!!project.archivedAt} onClick={() => void toggleProjectPin(project.id)}>{project.pinnedAt ? <PinOff size={14} /> : <Pin size={14} />}{project.pinnedAt ? '取消置顶' : '置顶'}</button>
                        <button type="button" role="menuitem" disabled={working} onClick={() => openRename('project', project.id, project.name)}><NotebookPen size={14} />重命名</button>
                        <button type="button" role="menuitem" onClick={() => void toggleProjectArchive(project.id)}>{project.archivedAt ? <ArchiveRestore size={14} /> : <Archive size={14} />}{project.archivedAt ? '取消归档' : '归档'}</button>
                        <button type="button" role="menuitem" className="danger-menu-item" onClick={() => { setActionMenu(null); void deleteProject(project.id) }}><Trash2 size={14} />删除</button>
                      </div>}
                    </div>
                    <button type="button" className="row-action-button project-topic-add" aria-label={`在项目 ${project.name} 中新建话题`} title={`在 ${project.name} 中新建话题`} onClick={() => void newTopic(project.id)} disabled={working}><Plus size={14} /></button>
                  </div>
                  {expanded && <div className="project-topics">
                    {projectTopics.map((topic) => (
                      <div className={`topic-row ${topic.id === activeTopic?.id ? 'active' : ''} ${actionMenu?.kind === 'topic' && actionMenu.id === topic.id ? 'menu-open' : ''}`} key={topic.id}>
                        <button type="button" className="topic-select" onClick={() => selectTopic(topic.id)} title={topic.title}>
                          <MessageSquare className="topic-icon" size={15} />
                          <span className="topic-copy"><span>{topic.title}</span><small>{topic.rounds.length} 轮讨论</small></span>
                        </button>
                        <div className="topic-actions row-actions">
                          <button type="button" className="row-action-button topic-menu-button" aria-label={`话题 ${topic.title} 的更多操作`} aria-haspopup="menu" aria-expanded={actionMenu?.kind === 'topic' && actionMenu.id === topic.id} title="话题操作" onClick={() => setActionMenu((current) => current?.kind === 'topic' && current.id === topic.id ? null : { kind: 'topic', id: topic.id })}><MoreVertical size={15} /></button>
                          {actionMenu?.kind === 'topic' && actionMenu.id === topic.id && <div className="row-action-menu" role="menu" aria-label={`话题 ${topic.title} 的操作`}>
                            <button type="button" role="menuitem" disabled={working} onClick={() => openRename('topic', topic.id, topic.title)}><NotebookPen size={14} />重命名</button>
                            <button type="button" role="menuitem" className="danger-menu-item" onClick={() => { setActionMenu(null); void deleteTopic(topic.id) }}><Trash2 size={14} />删除</button>
                          </div>}
                        </div>
                      </div>
                    ))}
                    {!projectTopics.length && <span className="project-empty">暂无脑暴话题</span>}
                  </div>}
                </section>
              )
            })}
            {projects.some((project) => project.archivedAt) && <button type="button" className="archive-toggle" aria-expanded={archiveOpen} onClick={() => setArchiveOpen((current) => !current)}>{archiveOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}<Archive size={13} /><span>已归档</span><small>{projects.filter((project) => project.archivedAt).length}</small></button>}
          </nav>
          <button type="button" className="settings-button" aria-label="设置" title="设置" onClick={() => setSettingsOpen(true)}><Settings size={17} /><span>设置</span></button>
        </aside>

        {activeTopic && <div className="workspace-body outline-collapsed">
          <main className="conversation-area" ref={conversationAreaRef}>
            <div className="conversation-titlebar">
              <div className="conversation-title-copy"><strong>{activeTopic.title}</strong><span>{projects.find((project) => project.id === activeTopic.projectId)?.name || '项目'} · {activeTopic.selectedAgentIds.map((id) => seatCodeForAgent(activeTopic, id)).join(' / ')} 参与</span></div>
              <button type="button" className="minutes-button" aria-label="会议纪要" title="查看和编辑当前议题的会议纪要" onClick={openTopicMinutes}><BookOpenText size={15} /><span>会议纪要</span>{!!activeTopic.minutes?.issues.length && <small>{activeTopic.minutes.issues.length}</small>}</button>
              {currentStage !== 'think' && <span
                className="moderator-toggle active"
                title="共享上下文只由记录人 AI 撰写和更新，程序不代写"
              >
                <span className="status-dot" />记录人 · {activeTopic.recorderSeat || seatCodeForAgent(activeTopic, recorderAgentId(activeTopic))}
              </span>}
            </div>
            <div className="conversation-scroll" id="all-discussion">
              <div className="conversation-content-layout">
                <aside className="content-outline" aria-label="内容导航">
            <button type="button" className={`outline-navigation-button ${activeNav === 'all-discussion' ? 'active' : ''}`} aria-label="回到顶部" title="回到顶部" onClick={() => scrollConversationTo('top')}><ArrowUp size={14} /><span>回到顶部</span></button>
            <div className="outline-tree" role="tree" aria-label="完整讨论时间线的提问轮次">
              {discussionRounds.map((round, index) => {
                const expanded = !!expandedRounds[round.id]
                return (
                  <div className="outline-round" role="treeitem" aria-expanded={expanded} key={round.id}>
                    <div className="outline-round-row">
                      <button
                        type="button"
                        className="outline-expander"
                        aria-label={`${expanded ? '收起' : '展开'}第 ${index + 1} 轮`}
                        title={`${expanded ? '收起' : '展开'}回答导航`}
                        onClick={() => toggleRound(round.id)}
                      >
                        {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      </button>
                      <button type="button" className={`outline-round-question ${activeNav === round.id || activeNav.startsWith(`${round.id}-`) ? 'active' : ''}`} onClick={() => scrollToSection(round.id)} title={round.prompt}>
                        <span className="outline-round-number">{index + 1}</span><span className="outline-round-text">{round.prompt}</span>
                      </button>
                    </div>
                    {expanded && <div className="outline-round-details">
                      <button type="button" className="outline-section-button" onClick={() => scrollToSection(`${round.id}-question`, round.id)}><MessageSquare size={13} /><span>我 · 本轮发言</span></button>
                      {Object.keys(round.answers).length > 0 && <>
                        <button type="button" className="outline-section-button" onClick={() => scrollToSection(`${round.id}-answers`, round.id)}><MessagesSquare size={13} /><span>AI · 本轮回应</span></button>
                        <div className="outline-agents" role="group">
                          {Object.keys(round.answers).map((id) => (
                            <button type="button" key={id} title={`定位到 ${AGENTS[id as AgentId].model}`} onClick={() => scrollToSection(`${round.id}-${id}`, round.id)}><img src={AGENT_ICONS[id as AgentId]} alt="" /><span>{AGENTS[id as AgentId].model}</span></button>
                          ))}
                          {round.moderation && <button type="button" title="定位到记录人纪要" onClick={() => scrollToSection(`${round.id}-moderation`, round.id)}><Scale size={13} /><span>记录人纪要</span></button>}
                        </div>
                      </>}
                    </div>}
                  </div>
                )
              })}
            </div>
            <button type="button" className={`outline-navigation-button outline-bottom-button ${activeNav === 'discussion-bottom' ? 'active' : ''}`} aria-label="滚到底部" title="滚到底部" onClick={() => scrollConversationTo('bottom')}><ArrowDown size={14} /><span>滚到底部</span></button>
                </aside>
                <div className="discussion-content">
              {!discussionRounds.length && <div className="workspace-empty">
                <img src={brandLogo} alt="" />
                <h1>从一个值得想清楚的问题开始</h1>
                <p>各抒己见使用独立上下文，自由辩论使用共享上下文；投票从问题列表发起，历史始终保留。</p>
              </div>}
              {discussionRounds.map((round, roundIndex) => {
                const roundStage = normalizeDiscussionStage(round.stage)
                const summaryDraft = summaryDrafts[round.id] ?? round.conclusion?.markdown ?? ''
                const answerEntries = Object.entries(round.answers)
                const deletedSeatIds = round.deletedAgentIds || []
                const answerSeatIds = [
                  ...(activeTopic.seatOrder || activeTopic.selectedAgentIds).filter((id) => !deletedSeatIds.includes(id) && (activeTopic.selectedAgentIds.includes(id) || !!round.answers[id])),
                  ...PRESET_AGENTS.filter((id) => !deletedSeatIds.includes(id) && !!round.answers[id] && !(activeTopic.seatOrder || activeTopic.selectedAgentIds).includes(id)),
                ]
                const hasReadingCards = answerSeatIds.some((id) => !!readingCards[`${round.id}-${id}`])
                const seatLabels = Object.fromEntries(answerSeatIds.map((id) => {
                  const code = round.seatCodes?.[id] || seatCodeForAgent(activeTopic, id)
                  const nickname = seatNickname(activeTopic, code)
                  const role = seatRole(activeTopic, code)
                  return [id, `${code}·${nickname || code}${role ? ` · ${role}` : ''}`]
                }))
                const tagNames = Object.fromEntries(answerSeatIds.map((id) => {
                  const code = round.seatCodes?.[id] || seatCodeForAgent(activeTopic, id)
                  return [code, seatNickname(activeTopic, code)]
                }))
                const tagSides = Object.fromEntries(answerSeatIds.flatMap((id) => {
                  const code = round.seatCodes?.[id] || seatCodeForAgent(activeTopic, id)
                  const side = round.seatSides?.[id] || seatSide(activeTopic, code)
                  return side ? [[code, side] as const] : []
                })) as Record<string, DebateSide>
                const seatDisplay: SeatTagDisplay = { names: tagNames, sides: tagSides, showSides: roundStage === 'debate' }
                const collapsibleSeatIds = answerSeatIds.filter((id) => !!round.answers[id]?.text)
                const collapsed = collapsibleSeatIds.length > 0 && collapsibleSeatIds.every((id) => !!collapsedCards[`${round.id}-${id}`])
                const completedAnswerCount = Object.values(round.answers).filter((answer) => answer?.status === 'done' && answer.text.trim()).length
                const unansweredSeatCount = answerSeatIds.filter((id) => !round.answers[id]).length
                const answerOnly = !!answerOnlyRounds[round.id]
                const visibleSeatIds = answerOnly ? answerSeatIds.filter((id) => !!round.answers[id]) : answerSeatIds
                return (
                  <section className="discussion-round" id={round.id} data-stage={roundStage} key={round.id}>
                    <div className="round-heading">
                      <div className="round-marker">
                        <span>{STAGES.find((stage) => stage.id === roundStage)?.label} · {String(roundIndex + 1).padStart(2, '0')}</span>
                        <time>{new Date(round.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</time>
                      </div>
                      <div className="user-question" id={`${round.id}-question`}>{round.prompt}</div>
                      <div className="round-actions">
                        {completedAnswerCount >= 2 && <button type="button" className="round-reconcile-button" aria-label="求同存异" title="由记录人 AI 在后台整理本轮共识、分歧与可保留意见，不影响继续开会" disabled={working || moderatingRoundIds.includes(round.id)} onClick={() => void reconcileRound(round)}>
                          {moderatingRoundIds.includes(round.id) ? <LoaderCircle size={13} className="spin" /> : <Scale size={13} />}求同存异
                        </button>}
                        {roundStage !== 'vote' && unansweredSeatCount > 0 && answerEntries.length > 0 && <button type="button" className={`round-focus-button ${answerOnly ? 'active' : ''}`} aria-label={answerOnly ? '显示全部席位' : '只看已答'} aria-pressed={answerOnly} title={answerOnly ? '恢复显示本轮未提问席位，可继续补问' : `收起 ${unansweredSeatCount} 个本轮未提问席位，集中查看已回答席位`} onClick={() => setAnswerOnlyRounds((current) => ({ ...current, [round.id]: !current[round.id] }))}>
                          <ListFilter size={13} />{answerOnly ? '显示全部席位' : '只看已答'}
                        </button>}
                        <button type="button" className="round-delete-button" aria-label={`删除第 ${roundIndex + 1} 轮`} title="删除本轮记录" onClick={() => void deleteRound(round)}>
                          <Trash2 size={13} />删除
                        </button>
                        {roundStage !== 'vote' && collapsibleSeatIds.length > 0 && <button type="button" className="round-collapse-button" aria-label={`${collapsed ? '展开' : '收起'}第 ${roundIndex + 1} 轮回答`} onClick={() => toggleRoundContent(round.id, collapsibleSeatIds)}>
                          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}{collapsed ? '展开回答' : '收起回答'}
                        </button>}
                      </div>
                    </div>
                    {<>
                      {!!round.attachments?.length && <div className="round-attachments">{round.attachments.map((file) => <span key={file.name}><FileText size={13} />{file.name}</span>)}</div>}
                      {!!round.quotes?.length && <div className="round-quote-list">{round.quotes.map((item) => <button type="button" key={item.id} title={`定位到 ${AGENTS[item.agentId].model} 的回答`} onClick={() => scrollToSection(`${item.roundId}-${item.agentId}`, item.roundId)}><MessageSquareQuote size={13} /><span><strong>I · {QUOTE_STANCE_LABELS[item.stance]} {agentSeatCode(item.agentId)}</strong>{item.quote}{item.note && <small>批注：{item.note}</small>}</span></button>)}</div>}
                      {roundStage === 'vote' ? <VoteBoard
                        round={round}
                        roundIndex={roundIndex}
                        seatIds={answerSeatIds}
                        agents={AGENTS}
                        seatLabels={seatLabels}
                        seatDisplay={{ names: tagNames, showSides: false }}
                        icons={AGENT_ICONS}
                        working={working}
                        draft={summaryDraft}
                        onDraftChange={(roundId, value) => setSummaryDrafts((current) => ({ ...current, [roundId]: value }))}
                        onSaveVerdict={saveUserVerdict}
                        onSaveConclusion={(item, markdown) => persistConclusion(item, markdown)}
                        onExport={exportConclusion}
                        onReturnToDiscussion={() => returnToDiscussion(round)}
                        onOpenAgent={(agentId) => void openAgent(agentId)}
                      /> : answerEntries.length > 0 && <div className={`answers-grid ${roundStage === 'debate' ? 'debate-stream' : ''} ${hasReadingCards ? 'has-reading' : ''} ${answerOnly ? 'answer-only' : ''}`} id={`${round.id}-answers`} style={{ '--answer-count': roundStage === 'debate' ? 1 : Math.max(1, visibleSeatIds.length) } as React.CSSProperties}>
                        {visibleSeatIds.map((id) => {
                          const answer = round.answers[id]
                          const seatCode = round.seatCodes?.[id] || seatCodeForAgent(activeTopic, id)
                          const nickname = seatNickname(activeTopic, seatCode)
                          const role = seatRole(activeTopic, seatCode)
                          const side = roundStage === 'debate' ? round.seatSides?.[id] || seatSide(activeTopic, seatCode) : undefined
                          return answer ? <AnswerCard
                            key={id}
                            roundId={round.id}
                            agentId={id}
                            seatCode={seatCode}
                            nickname={nickname}
                            role={role}
                            side={side}
                            seatDisplay={seatDisplay}
                            answer={answer}
                            annotations={(round.annotations || []).filter((annotation) => annotation.agentId === id)}
                            highlightAnnotations={[
                              ...(round.annotations || []),
                              ...activeTopic.rounds.flatMap((item) => item.quotes || []),
                              ...composerQuotes,
                            ].filter((item, index, items) => item.roundId === round.id && item.agentId === id && items.findIndex((candidate) => candidate.id === item.id) === index)}
                            reading={!!readingCards[`${round.id}-${id}`]}
                            collapsed={!!collapsedCards[`${round.id}-${id}`]}
                            retryDisabled={!!retryingKey}
                            onOpen={(agentId) => void openAgent(agentId)}
                            onCopy={(text) => { void navigator.clipboard.writeText(text).then(() => setNotice('回答已复制。')) }}
                            onToolAction={(action, selection) => handleQuoteToolAction(round.id, id, action, selection)}
                            onEditAnnotation={(annotation) => setAnnotationDraft({ roundId: round.id, annotation })}
                            onDeleteAnnotation={(annotation) => void deleteAnnotation(round, annotation)}
                            onQuoteAnnotation={(annotation) => addQuoteToComposer(annotation, annotationPrompt(annotation))}
                            onToggleCollapsed={() => setCollapsedCards((current) => ({ ...current, [`${round.id}-${id}`]: !current[`${round.id}-${id}`] }))}
                            onToggleRead={() => toggleReadingCard(round.id, id)}
                            onSkip={(agentId) => void skipAgent(agentId)}
                            onRetry={() => void retryAnswer(round, id)}
                            onDelete={() => void deleteAnswer(round, id)}
                          /> : <AnswerSeatPlaceholder key={id} agentId={id} seatCode={seatCode} nickname={nickname} role={role} side={side} disabled={working} onFollowUp={() => void retryAnswer(round, id, true)} />
                        })}
                      </div>}
                      {round.moderation && <article className="moderation-summary" id={`${round.id}-moderation`}>
                        <header>
                          <span className="answer-avatar"><img src={AGENT_ICONS[round.moderation.chairmanId]} alt="" /></span>
                          <div><strong>记录人 {seatNickname(activeTopic, round.moderation.seatCode || agentSeatCode(round.moderation.chairmanId, round)) || `席位 ${round.moderation.seatCode || agentSeatCode(round.moderation.chairmanId, round)}`} · 会议纪要</strong><span>共享上下文由记录人 AI 撰写，程序不代写，不代替你裁决</span></div>
                          <time>{new Date(round.moderation.createdAt).toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time>
                        </header>
                        <div className="answer-content moderation-content" dangerouslySetInnerHTML={{ __html: sanitizeAnswerHtml(round.moderation.html, round.moderation.text, [], seatDisplay) }} />
                        <footer><button type="button" onClick={() => { void navigator.clipboard.writeText(round.moderation!.text).then(() => setNotice('主持小结已复制。')) }}><Copy size={14} />复制小结</button></footer>
                      </article>}
                      {moderatingRoundIds.includes(round.id) && <div className="moderation-pending" role="status"><LoaderCircle size={15} className="spin" />记录人正在后台整理纪要，可继续开会</div>}
                    </>}
                  </section>
                )
              })}
                </div>
              </div>
            </div>

            <div className="composer-zone" ref={composerZoneRef}>
              {notice && <div className="workspace-notice" role="status"><span>{notice}</span><button type="button" aria-label="关闭提示" onClick={() => setNotice('')}><X size={14} /></button></div>}
              {annotationDraft && <div className="annotation-composer-editor">
                <header><span>I · {QUOTE_STANCE_LABELS[annotationDraft.annotation.stance]} {agentSeatCode(annotationDraft.annotation.agentId)}</span><button type="button" aria-label="关闭批注编辑" onClick={() => setAnnotationDraft(null)}><X size={14} /></button></header>
                <blockquote>{annotationDraft.annotation.quote}</blockquote>
                <textarea
                  aria-label="批注内容"
                  autoFocus
                  placeholder="添加你的理由、判断或补充记录；也可以留空。"
                  value={annotationDraft.annotation.note}
                  onChange={(event) => setAnnotationDraft((current) => current ? { ...current, annotation: { ...current.annotation, note: event.target.value } } : current)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    void saveAnnotationDraft(false)
                  }}
                />
                <footer><span>Enter 保存，Shift+Enter 换行；不会调用 AI</span><button type="button" className="annotation-draft-delete" title="删除这条引用和批注，原始回答不变" onClick={() => void deleteCurrentAnnotationDraft()}><Trash2 size={13} />删除</button><button type="button" className="secondary-button" onClick={() => void saveAnnotationDraft(true)}><MessageSquareQuote size={14} />保存并加入对话框</button><button type="button" className="send-button" onClick={() => void saveAnnotationDraft(false)}><Check size={14} />保存</button></footer>
              </div>}
              {!!files.length && <div className="attachment-list">{files.map((file, index) => <span className="attachment-chip" key={`${file.name}-${index}`}><Paperclip size={13} /><span>{file.name}<small>{formatBytes(file.size)}</small></span><button type="button" aria-label={`移除 ${file.name}`} onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}><X size={13} /></button></span>)}</div>}
              {contextPreview && <div className="context-preview" aria-label="发送前上下文预览" title={contextPreview} hidden><ListTree size={12} /><span>{contextPreview}</span></div>}
              <div className={`composer ${listening ? 'listening' : ''}`}>
                {!!composerQuotes.length && <div className="composer-quote-list" aria-label="待发送引用">{composerQuotes.map((item) => <span className={`composer-quote ${item.stance}`} key={item.id} title={`${item.quote}${item.note ? `\n批注：${item.note}` : ''}`}><MessageSquareQuote size={13} /><span><strong>{QUOTE_STANCE_LABELS[item.stance]} {agentSeatCode(item.agentId)}</strong>{item.quote}{item.note && <small>批注：{item.note}</small>}</span><button type="button" aria-label={`移除对 ${AGENTS[item.agentId].model} 的引用`} onClick={() => setComposerQuotes((current) => current.filter((quote) => quote.id !== item.id))}><X size={13} /></button></span>)}</div>}
                {mentionQuery !== null && <div className="mention-menu" role="listbox" aria-label="选择回应席位">
                  {mentionOptions.length ? mentionOptions.map((option, index) => <button
                    type="button"
                    role="option"
                    aria-selected={index === mentionIndex}
                    className={index === mentionIndex ? 'active' : ''}
                    key={option.id}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setMentionIndex(index)}
                    onClick={() => selectMention(option.token)}
                  >
                    <img src={AGENT_ICONS[option.id]} alt="" />
                    <span><strong>{option.token}</strong><small>{option.description}</small></span>
                  </button>) : <span className="mention-empty">没有匹配的已入会席位</span>}
                  <span className="mention-hint">↑↓ 选择 · Enter 确认 · Esc 关闭</span>
                </div>}
                <textarea
                  ref={composerInputRef}
                  aria-label="向所选 AI 席位提问"
                  value={prompt}
                  disabled={working}
                  placeholder={composerQuotes.length
                    ? '针对引用内容输入你的回答、意见或追问…'
                    : `@指定席位，/投票表决，${sendShortcut === 'enter' ? 'Enter 发送，Shift+Enter 换行' : 'Ctrl / ⌘ + Enter 发送'}`}
                  onChange={(event) => {
                    setPrompt(event.target.value)
                    updateMention(event.target.value, event.target.selectionStart)
                  }}
                  onClick={(event) => updateMention(event.currentTarget.value, event.currentTarget.selectionStart)}
                  onBlur={() => window.setTimeout(() => setMentionQuery(null), 120)}
                  onKeyDown={(event) => {
                    if (mentionQuery !== null && event.key === 'Escape') {
                      event.preventDefault()
                      setMentionQuery(null)
                      return
                    }
                    if (mentionOptions.length && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(event.key)) {
                      event.preventDefault()
                      if (event.key === 'ArrowDown') setMentionIndex((mentionIndex + 1) % mentionOptions.length)
                      else if (event.key === 'ArrowUp') setMentionIndex((mentionIndex - 1 + mentionOptions.length) % mentionOptions.length)
                      else selectMention(mentionOptions[mentionIndex]?.token || mentionOptions[0].token)
                      return
                    }
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                      const shouldSend = sendShortcut === 'enter' ? !event.shiftKey : event.ctrlKey || event.metaKey
                      if (shouldSend) {
                        event.preventDefault()
                        void ask()
                      }
                    }
                  }}
                />
                <div className="composer-toolbar">
                  <div className="composer-tools">
                    <div className="mode-switcher composer-mode-switcher" aria-label="两种工作模式">
                      {WORK_MODES.map((stage) => {
                        const StageIcon = STAGE_ICONS[stage.id]
                        const count = activeTopic.rounds.filter((round) => normalizeDiscussionStage(round.stage) === stage.id).length
                        return <button type="button" key={stage.id} data-stage={stage.id} className={`mode-switch-button ${currentStage === stage.id ? 'active' : ''}`} aria-label={`切换到${stage.label}模式`} aria-pressed={currentStage === stage.id} title={stage.description} disabled={working} onClick={() => changeStage(stage.id as WorkMode)}>
                          <StageIcon size={14} /><strong>{stage.label}</strong><small>{count}</small>
                        </button>
                      })}
                    </div>
                  </div>
                  <div className="composer-actions">
                    <span className="selected-count">{activeTopic.selectedAgentIds.length} 席参与</span>
                    <button type="button" className={`icon-button mic-button ${listening ? 'active' : ''}`} title={listening ? '停止语音输入' : '语音输入'} onClick={toggleListening}>{listening ? <Square size={16} /> : <Mic size={18} />}</button>
                    <label className="icon-button composer-attachment-button" title="添加本地附件">
                      <Paperclip size={18} />
                      <input type="file" multiple aria-label="添加本地附件" accept=".txt,.md,.pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.csv,.json,.py,.ts,.js" onChange={(event) => {
                        const chosen = Array.from(event.target.files || [])
                        const oversized = chosen.find((file) => file.size > MAX_FILE_SIZE)
                        if (oversized) setNotice(`${oversized.name} 超过 8 MB，请选择较小的文件。`)
                        else setFiles((current) => [...current, ...chosen].slice(0, 3))
                        event.target.value = ''
                      }} />
                    </label>
                    {working ? <button type="button" className="send-button stop-round-button composer-send-button" aria-label="结束等待" title="结束等待" onClick={() => void cancelCurrentRound()}><Square size={16} /></button> : <button type="button" className="send-button composer-send-button" aria-label="发送" title="发送；输入 /投票表决 可选择问题" disabled={!prompt.trim()} onClick={() => void ask()}><Send size={17} /></button>}
                  </div>
                </div>
              </div>
            </div>
          </main>
        </div>}
      </div>

      {activeTopic && <TopicMinutesPanel
        topicId={activeTopic.id}
        topicTitle={activeTopic.title}
        minutes={activeTopic.minutes}
        open={minutesOpen}
        onOpenChange={setMinutesOpen}
        onSave={saveTopicMinutes}
        onVoteIssue={handleMinutesIssueVote}
        seatSides={activeTopic.seatSides}
        showSides={currentStage === 'debate'}
        busy={working}
      />}

      <Dialog open={voteIssuePickerOpen && !!activeTopic} onOpenChange={setVoteIssuePickerOpen}>
        <DialogContent className="aibs-dialog vote-issue-dialog">
          <DialogHeader><DialogTitle>选择表决问题</DialogTitle><DialogDescription>投票是针对单个问题执行的动作，不会切换当前的独立 / 共享上下文模式。也可输入“/投票表决 Q2”直接选择。</DialogDescription></DialogHeader>
          <div className="vote-issue-picker">
            {activeTopic?.minutes?.issues.length ? activeTopic.minutes.issues.map((issue, index) => {
              const action = issue.voteRoundId ? '查看投票与裁决' : '发起投票'
              const status = issue.status === 'decided' ? '已裁决' : issue.status === 'pending-verdict' ? '待裁决' : issue.status === 'pending-vote' ? '待投票' : '待论证'
              return <button type="button" className="vote-issue-choice" key={issue.id} aria-label={`Q${index + 1} ${issue.title} ${action}`} disabled={working} onClick={() => void handleMinutesIssueVote(issue.id)}>
                <span className="vote-issue-number">Q{index + 1}</span>
                <span className="vote-issue-copy"><strong>{issue.title || '未命名问题'}</strong><small>{issue.sourceLabel} · {status}</small></span>
                <Gavel size={15} />
              </button>
            }) : <div className="minutes-empty">还没有问题。请先让记录人整理“待裁决：……”问题，或在会议纪要中手动添加。</div>}
          </div>
          <DialogFooter><button type="button" className="secondary-button" onClick={() => { setVoteIssuePickerOpen(false); openTopicMinutes() }}><BookOpenText size={14} />管理问题列表</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!renameTarget} onOpenChange={(open) => { if (!open) setRenameTarget(null) }}>
        <DialogContent className="aibs-dialog">
          <DialogHeader><DialogTitle>重命名{renameTarget?.kind === 'topic' ? '话题' : '项目'}</DialogTitle><DialogDescription>修改后立即保存到本地，不会影响已有讨论记录。</DialogDescription></DialogHeader>
          <input className="project-name-input" aria-label={renameTarget?.kind === 'topic' ? '话题新名称' : '项目新名称'} autoFocus maxLength={80} value={renameValue} onChange={(event) => setRenameValue(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void saveRename() }} />
          <DialogFooter><button type="button" className="send-button" disabled={!renameValue.trim() || working} onClick={() => void saveRename()}><Check size={16} />保存名称</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={newTopicOpen} onOpenChange={setNewTopicOpen}>
        <DialogContent className={`aibs-dialog ${topicProjectId === '__new__' ? 'project-template-dialog' : ''}`}>
          <DialogHeader><DialogTitle>新建话题</DialogTitle><DialogDescription>标题可填可不填；新建项目时可选择成果模板，让后续讨论围绕同一目录演进。</DialogDescription></DialogHeader>
          <div className="topic-project-fields">
            <label htmlFor="topic-title">话题标题（可选）</label>
            <input id="topic-title" className="project-name-input" aria-label="新话题标题" autoFocus maxLength={80} placeholder="留空则由首轮问题自动命名" value={topicTitle} onChange={(event) => setTopicTitle(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void createTopicFromDialog() }} />
            <label htmlFor="topic-project">所属项目</label>
            <select id="topic-project" aria-label="话题所属项目" value={topicProjectId} onChange={(event) => setTopicProjectId(event.target.value)}>
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              <option value="__new__">＋ 新建项目</option>
            </select>
            {topicProjectId === '__new__' && <div className="new-project-template-fields">
              <input className="project-name-input" aria-label="新话题的项目名称" placeholder="填写新项目名称" value={topicProjectName} onChange={(event) => setTopicProjectName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void createTopicFromDialog() }} />
              <div className="template-select-row">
                <label>项目类型<select aria-label="新项目模板" value={topicTemplateId} onChange={(event) => setTopicTemplateId(event.target.value)}>
                  <optgroup label="预设场景">{PRESET_PROJECT_TEMPLATES.map((template) => <option value={template.id} key={template.id}>{template.name}</option>)}</optgroup>
                  {!!customTemplates.length && <optgroup label="自定义模板">{customTemplates.map((template) => <option value={template.id} key={template.id}>{template.name}</option>)}</optgroup>}
                </select></label>
                <button type="button" className="template-manage-link" onClick={() => setTemplateManagerOpen(true)}><LayoutTemplate size={15} />管理模板</button>
              </div>
              <div className="project-template-preview">
                <span><ProjectTemplateIcon name={selectedTopicTemplate.icon} size={20} /></span>
                <div><strong>{selectedTopicTemplate.name}</strong><p>{selectedTopicTemplate.summary}</p><small>首选成果：{selectedTopicTemplate.outputFormats.map((format) => OUTPUT_FORMAT_LABELS[format]).join(' / ')}</small><small>席位角色：{Object.entries(selectedTopicTemplate.seatRoles || {}).filter(([, role]) => role).map(([seat, role]) => `${seat}·${role}`).join('，') || '不限定'}</small></div>
              </div>
              <pre className="project-template-outline" aria-label="模板目录预览">{selectedTopicTemplate.outline}</pre>
            </div>}
          </div>
          <DialogFooter><button type="button" className="send-button" disabled={working || !topicProjectId || (topicProjectId === '__new__' && !topicProjectName.trim())} onClick={() => void createTopicFromDialog()}><Plus size={16} />创建话题</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <ProjectTemplateManager open={templateManagerOpen} onOpenChange={setTemplateManagerOpen} templates={projectTemplates} onSave={saveCustomProjectTemplate} onDelete={deleteCustomProjectTemplate} />

      <Dialog open={seatConfigOpen} onOpenChange={setSeatConfigOpen}>
        <DialogContent className="aibs-dialog seat-nickname-dialog">
          <DialogHeader><DialogTitle>席位设置</DialogTitle><DialogDescription>A/B/C 是固定席位；昵称、角色和红蓝方绑定席位。正文使用 `A·昵称` 引用，更换当前 AI 后仍保留席位职责与历史记录。</DialogDescription></DialogHeader>
          <div className="seat-nickname-list seat-config-list">
            {Object.keys(seatAgentDrafts).sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0)).map((code) => <div className="seat-nickname-field seat-config-row" key={code}>
              <span className="seat-config-code"><strong>席位 {code}</strong><small>{seatAgentDrafts[code] ? AGENTS[seatAgentDrafts[code]].model : ''}</small></span>
              <select aria-label={`席位 ${code} 的当前 AI`} value={seatAgentDrafts[code]} onChange={(event) => setSeatAgentDrafts((current) => ({ ...current, [code]: event.target.value as AgentId }))}>
                {PRESET_AGENTS.map((id) => <option key={id} value={id} disabled={Object.entries(seatAgentDrafts).some(([otherCode, agentId]) => otherCode !== code && agentId === id)}>{AGENTS[id].model}</option>)}
              </select>
              <input aria-label={`席位 ${code} 的昵称`} maxLength={12} value={seatNicknameDrafts[code] || ''} placeholder="昵称，如：老弟" onChange={(event) => setSeatNicknameDrafts((current) => ({ ...current, [code]: event.target.value }))} />
              <input aria-label={`席位 ${code} 的角色`} maxLength={20} value={seatRoleDrafts[code] || ''} placeholder="可选：质疑者、取证者、风控…" onChange={(event) => setSeatRoleDrafts((current) => ({ ...current, [code]: event.target.value }))} />
              <select className={`seat-side-select ${seatSideDrafts[code] || 'red'}`} aria-label={`席位 ${code} 的辩论阵营`} value={seatSideDrafts[code] || 'red'} onChange={(event) => setSeatSideDrafts((current) => ({ ...current, [code]: event.target.value as DebateSide }))}><option value="red">红方</option><option value="blue">蓝方</option></select>
              <label className="seat-recorder-choice"><input type="radio" name="meeting-recorder" aria-label={`指定席位 ${code} 为记录人`} checked={recorderDraft === code} onChange={() => setRecorderDraft(code)} /><span>记录人</span></label>
            </div>)}
          </div>
          <DialogFooter><button type="button" className="send-button" disabled={working} onClick={saveSeatConfig}><Check size={16} />保存席位设置</button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="aibs-dialog">
          <DialogHeader><DialogTitle>工作台设置</DialogTitle><DialogDescription>项目、话题、两种工作模式的讨论和投票记录保存在当前浏览器的 IndexedDB 中，不会自动上传。</DialogDescription></DialogHeader>
          <div className="settings-shortcut"><label htmlFor="send-shortcut">发送快捷键</label><select id="send-shortcut" aria-label="发送快捷键" value={sendShortcut} onChange={(event) => { const value = event.target.value as 'enter' | 'ctrl-enter'; setSendShortcut(value); localStorage.setItem('aibs-send-shortcut', value) }}><option value="enter">Enter 发送，Shift+Enter 换行</option><option value="ctrl-enter">Ctrl / ⌘ + Enter 发送</option></select></div>
          <div className="settings-storage"><HardDrive size={20} /><div><strong>本地研究数据</strong><span>{projects.length} 个项目，{topics.length} 个话题，{topics.reduce((sum, topic) => sum + topic.rounds.length, 0)} 轮讨论</span></div></div>
          <DialogFooter className="settings-actions">
            <button type="button" className="danger-button" onClick={() => void resetWorkspace()}><Trash2 size={16} />清空项目与话题</button>
            <button type="button" className="secondary-button" onClick={() => void exportTopics()}><Download size={16} />导出备份</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
