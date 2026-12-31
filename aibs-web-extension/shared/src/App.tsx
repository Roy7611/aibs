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
  Copy,
  CornerUpLeft,
  Download,
  ExternalLink,
  FileText,
  Folder,
  FolderOpen,
  Gavel,
  GitBranch,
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
  Puzzle,
  RotateCcw,
  Scale,
  Send,
  Settings,
  Square,
  SquarePen,
  Sun,
  Trash2,
  UsersRound,
  X,
} from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { appendDiscussionEvents, clearProjects, clearTopics, listAllDiscussionEvents, listCustomTemplates, listDiscussionEvents, listProjects, listTopics, putCustomTemplate, putProject, putTopic, removeCustomTemplate, removeDiscussionEvent, removeProject as removeProjectRecord, removeRoundEvents, removeTopic, syncRoundEvents } from '@/lib/db'
import { sortProjects } from '@/lib/projects'
import { fileToPayload, isExtension, sendExtensionMessage } from '@/lib/extension'
import { loadWebProviderConfigs, markdownToHtml, requestWebAnswer, runWebDiscussion, type WebProviderConfig, type WebProviderConfigs } from '@/lib/webAI'
import { seatAvailabilityFor, useSeatAvailability } from '@/lib/seatAvailability'
import { buildContextPackets, buildDebateModerationPrompt, buildRoundComparisonPrompt, createRoundEventDrafts, formatQuotedQuestion, normalizeDiscussionEvents, normalizeDiscussionStage, QUOTE_STANCE_LABELS, recorderAgentId, resolveMentionedAgents, seatCodeAt, seatCodeForAgent, seatNickname, seatRole, seatSide, snapshotSeatCodes, snapshotSeatSides, VERDICT_DECISION_LABELS } from '@/lib/discussion'
import { sanitizeAnswerHtml, applyMinutesIssueAnchors, type SeatTagDisplay } from '@/lib/answerHtml'
import { collectTopicMinutes, patchTopicMinutesIssue } from '@/lib/minutes'
import { RoundComparison } from '@/components/RoundComparison'
import { AnswerSupplementView } from '@/components/AnswerSupplement'
import { ComposerAttachmentList } from '@/components/ComposerAttachmentList'
import { TextSelectionToolbar } from '@/components/TextSelectionToolbar'
import { useTextSelection, type AnswerSelection, type QuoteToolAction } from '@/lib/textSelection'
import { VoteBoard } from '@/components/VoteBoard'
import { TopicMinutesPanel } from '@/components/TopicMinutesPanel'
import { TopicIssuesPanel } from '@/components/TopicIssuesPanel'
import { InlineIssueVerdict } from '@/components/InlineIssueVerdict'
import { ProjectTemplateManager } from '@/components/ProjectTemplateManager'
import { ProjectTemplateIcon } from '@/components/ProjectTemplateIcon'
import { PluginInstallGuide } from '@/components/PluginInstallGuide'
import { EXTENSION_NAME } from '@/lib/extensionDistribution'
import { DEFAULT_PROJECT_TEMPLATE_ID, OUTPUT_FORMAT_LABELS, PRESET_PROJECT_TEMPLATES, projectTemplateById } from '@/lib/templates'
import type { AgentDefinition, AgentId, Answer, AnswerSupplement, AnswerSupplementKind, ContextBrief, ContextPacket, DebateSide, DiscussionEvent, DiscussionStage, ExtensionResult, MinutesIssue, Project, ProjectTemplate, QuoteAnnotation, Round, Synthesis, Topic, TopicMinutes, UserVerdict } from '@/types'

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
const AGENT_URLS: Record<AgentId, string> = {
  deepseek: 'https://chat.deepseek.com/',
  kimi: 'https://www.kimi.com/',
  doubao: 'https://www.doubao.com/chat/',
  qwen: 'https://www.qianwen.com/chat',
  yuanbao: 'https://yuanbao.tencent.com/',
  chatgpt: 'https://chatgpt.com/',
  claude: 'https://claude.ai/new',
  google: 'https://www.google.com/search?udm=50',
  gemini: 'https://gemini.google.com/app',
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
const MAX_ATTACHMENTS = 3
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

async function runExtensionDiscussion(
  topicId: string,
  payload: Record<string, unknown>,
  options: { type?: 'AIBS_ASK' | 'AIBS_SYNTHESIZE'; onActive?: (round: Round) => void } = {},
): Promise<ExtensionResult> {
  const started = await sendExtensionMessage(options.type || 'AIBS_ASK', { topicId, ...payload })
  if (!started.ok || !started.roundId) return started
  const deadline = Date.now() + 10 * 60 * 1000
  let missingSince = 0
  while (Date.now() < deadline) {
    const state = await sendExtensionMessage('AIBS_GET_STATE', { topicId })
    if (!state.ok) return state
    const activeRound = state.session?.activeRound
    if (activeRound?.id === started.roundId) options.onActive?.(activeRound)
    const round = state.session?.rounds.find((item) => item.id === started.roundId)
    if (round) {
      return {
        ok: Object.values(round.answers).every((answer) => answer?.status === 'done'),
        round,
      }
    }
    if (activeRound) {
      missingSince = 0
    } else {
      missingSince ||= Date.now()
      if (Date.now() - missingSince > 10000) return { ok: false, error: '本轮讨论状态丢失，请检查本地记录。' }
    }
    await new Promise((resolve) => setTimeout(resolve, 350))
  }
  return { ok: false, error: '等待网页回答超时，请重试或使用网页补答。' }
}

async function requestSeatAnswer(topicId: string, agentId: AgentId, prompt: string, config: WebProviderConfig): Promise<Answer> {
  if (!isExtension) return requestWebAnswer({ config, prompt })
  const result = await runExtensionDiscussion(topicId, { prompt, agentIds: [agentId] })
  return result.round?.answers[agentId] || {
    ...emptyAnswer('error'),
    error: result.error || `${AGENTS[agentId].model} 没有返回有效回答。`,
  }
}

const SUPPLEMENT_ACTIONS: Record<AnswerSupplementKind, { label: string; instruction: string }> = {
  followup: { label: '追问', instruction: '请进一步展开这部分观点，补充关键推理、实施步骤和边界条件，不要简单重复原回答。' },
  explain: { label: '解释', instruction: '请用更清晰、易懂的方式解释这部分内容，说明关键概念、因果关系和必要例子，不要扩展到无关主题。' },
  verify: { label: '求证', instruction: '请搜索并核验这部分内容。优先使用可靠的一手来源，给出可点击出处和来源日期，说明证据支持或反驳了什么，并按【事实】【推断】【猜测】区分结论；无法联网或无法核实时必须明确说明。' },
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

function createProject(name = '未命名项目', template: ProjectTemplate = PRESET_PROJECT_TEMPLATES.at(-1)!): Project {
  const now = new Date().toISOString()
  return { id: `project-${crypto.randomUUID()}`, name, template: { ...template, outputFormats: [...template.outputFormats], seatRoles: { ...(template.seatRoles || {}) } }, createdAt: now, updatedAt: now }
}

function defaultSeatNicknames(seatOrder: AgentId[]): Record<string, string> {
  return Object.fromEntries(seatOrder.map((id, index) => [seatCodeAt(index), DEFAULT_AGENT_NICKNAMES[id] || AGENTS[id].model]))
}

function createTopic(projectId: string, id = `topic-${crypto.randomUUID()}`, title = '新话题', projectTemplate?: ProjectTemplate): Topic {
  const now = new Date().toISOString()
  return { id, projectId, title, createdAt: now, updatedAt: now, rounds: [], selectedAgentIds: DEFAULT_AGENTS, seatOrder: DEFAULT_AGENTS, seatRoles: { ...(projectTemplate?.seatRoles || {}) }, seatNicknames: defaultSeatNicknames(DEFAULT_AGENTS), seatSides: {}, recorderSeat: 'A', activeStage: 'think', moderatorEnabled: true, deliveries: {} }
}

function arrangeTopicTree(topics: Topic[]): Array<{ topic: Topic; depth: number }> {
  const ids = new Set(topics.map((topic) => topic.id))
  const children = new Map<string, Topic[]>()
  const roots: Topic[] = []
  for (const topic of topics) {
    if (topic.parentTopicId && ids.has(topic.parentTopicId)) {
      const siblings = children.get(topic.parentTopicId) || []
      siblings.push(topic)
      children.set(topic.parentTopicId, siblings)
    } else {
      roots.push(topic)
    }
  }
  const ordered: Array<{ topic: Topic; depth: number }> = []
  const visited = new Set<string>()
  const visit = (topic: Topic, depth: number) => {
    if (visited.has(topic.id)) return
    visited.add(topic.id)
    ordered.push({ topic, depth })
    for (const child of children.get(topic.id) || []) visit(child, depth + 1)
  }
  roots.forEach((topic) => visit(topic, 0))
  // 异常数据若形成循环，也不能让话题从侧栏消失。
  topics.forEach((topic) => visit(topic, 0))
  return ordered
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
  const seatSides = Object.fromEntries(seatOrder.flatMap((_, index) => {
    const code = seatCodeAt(index)
    const side = topic.seatSides?.[code]
    return side === 'red' || side === 'blue' ? [[code, side] as const] : []
  })) as Record<string, DebateSide>
  const roundSeatSides = Object.fromEntries(seatOrder.flatMap((id) => {
    const side = seatSides[seatCodes[id]]
    return side ? [[id, side] as const] : []
  })) as Partial<Record<AgentId, DebateSide>>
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

function sanitizeIssueHtml(html: string, text: string, annotations: QuoteAnnotation[], seatDisplay: SeatTagDisplay, issues: MinutesIssue[]): string {
  const template = document.createElement('template')
  template.innerHTML = sanitizeAnswerHtml(html, text, annotations, seatDisplay)
  applyMinutesIssueAnchors(template.content, issues)
  return template.innerHTML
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

function AnswerCard({ roundId, agentId, seatCode, nickname, role, side, seatDisplay, answer, annotations, highlightAnnotations, issues, collapsed, reading, retryDisabled, supplementRunning, manualCapturePending, onOpen, onCaptureManual, onCopy, onOpenIssue, onToolAction, onEditAnnotation, onDeleteAnnotation, onQuoteAnnotation, onToggleCollapsed, onToggleRead, onSkip, onRetry, onRetrySupplement, onDelete }: {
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
  issues: MinutesIssue[]
  collapsed: boolean
  reading: boolean
  retryDisabled: boolean
  supplementRunning: boolean
  manualCapturePending: boolean
  onOpen: (agentId: AgentId) => void
  onCaptureManual: () => void
  onCopy: (text: string) => void
  onOpenIssue: (issueId: string, anchor: HTMLElement) => void
  onToolAction: (action: QuoteToolAction, selection: AnswerSelection) => void
  onEditAnnotation: (annotation: QuoteAnnotation) => void
  onDeleteAnnotation: (annotation: QuoteAnnotation) => void
  onQuoteAnnotation: (annotation: QuoteAnnotation) => void
  onToggleCollapsed: () => void
  onToggleRead: () => void
  onSkip: (agentId: AgentId) => void
  onRetry: () => void
  onRetrySupplement: (supplement: AnswerSupplement) => void
  onDelete: () => void
}) {
  const agent = AGENTS[agentId]
  const attachments = answerAttachments(answer.html)
  const originalHighlightAnnotations = highlightAnnotations.filter((item) => !item.supplementId)
  const originalIssues = issues.filter((issue) => !issue.annotationId || originalHighlightAnnotations.some((item) => item.id === issue.annotationId))
  const highlightSignature = JSON.stringify(originalHighlightAnnotations)
  const issueSignature = JSON.stringify(originalIssues)
  const seatDisplaySignature = JSON.stringify(seatDisplay)
  const html = useMemo(
    () => sanitizeIssueHtml(answer.html, answer.text, originalHighlightAnnotations, seatDisplay, originalIssues),
    // 选中文字只弹出工具条，不能重建回答 DOM，否则浏览器选区会被清空。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [answer.html, answer.text, highlightSignature, issueSignature, seatDisplaySignature],
  )
  const phase = answer.status === 'idle'
    ? 'connecting'
    : answer.status === 'running'
      ? answer.phase || (answer.text ? 'streaming' : 'thinking')
      : undefined
  const status = answer.status === 'done'
    ? answer.capturedFromWeb ? isExtension ? '网页补答' : '手动录入' : '已完成'
    : answer.status === 'error'
      ? ''
      : phase === 'connecting'
        ? '连接中'
        : phase === 'streaming'
          ? '回答中'
          : '思考中'
  const waitingText = phase === 'connecting' ? '正在连接 AI 网页…' : phase === 'streaming' ? '正在接收回答…' : '正在思考，等待首个回答…'
  const [annotationsExpanded, setAnnotationsExpanded] = useState(true)
  const [supplementsExpanded, setSupplementsExpanded] = useState(true)
  const { contentRef, selection, selectionMouseDownRef, choose } = useTextSelection('answer', onToolAction)

  function toggleCollapsed() {
    onToggleCollapsed()
    if (!collapsed) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => document.getElementById(`${roundId}-${agentId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
      })
    }
  }

  function locateSource(annotation: QuoteAnnotation) {
    const card = document.getElementById(`${roundId}-${agentId}`)
    const sourceRoot = annotation.source === 'comparison'
      ? document.getElementById(roundId)?.querySelector('.round-comparison')
      : card
    const target = sourceRoot?.querySelector<HTMLElement>(`[data-annotation-id="${annotation.id}"]`)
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
      <TextSelectionToolbar selection={selection} onChoose={choose} />
      {html ? <div
        className={`answer-content ${phase === 'streaming' ? 'streaming' : ''}`}
        ref={contentRef}
        onMouseDown={(event) => { selectionMouseDownRef.current = event.button === 0 }}
        onClick={(event) => {
          const issueAnchor = (event.target as HTMLElement).closest<HTMLElement>('[data-minutes-issue]')
          if (issueAnchor?.dataset.minutesIssue) {
            onOpenIssue(issueAnchor.dataset.minutesIssue, issueAnchor)
            return
          }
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
      {!!answer.supplements?.length && <section className={`answer-supplements ${supplementsExpanded ? '' : 'collapsed'}`} aria-label="单席连续补充">
        <button type="button" className="annotations-toggle supplements-toggle" aria-label={supplementsExpanded ? '收起单席补充' : '展开单席补充'} aria-expanded={supplementsExpanded} onClick={() => setSupplementsExpanded((current) => !current)}>
          {supplementsExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}<span>单席补充</span><small>{answer.supplements.length} 条</small>
        </button>
        {supplementsExpanded && <div className="answer-supplement-list">
          {answer.supplements.map((supplement) => <AnswerSupplementView
            key={supplement.id}
            supplement={supplement}
            seatDisplay={seatDisplay}
            highlightAnnotations={highlightAnnotations.filter((item) => item.supplementId === supplement.id)}
            issues={issues.filter((issue) => issue.annotationId && highlightAnnotations.some((item) => item.id === issue.annotationId && item.supplementId === supplement.id))}
            running={supplementRunning}
            onToolAction={onToolAction}
            onOpenIssue={onOpenIssue}
            onEditAnnotation={onEditAnnotation}
            onCopy={onCopy}
            onRetry={() => onRetrySupplement(supplement)}
          />)}
        </div>}
      </section>}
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
        {answer.status === 'error' && <button
          type="button"
          className="manual-capture-button"
          aria-label={isExtension ? `网页补答 ${agent.model}` : `录入回答 ${agent.model}`}
          title={isExtension ? `打开 ${agent.model} 原网页继续对话，新回答会自动抓回` : `粘贴 ${agent.model} 在原网页或其他工具中的真实回答`}
          onClick={onCaptureManual}
        >
          {isExtension
            ? manualCapturePending ? <><LoaderCircle size={14} className="spin" />等待补答</> : <><ExternalLink size={14} />网页补答</>
            : <><SquarePen size={14} />录入回答</>}
        </button>}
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
  const [notice, setNoticeState] = useState('')
  const [noticeAgentIds, setNoticeAgentIds] = useState<AgentId[]>([])
  function setNotice(text: string, agentIds: AgentId[] = []) {
    setNoticeState(text)
    setNoticeAgentIds(text ? agentIds : [])
  }
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [pluginGuideOpen, setPluginGuideOpen] = useState(() => !isExtension && localStorage.getItem('aibs-plugin-guide-dismissed-v1') !== '1')
  const [providerConfigs] = useState<WebProviderConfigs>(loadWebProviderConfigs)
  const [onboardingAgentId, setOnboardingAgentId] = useState<AgentId | null>(null)
  const { helperConnected, helperStatuses, manualReady, confirmManually } = useSeatAvailability()
  const [manualAnswerDraft, setManualAnswerDraft] = useState<{ roundId: string; agentId: AgentId; prompt: string; text: string } | null>(null)
  const [manualCaptureKeys, setManualCaptureKeys] = useState<string[]>([])
  const [minutesOpen, setMinutesOpen] = useState(false)
  const [issuesOpen, setIssuesOpen] = useState(false)
  const [activeIssueVerdict, setActiveIssueVerdict] = useState<{ issueId: string; top: number; left: number } | null>(null)
  const [voteIssuePickerOpen, setVoteIssuePickerOpen] = useState(false)
  const [seatConfigOpen, setSeatConfigOpen] = useState(false)
  const [seatRoleDrafts, setSeatRoleDrafts] = useState<Record<string, string>>({})
  const [seatNicknameDrafts, setSeatNicknameDrafts] = useState<Record<string, string>>({})
  const [seatSideDrafts, setSeatSideDrafts] = useState<Record<string, DebateSide | ''>>({})
  const [seatAgentDrafts, setSeatAgentDrafts] = useState<Record<string, AgentId>>({})
  const [recorderDraft, setRecorderDraft] = useState('A')
  const [sendShortcut, setSendShortcut] = useState<'enter' | 'ctrl-enter'>(() => localStorage.getItem('aibs-send-shortcut') === 'ctrl-enter' ? 'ctrl-enter' : 'enter')
  const [sending, setSending] = useState(false)
  const [retryingKey, setRetryingKey] = useState('')
  const [deepeningKeys, setDeepeningKeys] = useState<string[]>([])
  const [moderatingRoundIds, setModeratingRoundIds] = useState<string[]>([])
  const [comparingRoundIds, setComparingRoundIds] = useState<string[]>([])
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
  const comparisonPendingJobsRef = useRef(new Set<string>())
  const activeRoundIdRef = useRef('')
  const requestControllersRef = useRef(new Map<string, AbortController>())
  const composerInputRef = useRef<HTMLTextAreaElement>(null)
  const conversationAreaRef = useRef<HTMLElement>(null)
  const composerZoneRef = useRef<HTMLDivElement>(null)
  const mentionStartRef = useRef(0)
  const issueCursorRef = useRef('')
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
  const topicIssues = activeTopic?.minutes?.issues || []
  const pendingIssueCount = topicIssues.filter((issue) => issue.status !== 'decided').length
  const issueNumbers = Object.fromEntries(topicIssues.map((issue, index) => [issue.id, index + 1]))
  const issueSeatOptions = activeTopic ? (activeTopic.seatOrder || activeTopic.selectedAgentIds).map((id) => {
    const code = seatCodeForAgent(activeTopic, id)
    return { code, label: seatNickname(activeTopic, code) || code }
  }) : []
  const activeIssue = topicIssues.find((issue) => issue.id === activeIssueVerdict?.issueId)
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
    const handleIssueShortcut = (event: KeyboardEvent) => {
      if (event.key !== 'F3' || event.ctrlKey || event.metaKey || event.altKey) return
      event.preventDefault()
      if (settingsOpen || newTopicOpen || renameTarget || templateManagerOpen || seatConfigOpen) return
      navigateIssue(event.shiftKey ? -1 : 1)
    }
    window.addEventListener('keydown', handleIssueShortcut)
    return () => window.removeEventListener('keydown', handleIssueShortcut)
  }, [activeTopic?.id, settingsOpen, newTopicOpen, renameTarget, templateManagerOpen, seatConfigOpen])

  useEffect(() => {
    issueCursorRef.current = ''
    setIssuesOpen(false)
    setMinutesOpen(false)
    setActiveIssueVerdict(null)
  }, [activeTopic?.id])

  useEffect(() => {
    if (!activeIssueVerdict) return
    const closeOnOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement
      if (!target.closest('.inline-issue-verdict, [data-minutes-issue]')) setActiveIssueVerdict(null)
    }
    const closeOnScroll = () => setActiveIssueVerdict(null)
    document.addEventListener('mousedown', closeOnOutside)
    window.addEventListener('scroll', closeOnScroll, true)
    return () => {
      document.removeEventListener('mousedown', closeOnOutside)
      window.removeEventListener('scroll', closeOnScroll, true)
    }
  }, [activeIssueVerdict?.issueId])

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

  useEffect(() => {
    if (!isExtension) return
    const listener = (message: { type?: string; topicId?: string; clientRoundId?: string; agentId?: AgentId; answer?: Answer; error?: string }) => {
      const key = `${message.clientRoundId || ''}:${message.agentId || ''}`
      if (message.type === 'AIBS_MANUAL_CAPTURE_FAILED') {
        setManualCaptureKeys((current) => current.filter((item) => item !== key))
        if (message.error) setNotice(message.error)
        return
      }
      if (message.type !== 'AIBS_MANUAL_CAPTURED' || !message.topicId || !message.clientRoundId || !message.agentId || !message.answer) return
      const { topicId, clientRoundId, agentId, answer: capturedAnswer } = message
      void (async () => {
        const source = topicsRef.current.find((topic) => topic.id === topicId)
        const sourceRound = source?.rounds.find((round) => round.id === clientRoundId)
        if (!source || !sourceRound) return
        const draftRound = { ...sourceRound, answers: { ...sourceRound.answers, [agentId]: capturedAnswer } }
        const answerDraft = createRoundEventDrafts(source, draftRound, source.contextBrief?.version || 0, capturedAnswer.capturedAt)
          .find((event) => event.id === `${clientRoundId}:${agentId}`)
        const events = await appendDiscussionEvents(topicId, answerDraft ? [answerDraft] : [])
        if (activeTopicId === topicId) setDiscussionEvents(events)
        const latest = topicsRef.current.find((topic) => topic.id === topicId)
        const latestRound = latest?.rounds.find((round) => round.id === clientRoundId)
        if (!latest || !latestRound) return
        const nextRound = { ...latestRound, answers: { ...latestRound.answers, [agentId]: capturedAnswer } }
        const deliveries = { ...latest.deliveries }
        const currentUserEvent = events.find((event) => event.id === `${clientRoundId}:user`)
        if (currentUserEvent) deliveries[agentId] = {
          ...deliveries[agentId],
          briefVersion: latest.contextBrief?.version || 0,
          lastEventSeq: currentUserEvent.seq,
          mode: normalizeDiscussionStage(nextRound.stage),
          updatedAt: capturedAnswer.capturedAt || new Date().toISOString(),
        }
        commitTopic({ ...latest, deliveries, rounds: latest.rounds.map((round) => round.id === clientRoundId ? nextRound : round) })
        setManualCaptureKeys((current) => current.filter((item) => item !== key))
        setNotice(`${AGENTS[agentId].model} 的网页补答已抓回原席位，并纳入后续讨论上下文。`)
      })().catch((error) => {
        setManualCaptureKeys((current) => current.filter((item) => item !== key))
        setNotice(error instanceof Error ? error.message : '网页补答已读到，但保存失败，请重试。')
      })
    }
    chrome.runtime.onMessage.addListener(listener)
    return () => chrome.runtime.onMessage.removeListener(listener)
  }, [activeTopicId, commitTopic])

  function openTopicMinutes() {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!source) return
    commitTopic(source)
    setIssuesOpen(false)
    setActiveIssueVerdict(null)
    setMinutesOpen(true)
  }

  function openTopicIssues() {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!source) return
    commitTopic(source)
    setMinutesOpen(false)
    setActiveIssueVerdict(null)
    setIssuesOpen(true)
  }

  function openIssueVerdict(issueId: string, anchor?: HTMLElement) {
    const rect = anchor?.getBoundingClientRect()
    const width = Math.min(400, window.innerWidth - 24)
    const left = rect ? Math.max(12, Math.min(window.innerWidth - width - 12, rect.left)) : Math.max(12, window.innerWidth - width - 24)
    const below = rect ? rect.bottom + 10 : 90
    const top = below + 420 <= window.innerHeight ? below : Math.max(12, (rect?.top || 510) - 430)
    issueCursorRef.current = issueId
    setActiveIssueVerdict({ issueId, top, left })
  }

  function locateIssue(issueId: string) {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    const issue = source?.minutes?.issues.find((item) => item.id === issueId)
    if (!source || !issue) return
    issueCursorRef.current = issueId
    setIssuesOpen(false)
    setMinutesOpen(false)
    setVoteIssuePickerOpen(false)
    setActiveIssueVerdict(null)
    window.setTimeout(() => {
      const escapedId = CSS.escape(issueId)
      const candidates = [...document.querySelectorAll<HTMLElement>(`[data-minutes-issue="${escapedId}"]`)].filter((element) => element.getClientRects().length > 0)
      const target = candidates.find((element) => element.tagName === 'BUTTON') || candidates[0]
      const issueNumber = source.minutes?.issues.findIndex((item) => item.id === issueId) || 0
      if (!target) {
        if (issue.roundId) scrollToSection(issue.roundId)
        openIssueVerdict(issueId)
        setNotice(`Q${issueNumber + 1} 未找到可定位的原文，但你仍可在这里直接裁决。`)
        return
      }
      target.scrollIntoView({ behavior: 'instant', block: 'center' })
      target.classList.add('source-located')
      window.setTimeout(() => target.classList.remove('source-located'), 1600)
      requestAnimationFrame(() => {
        openIssueVerdict(issueId, target)
        setNotice(`Q${issueNumber + 1} · ${issue.title}`)
      })
    }, 80)
  }

  function navigateIssue(direction: 1 | -1) {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    const issues = source?.minutes?.issues.filter((issue) => issue.title.trim()) || []
    if (!issues.some((issue) => issue.status !== 'decided')) {
      setNotice(issues.length ? '所有问题都已裁决。' : '还没有待裁决问题。')
      return
    }
    const currentIndex = issues.findIndex((issue) => issue.id === issueCursorRef.current)
    let index = currentIndex < 0 ? (direction === 1 ? 0 : issues.length - 1) : currentIndex
    if (currentIndex >= 0) {
      for (let step = 0; step < issues.length; step += 1) {
        index = (index + direction + issues.length) % issues.length
        if (issues[index].status !== 'decided') break
      }
    }
    if (issues[index].status === 'decided') {
      index = issues.findIndex((issue) => issue.status !== 'decided')
    }
    locateIssue(issues[index].id)
  }

  async function saveTopicMinutes(minutes: TopicMinutes, successNotice = '会议纪要已保存到当前议题的本地记录。') {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!source) throw new Error('当前议题不存在，无法保存会议纪要。')
    const collectedMinutes = collectTopicMinutes({ ...source, minutes })
    const updated: Topic = { ...source, minutes: collectedMinutes, updatedAt: new Date().toISOString() }
    await putTopic(updated)
    topicsRef.current = topicsRef.current.map((topic) => topic.id === updated.id ? updated : topic)
    setTopics((current) => current.map((topic) => topic.id === updated.id ? updated : topic))
    setNotice(successNotice)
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
            }
          }
          await putTopic(topic)
          stored = [topic]
        }
        stored = await Promise.all(stored.map(async (topic) => {
          const contextBrief = topic.contextBrief
          const migrated = { ...topic, contextBrief }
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

  function addComposerFiles(chosen: File[]) {
    if (!chosen.length) return
    const oversized = chosen.filter((file) => file.size > MAX_FILE_SIZE)
    const valid = chosen.filter((file) => file.size <= MAX_FILE_SIZE)
    const capacity = Math.max(0, MAX_ATTACHMENTS - files.length)
    const accepted = valid.slice(0, capacity)
    const overflow = valid.length - accepted.length
    if (accepted.length) setFiles((current) => [...current, ...accepted].slice(0, MAX_ATTACHMENTS))
    const messages: string[] = []
    if (oversized.length) messages.push(`${oversized.map((file) => file.name).join('、')} 超过 8 MB，未添加。`)
    if (overflow > 0) messages.push(`最多添加 ${MAX_ATTACHMENTS} 个附件，超出的 ${overflow} 个未添加。`)
    if (messages.length) setNotice(messages.join(' '))
  }

  function handleComposerPaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const images = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'))
    if (!images.length) return
    const now = new Date()
    const pad = (value: number) => String(value).padStart(2, '0')
    const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
    const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
    const screenshots = images.map((file, index) => new File([file], `截图-${date}-${time}${images.length > 1 ? `-${index + 1}` : ''}.png`, {
      type: file.type || 'image/png',
      lastModified: now.getTime(),
    }))
    addComposerFiles(screenshots)
    if (!event.clipboardData.getData('text/plain')) event.preventDefault()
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
    if (action === 'branch') {
      void createBranchTopic(roundId, agentId, selection)
      return
    }
    if (action === 'followup' || action === 'explain' || action === 'verify') {
      void deepenAnswer(roundId, agentId, action, selection)
      return
    }
    const now = new Date().toISOString()
    const sourceRound = activeTopic?.rounds.find((round) => round.id === roundId)
    const existing = (sourceRound?.annotations || []).find((item) =>
      item.agentId === agentId
      && item.quote === selection.quote
      && (item.prefix || '') === selection.prefix
      && (item.suffix || '') === selection.suffix
      && (item.source || 'answer') === selection.source
      && (item.supplementId || '') === (selection.supplementId || '')
    )
    const annotation: QuoteAnnotation = {
      id: existing?.id || `annotation-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      roundId,
      agentId,
      quote: selection.quote,
      prefix: selection.prefix,
      suffix: selection.suffix,
      source: selection.source,
      supplementId: selection.supplementId,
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

  async function createBranchTopic(roundId: string, agentId: AgentId, selection: AnswerSelection) {
    const parent = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    const sourceRound = parent?.rounds.find((round) => round.id === roundId)
    const quote = selection.quote.trim()
    if (!parent || !sourceRound || !quote) return
    const now = new Date().toISOString()
    const singleLine = quote.replace(/\s+/g, ' ').trim()
    const title = `${singleLine.slice(0, 36)}${singleLine.length > 36 ? '…' : ''}`
    const branch = createTopic(parent.projectId, undefined, title)
    const topic: Topic = {
      ...branch,
      selectedAgentIds: [...parent.selectedAgentIds],
      seatOrder: [...(parent.seatOrder || parent.selectedAgentIds)],
      seatRoles: { ...(parent.seatRoles || {}) },
      seatNicknames: { ...(parent.seatNicknames || {}) },
      seatSides: { ...(parent.seatSides || {}) },
      recorderSeat: parent.recorderSeat,
      activeStage: 'think',
      moderatorEnabled: parent.moderatorEnabled,
      parentTopicId: parent.id,
      branchFrom: {
        topicId: parent.id,
        roundId,
        agentId,
        quote,
        prefix: selection.prefix,
        suffix: selection.suffix,
        source: selection.source,
        supplementId: selection.supplementId,
      },
    }
    try {
      await putTopic(topic)
      topicsRef.current = [topic, ...topicsRef.current]
      setTopics((current) => [topic, ...current])
      selectTopic(topic.id)
      setComposerQuotes([{
        id: `annotation-${crypto.randomUUID()}`,
        roundId,
        agentId,
        quote,
        prefix: selection.prefix,
        suffix: selection.suffix,
        source: selection.source,
        supplementId: selection.supplementId,
        stance: 'quote',
        note: '',
        createdAt: now,
        updatedAt: now,
      }])
      setNotice(`已从“${parent.title}”创建子话题，选中原文已带入输入框，尚未调用 AI。`)
      requestAnimationFrame(() => composerInputRef.current?.focus())
      } catch (error) {
      setNotice(`创建子话题失败：${error instanceof Error ? error.message : '请稍后重试。'}`)
    }
  }

  function openBranchSource() {
    const source = activeTopic?.branchFrom
    const parent = source && topicsRef.current.find((topic) => topic.id === source.topicId)
    if (!source || !parent) {
      setNotice('来源话题已不存在，当前分支和原文引用仍保留。')
      return
    }
    selectTopic(parent.id)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const target = document.getElementById(`${source.roundId}-${source.agentId}`)
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      target?.classList.add('source-located')
      window.setTimeout(() => target?.classList.remove('source-located'), 1600)
    }))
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
    if (isExtension) void sendExtensionMessage('AIBS_DELETE_ROUND', { topicId: latest.id, roundId: round.id, prompt: round.prompt, createdAt: round.createdAt })
    await removeRoundEvents(round.id)
    setDiscussionEvents((current) => current.filter((event) => event.roundId !== round.id))
    setNotice('本轮记录已删除。')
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

  function updateAgentMembership(agentId: AgentId, joining: boolean) {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!source) return false
    const current = source.selectedAgentIds
    const selected = joining ? [...new Set([...current, agentId])] : current.filter((id) => id !== agentId)
    if (!selected.length) {
      setNotice('至少保留一个参与回答的席位。')
      return false
    }
    const seatOrder = source.seatOrder?.length ? [...source.seatOrder] : [...current]
    const nextSeatOrder = seatOrder.includes(agentId) ? seatOrder : [...seatOrder, agentId]
    const recorderStillPresent = selected.some((id) => seatCodeAt(nextSeatOrder.indexOf(id)) === source.recorderSeat)
    const recorderSeat = recorderStillPresent ? source.recorderSeat : seatCodeAt(nextSeatOrder.indexOf(selected[0]))
    const seatNicknames = { ...(source.seatNicknames || {}) }
    if (joining) {
      const code = seatCodeAt(nextSeatOrder.indexOf(agentId))
      seatNicknames[code] ||= DEFAULT_AGENT_NICKNAMES[agentId] || AGENTS[agentId].model
    }
    commitTopic({ ...source, selectedAgentIds: selected, seatOrder: nextSeatOrder, recorderSeat, seatNicknames })
    return true
  }

  function toggleAgent(agentId: AgentId) {
    if (!activeTopic || working) return
    const selected = activeTopic.selectedAgentIds.includes(agentId)
    if (isExtension) {
      if (updateAgentMembership(agentId, !selected)) setNotice('')
      return
    }
    const availability = seatAvailabilityFor(agentId, providerConfigs[agentId], helperConnected, helperStatuses, manualReady)
    if (selected && availability.status === 'ready') {
      updateAgentMembership(agentId, false)
      setNotice('')
      return
    }
    if (availability.status === 'ready') {
      updateAgentMembership(agentId, true)
      setOnboardingAgentId(null)
      setNotice(availability.source === 'helper' ? `已检测到 ${AGENTS[agentId].model} 的可提问对话框，席位已入会。` : '')
      return
    }
    setOnboardingAgentId(agentId)
    void openAgent(agentId)
    setNotice(`已打开 ${AGENTS[agentId].model} 官网，无需 API Key。请确认页面出现可输入、可提交的对话框；需要登录时再登录或注册，免登录可提问的页面无需登录。`, [agentId])
  }

  useEffect(() => {
    if (isExtension || !onboardingAgentId) return
    const availability = seatAvailabilityFor(onboardingAgentId, providerConfigs[onboardingAgentId], helperConnected, helperStatuses, manualReady)
    if (availability.status !== 'ready' || availability.source === 'manual') return
    if (updateAgentMembership(onboardingAgentId, true)) {
      setNotice(`已检测到 ${AGENTS[onboardingAgentId].model} 的可提问对话框，席位已自动入会。`)
      setOnboardingAgentId(null)
    }
  }, [onboardingAgentId, helperConnected, helperStatuses, providerConfigs, manualReady])

  function confirmOnboardedSeat() {
    if (!onboardingAgentId || helperConnected) return
    const agentId = onboardingAgentId
    confirmManually(agentId)
    if (updateAgentMembership(agentId, true)) {
      setOnboardingAgentId(null)
      setNotice(`已根据你的确认将 ${AGENTS[agentId].model} 标记为可提问。未安装检测助手时，退出登录等页面变化无法自动同步。`, [agentId])
    }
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
      return [code, seatSide(latest, code) || '']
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
    codes.forEach((code) => {
      const agentId = seatAgentDrafts[code]
      seatNicknames[code] = (seatNicknameDrafts[code] || '').replace(/[`\r\n]/g, '').trim().slice(0, 12) || DEFAULT_AGENT_NICKNAMES[agentId] || AGENTS[agentId].model
      const side = seatSideDrafts[code]
      if (side) seatSides[code] = side
      else delete seatSides[code]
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

  function formatRoundAnswers(round: Round) {
    if (!activeTopic) return ''
    const answers = Object.entries(round.answers)
      .filter(([, answer]) => answer?.status === 'done')
      .map(([id, answer]) => {
        const original = `#### 席位 ${seatCodeForAgent(activeTopic, id as AgentId, round)} · ${AGENTS[id as AgentId].model}\n${answer?.text || '无回答'}`
        const supplements = (answer?.supplements || [])
          .filter((item) => item.answer.status === 'done' && item.answer.text.trim())
          .map((item) => `##### 单席${SUPPLEMENT_ACTIONS[item.kind].label}\n选中原文：${item.quote}\n${item.answer.text}`)
        return [original, ...supplements].join('\n\n')
      })
      .join('\n\n')
    const quotes = (round.quotes || []).map((item) => `#### I · ${QUOTE_STANCE_LABELS[item.stance]}【${seatCodeForAgent(activeTopic, item.agentId, round)}】\n> ${item.quote}${item.note ? `\n\n批注：${item.note}` : ''}`).join('\n\n')
    const annotations = (round.annotations || []).map((item) => `#### I · ${QUOTE_STANCE_LABELS[item.stance]}【${seatCodeForAgent(activeTopic, item.agentId, round)}】的批注\n> ${item.quote}${item.note ? `\n\n${item.note}` : ''}`).join('\n\n')
    return [quotes, annotations, answers, round.moderation ? `#### 记录人【${round.moderation.seatCode || seatCodeForAgent(activeTopic, round.moderation.chairmanId, round)}】纪要\n${round.moderation.text}` : ''].filter(Boolean).join('\n\n')
  }

  function skipAgent(agentId: AgentId) {
    const roundId = activeRoundIdRef.current
    requestControllersRef.current.get(`${roundId}:${agentId}`)?.abort()
    requestControllersRef.current.delete(`${roundId}:${agentId}`)
    if (isExtension && activeTopic) void sendExtensionMessage('AIBS_CANCEL', { topicId: activeTopic.id, agentId })
    setNotice(`${agentSeatCode(agentId)} 已停止，其他席位继续。`)
  }

  function cancelCurrentRound() {
    const prefix = `${activeRoundIdRef.current}:`
    for (const [key, controller] of requestControllersRef.current) {
      if (key.startsWith(prefix)) controller.abort()
    }
    requestControllersRef.current.clear()
    if (isExtension && activeTopic) void sendExtensionMessage('AIBS_CANCEL', { topicId: activeTopic.id })
    setNotice('已结束本轮等待，已完成的回答保留。')
  }

  async function requestChiefBrief(source: Topic, materialRound: Round): Promise<{ brief: ContextBrief; synthesis: Synthesis }> {
    const recorderId = recorderAgentId(source)
    const recorderSeat = source.recorderSeat || seatCodeForAgent(source, recorderId)
    const previousBrief = source.contextBrief?.authorId ? source.contextBrief : undefined
    const previousModeration = previousBrief
      ? undefined
      : [...source.rounds].reverse().find((round) => round.moderation)?.moderation
    const prompt = buildDebateModerationPrompt(source, materialRound, previousBrief, previousModeration, projects.find((project) => project.id === source.projectId)?.template)
    let answer: Answer
    if (isExtension) {
      // 记录人使用独立后台会话，避免 activeRound 锁住同一议题的下一轮提问。
      const result = await runExtensionDiscussion(`${source.id}::recorder`, { prompt, chairmanId: recorderId }, { type: 'AIBS_SYNTHESIZE' })
      answer = result.round?.answers[recorderId] || {
        ...emptyAnswer('error'),
        error: result.error || '记录人没有返回有效纪要。',
      }
    } else {
      answer = await requestWebAnswer({ config: providerConfigs[recorderId], prompt })
    }
    if (answer.status !== 'done' || !answer.text.trim()) throw new Error(answer.error || '记录人没有返回有效纪要。')
    const synthesis: Synthesis = { chairmanId: recorderId, seatCode: recorderSeat, text: answer.text, html: answer.html, createdAt: new Date().toISOString() }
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

  async function performRoundComparison(topicId: string, materialRound: Round) {
    const source = topicsRef.current.find((topic) => topic.id === topicId)
    if (!source) return
    const recorderId = recorderAgentId(source)
    const recorderSeat = source.recorderSeat || seatCodeForAgent(source, recorderId)
    const answer = await requestSeatAnswer(source.id, recorderId, buildRoundComparisonPrompt(source, materialRound), providerConfigs[recorderId])
    if (answer.status !== 'done' || !answer.text.trim()) throw new Error(answer.error || '记录人没有返回有效对照。')
    const comparison: Synthesis = { chairmanId: recorderId, seatCode: recorderSeat, text: answer.text, html: answer.html, createdAt: new Date().toISOString() }
    const current = topicsRef.current.find((topic) => topic.id === topicId)
    const currentRound = current?.rounds.find((item) => item.id === materialRound.id)
    if (!current || !currentRound) return
    commitTopic({
      ...current,
      rounds: current.rounds.map((item) => item.id === materialRound.id ? { ...item, comparison } : item),
    })
    setNotice(`记录人【${recorderSeat}】已生成本轮观点对照；其中的待裁决项已汇入会议纪要问题列表。`)
  }

  async function reconcileRound(round: Round) {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    if (!source || working || comparisonPendingJobsRef.current.has(`${source.id}:${round.id}`)) return
    const completedAnswers = Object.values(round.answers).filter((answer) => answer?.status === 'done' && answer.text.trim())
    if (completedAnswers.length < 2) return
    const jobKey = `${source.id}:${round.id}`
    comparisonPendingJobsRef.current.add(jobKey)
    setComparingRoundIds((current) => [...current, round.id])
    setNotice('记录人正在后台整理观点对照，你可以继续开会。')
    try {
      await performRoundComparison(source.id, round)
    } catch (error) {
      setNotice(`求同存异整理失败：${error instanceof Error ? error.message : '请稍后重试。'} 原回答和会议纪要均已保留。`)
    } finally {
      comparisonPendingJobsRef.current.delete(jobKey)
      setComparingRoundIds((current) => current.filter((id) => id !== round.id))
    }
  }

  function saveInlineIssueVerdict(issueId: string, verdict: UserVerdict) {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    const issue = source?.minutes?.issues.find((item) => item.id === issueId)
    if (!source || !issue) return
    commitTopic({
      ...source,
      minutes: patchTopicMinutesIssue(source, issueId, { status: 'decided', verdict }),
    })
    setNotice(`Q${(source.minutes?.issues.findIndex((item) => item.id === issueId) || 0) + 1} 已裁决：${VERDICT_DECISION_LABELS[verdict.decision]}。结果已同步到会议纪要。`)
  }

  async function handleMinutesIssueVote(issueId: string) {
    const source = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    const issue = source?.minutes?.issues.find((item) => item.id === issueId)
    if (!source || !issue || working) return
    setMinutesOpen(false)
    setIssuesOpen(false)
    setActiveIssueVerdict(null)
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
    if ((options.issueId && !minutesIssue) || (!minutesIssue && !prompt.trim() && !files.length)) return
    const topicId = startingTopic.id
    const stage: DiscussionStage = minutesIssue ? 'vote' : currentStage
    const question = minutesIssue?.title.trim() || prompt.trim() || (files.some((file) => file.type.startsWith('image/')) ? '请分析这张截图。' : '请分析这些附件。')
    const quotes = minutesIssue ? [] : composerQuotes
    const questionForAgents = formatQuotedQuestion(question, quotes, startingTopic)
    const mentionedAgents = resolveMentionedAgents(question, startingTopic.selectedAgentIds, startingTopic)
    const selected = stage === 'vote' ? startingTopic.selectedAgentIds : mentionedAgents || startingTopic.selectedAgentIds
    if (!isExtension) {
      const unavailable = selected.filter((id) => seatAvailabilityFor(id, providerConfigs[id], helperConnected, helperStatuses, manualReady).status !== 'ready')
      if (unavailable.length) {
        const first = unavailable[0]
        setOnboardingAgentId(first)
        void openAgent(first)
        setNotice(`${unavailable.map((id) => AGENTS[id].model).join('、')} 尚未确认可提问，本轮未发送。请在原网页确认出现可输入、可提交的对话框；未登录但可提问也可以。`, unavailable)
        return
      }
    }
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
      if (stage !== 'think' && !contextBrief?.authorId && (isExtension || providerConfigs[recorderAgentId(sourceWithIssue)].mode === 'api')) {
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
      activeRoundIdRef.current = localRoundId
      const result = isExtension
        ? await runExtensionDiscussion(topicId, {
          prompt: questionForAgents,
          promptByAgent,
          agentIds: selected,
          attachments: attachmentPayloads,
          mentionSource: question,
          seatCodes: localRound.seatCodes,
        }, {
          onActive: (activeRound) => {
            const latestTopic = topicsRef.current.find((topic) => topic.id === topicId)
            if (!latestTopic?.rounds.some((round) => round.id === localRoundId)) return
            commitTopic({
              ...latestTopic,
              rounds: latestTopic.rounds.map((round) => round.id === localRoundId
                ? { ...round, answers: { ...round.answers, ...activeRound.answers } }
                : round),
            })
          },
        })
        : await runWebDiscussion({
          prompt: questionForAgents,
          promptByAgent,
          agentIds: selected,
          attachments: attachmentPayloads,
          configs: providerConfigs,
          registerController: (agentId, controller) => {
            requestControllersRef.current.set(`${localRoundId}:${agentId}`, controller)
          },
          onAnswer: (agentId, answer) => {
            requestControllersRef.current.delete(`${localRoundId}:${agentId}`)
            const latestTopic = topicsRef.current.find((topic) => topic.id === topicId)
            if (!latestTopic?.rounds.some((round) => round.id === localRoundId)) return
            commitTopic({
              ...latestTopic,
              rounds: latestTopic.rounds.map((round) => round.id === localRoundId
                ? { ...round, answers: { ...round.answers, [agentId]: answer } }
                : round),
            })
          },
        })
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
      const shouldModerate = answeredAgentIds.length > 0 && (isExtension || providerConfigs[recorderAgentId(currentAfterAnswers)].mode === 'api')
      if (shouldModerate) void queueBackgroundModeration(topicId, returnedRound)
      if (!result.ok) {
        const pendingManual = isExtension ? 0 : selected.filter((id) => providerConfigs[id].mode === 'manual' && returnedRound.answers[id]?.status !== 'done').length
        setNotice(`已完成 ${answeredAgentIds.length}/${selected.length} 个席位。${pendingManual ? `${pendingManual} 个手动席位等待录入回答；` : ''}其余失败席位可查看原因并单独重试。`)
      } else {
        setNotice(shouldModerate
          ? `${minutesIssue ? '该问题的选票' : '各方回答'}已保存，记录人正在后台整理；你可以继续开会。`
          : '本轮原文与上下文进度已保存，可继续提问或切换模式。')
      }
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
      activeRoundIdRef.current = ''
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
      activeRoundIdRef.current = round.id
      const result = isExtension
        ? await runExtensionDiscussion(topicId, {
          prompt: sourcePrompt,
          promptByAgent: { [agentId]: packet?.prompt || sourcePrompt },
          agentIds: [agentId],
          mentionSource: sourcePrompt,
          seatCodes: sourceRound.seatCodes,
        })
        : await runWebDiscussion({
          prompt: sourcePrompt,
          promptByAgent: { [agentId]: packet?.prompt || sourcePrompt },
          agentIds: [agentId],
          configs: providerConfigs,
          registerController: (id, controller) => requestControllersRef.current.set(`${round.id}:${id}`, controller),
          onAnswer: (id, activeAnswer) => {
            requestControllersRef.current.delete(`${round.id}:${id}`)
            if (id === agentId) updateAnswer(activeAnswer)
          },
        })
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
      const shouldModerateFollowUp = followUp && answer.status === 'done' && normalizeDiscussionStage(nextRound.stage) === 'debate' && (isExtension || providerConfigs[recorderAgentId(nextTopic)].mode === 'api')
      if (shouldModerateFollowUp) void queueBackgroundModeration(topicId, nextRound)
      setNotice(answer.status === 'done'
        ? followUp
          ? shouldModerateFollowUp
            ? `${agentSeatCode(agentId)} 的补问回答已保存，记录人正在后台纳入新观点；你可以继续开会。`
            : `${agentSeatCode(agentId)} 的补问回答已加入本轮，其他席位未重新提问。`
          : `${agentSeatCode(agentId)} 的重试回答已更新到原卡片，其他席位未重新提问。`
        : `${agentSeatCode(agentId)} ${actionLabel}仍未成功：${answer.error || '请检查模型连接。'}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : `${actionLabel}失败，请检查模型连接。`
      updateAnswer({ ...emptyAnswer('error'), error: message })
      setNotice(`${agentSeatCode(agentId)} ${actionLabel}失败：${message}`)
    } finally {
      activeRoundIdRef.current = ''
      setRetryingKey('')
    }
  }

  async function deepenAnswer(roundId: string, agentId: AgentId, kind: AnswerSupplementKind, selectedText: { quote: string }, existingSupplementId = '') {
    const key = `${roundId}:${agentId}`
    const sourceTopic = topicsRef.current.find((topic) => topic.id === activeTopic?.id)
    const sourceRound = sourceTopic?.rounds.find((round) => round.id === roundId)
    const originalAnswer = sourceRound?.answers[agentId]
    if (!sourceTopic || !sourceRound || !originalAnswer || !selectedText.quote.trim()) return
    if (deepeningKeys.includes(key)) {
      setNotice(`${agentSeatCode(agentId)} 正在完成上一条单席补充，请稍候。`)
      return
    }
    const action = SUPPLEMENT_ACTIONS[kind]
    const topicId = sourceTopic.id
    const now = new Date().toISOString()
    const previous = originalAnswer.supplements?.find((item) => item.id === existingSupplementId)
    const supplement: AnswerSupplement = previous ? {
      ...previous,
      answer: { ...emptyAnswer('running'), text: previous.answer.text, html: previous.answer.html },
      updatedAt: now,
    } : {
      id: `supplement-${crypto.randomUUID()}`,
      kind,
      quote: selectedText.quote.trim(),
      instruction: action.instruction,
      answer: emptyAnswer('running'),
      createdAt: now,
      updatedAt: now,
    }

    const updateSupplement = (answer: Answer) => {
      const latest = topicsRef.current.find((topic) => topic.id === topicId)
      const latestRound = latest?.rounds.find((round) => round.id === roundId)
      const latestAnswer = latestRound?.answers[agentId]
      if (!latest || !latestRound || !latestAnswer) return
      const current = latestAnswer.supplements || []
      const exists = current.some((item) => item.id === supplement.id)
      const nextSupplement = { ...supplement, answer, updatedAt: new Date().toISOString() }
      const supplements = exists
        ? current.map((item) => item.id === supplement.id ? nextSupplement : item)
        : [...current, nextSupplement]
      commitTopic({
        ...latest,
        rounds: latest.rounds.map((round) => round.id === roundId ? {
          ...round,
          answers: { ...round.answers, [agentId]: { ...latestAnswer, supplements } },
        } : round),
      })
    }

    setDeepeningKeys((current) => current.includes(key) ? current : [...current, key])
    setNotice(`正在只向 ${agentSeatCode(agentId)} 发起【${action.label}】，结果将追加到原卡片，其他席位和主会议不受影响…`)
    updateSupplement(supplement.answer)
    try {
      const earlierSupplements = (originalAnswer.supplements || [])
        .filter((item) => item.id !== supplement.id && item.answer.status === 'done' && item.answer.text.trim())
        .map((item) => `【此前${SUPPLEMENT_ACTIONS[item.kind].label}】\n指令：${item.instruction}\n回答：${item.answer.text}`)
        .join('\n\n')
      const prompt = [
        '【圆桌会议中的单席补充任务】',
        `你只代表席位 ${agentSeatCode(agentId)} 完善自己在本轮的回答。这是原卡片内的连续补充，不是新一轮圆桌讨论；不要召集或虚构其他席位观点，也不要代替用户裁决。`,
        `【本轮原始问题】\n${sourceRound.prompt}`,
        `【你当时的原始回答】\n${originalAnswer.text}`,
        earlierSupplements ? `【此前连续补充】\n${earlierSupplements}` : '',
        `【用户本次选中的原文】\n${selectedText.quote.trim()}`,
        `【本次${action.label}指令】\n${supplement.instruction}`,
        '请直接给出本次补充结果，保留必要出处，不要复述以上任务说明。',
      ].filter(Boolean).join('\n\n')
      const answer = await requestSeatAnswer(topicId, agentId, prompt, providerConfigs[agentId])
      if (!answer) throw new Error(`${action.label}没有返回结果。`)
      updateSupplement(answer)
      const latest = topicsRef.current.find((topic) => topic.id === topicId)
      const updatedRound = latest?.rounds.find((round) => round.id === roundId)
      if (latest && updatedRound && (answer.status === 'done' || answer.status === 'error')) {
        const eventId = `${roundId}:${agentId}:supplement:${supplement.id}`
        const drafts = createRoundEventDrafts(latest, updatedRound, latest.contextBrief?.version || 0).filter((event) => event.id === eventId)
        const events = await appendDiscussionEvents(topicId, drafts)
        setDiscussionEvents(events)
      }
      setNotice(answer.status === 'done'
        ? `${agentSeatCode(agentId)} 的【${action.label}】结果已追加到原卡片，原始回答和会议轮次保持不变。`
        : `${agentSeatCode(agentId)}【${action.label}】未成功：${answer.error || '可在这条补充中单独重试。'}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : `${action.label}失败，请稍后重试。`
      updateSupplement({ ...emptyAnswer('error'), error: message })
      setNotice(`${agentSeatCode(agentId)}【${action.label}】失败：${message}`)
    } finally {
      setDeepeningKeys((current) => current.filter((item) => item !== key))
    }
  }

  function retrySupplement(round: Round, agentId: AgentId, supplement: AnswerSupplement) {
    void deepenAnswer(round.id, agentId, supplement.kind, { quote: supplement.quote }, supplement.id)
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
    if (isExtension && activeTopic) {
      const result = await sendExtensionMessage('AIBS_OPEN_TAB', { topicId: activeTopic.id, agentId })
      if (!result.ok) setNotice(result.error || '无法打开原网页。')
      return
    }
    window.open(AGENT_URLS[agentId], '_blank', 'noopener,noreferrer')
  }

  async function captureAnswerFromWeb(round: Round, agentId: AgentId) {
    if (!isExtension) {
      const existing = round.answers[agentId]
      setManualAnswerDraft({ roundId: round.id, agentId, prompt: round.prompt, text: existing?.text || '' })
      return
    }
    if (!activeTopic) return
    const topicId = activeTopic.id
    const key = `${round.id}:${agentId}`
    if (manualCaptureKeys.includes(key)) {
      await openAgent(agentId)
      return
    }
    setManualCaptureKeys((current) => [...current.filter((item) => item !== key), key])
    try {
      const result = await sendExtensionMessage('AIBS_START_MANUAL_CAPTURE', {
        topicId,
        roundId: round.id,
        clientRoundId: round.id,
        agentId,
        prompt: round.prompt,
        createdAt: round.createdAt,
      })
      if (!result.ok) throw new Error(result.error || '无法监听原网页。')
      setNotice(`已打开 ${AGENTS[agentId].model} 原网页。请直接在那里继续对话；出现新回答后会自动抓回原席位。`)
    } catch (error) {
      setManualCaptureKeys((current) => current.filter((item) => item !== key))
      setNotice(error instanceof Error ? error.message : '网页补答监听启动失败。')
    }
  }

  async function saveManualAnswer() {
    if (!manualAnswerDraft?.text.trim() || !activeTopic) return
    const { roundId, agentId, text } = manualAnswerDraft
    const source = topicsRef.current.find((topic) => topic.id === activeTopic.id)
    const sourceRound = source?.rounds.find((round) => round.id === roundId)
    if (!source || !sourceRound) return
    const now = new Date().toISOString()
    const answer: Answer = {
      ...emptyAnswer('done'),
      text: text.trim(),
      html: markdownToHtml(text.trim()),
      capturedFromWeb: true,
      capturedAt: now,
      supplements: sourceRound.answers[agentId]?.supplements || [],
    }
    const nextRound = { ...sourceRound, answers: { ...sourceRound.answers, [agentId]: answer } }
    const nextTopic = { ...source, rounds: source.rounds.map((round) => round.id === roundId ? nextRound : round) }
    const answerDraft = createRoundEventDrafts(nextTopic, nextRound, source.contextBrief?.version || 0, now)
      .find((event) => event.id === `${roundId}:${agentId}`)
    const events = await appendDiscussionEvents(source.id, answerDraft ? [answerDraft] : [])
    setDiscussionEvents(events)
    const deliveries = { ...source.deliveries }
    const currentUserEvent = events.find((event) => event.id === `${roundId}:user`)
    if (currentUserEvent) {
      deliveries[agentId] = {
        briefVersion: source.contextBrief?.version || 0,
        lastEventSeq: currentUserEvent.seq,
        mode: normalizeDiscussionStage(nextRound.stage),
        updatedAt: now,
      }
    }
    commitTopic({ ...nextTopic, deliveries })
    setManualAnswerDraft(null)
    if (providerConfigs[recorderAgentId(source)].mode === 'api') void queueBackgroundModeration(source.id, nextRound)
    setNotice(`${AGENTS[agentId].model} 的手动回答已保存，并纳入后续讨论上下文。`)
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
            const side = activeTopic && seatCode ? seatSide(activeTopic, seatCode) : undefined
            const availability = isExtension
              ? { status: 'unknown' as const, reason: '原网页由插件自动连接；发送后会在对应席位显示实际结果。' }
              : seatAvailabilityFor(id, providerConfigs[id], helperConnected, helperStatuses, manualReady)
            const availabilityLabel = availability.status === 'ready' ? '可提问' : availability.status === 'unavailable' ? '需处理' : availability.status === 'checking' ? '检测中' : isExtension ? '待检测' : '待确认'
            return (
              <div className={`seat-item ${selected ? 'selected' : ''} ${side ? `side-${side}` : ''}`} data-agent={id} data-availability={availability.status} key={id}>
                <button
                  type="button"
                  data-agent={id}
                  className={`seat-button ${selected ? 'selected' : ''} ${side ? `side-${side}` : ''}`}
                  aria-pressed={selected}
                  aria-label={`${agent.model}，${selected ? '已入会' : '未入会'}`}
                  title={selected ? `席位 ${seatCode} · ${nickname || seatCode} · ${agent.model}${role ? ` · ${role}` : ''}：${availabilityLabel}。${availability.reason || ''}点击移出会议` : `${agent.model}：${availabilityLabel}，点击加入会议；未确认时会打开原网页检查对话框`}
                  onClick={() => toggleAgent(id)}
                >
                  <span className="seat-avatar"><img src={AGENT_ICONS[id]} alt="" /><span
                    className="seat-connection"
                    role="img"
                    aria-label={`${agent.model}：${availabilityLabel}。${availability.reason || ''}`}
                    title={`${availability.status === 'ready' ? '已连线，可用' : availability.status === 'unavailable' ? '连接有问题' : availability.status === 'checking' ? '正在检测' : '尚未检测'}。${availability.reason || ''}`}
                  ><span className={`seat-status-dot ${availability.status}`} aria-hidden="true" /></span></span>
                  <span className="seat-label"><strong>{agent.model}</strong><small>{selected ? <><span className={`seat-code-badge ${side || ''}`}>{seatCode}</span><span className="seat-member-copy">·{nickname || seatCode}</span><span className="seat-membership-label">·已入会</span></> : '未入会'}</small></span>
                </button>
              </div>
            )
          })}
        </div>
        <div className="topbar-actions">
          {!isExtension && <button type="button" className="icon-button connection-button" aria-label="安装浏览器插件" title="推荐：使用完整插件，自动提问并抓回回答，无需 API Key" onClick={() => setPluginGuideOpen(true)}><Puzzle size={18} /></button>}
          <button type="button" className="icon-button seat-nickname-button" aria-label="席位与角色" title="设置 A/B/C 席位角色、当前 AI 和会议记录人" disabled={!activeTopic || working} onClick={openSeatConfig}><UsersRound size={18} /></button>
          <button
            type="button"
            className="icon-button theme-button"
            aria-label={resolvedTheme === 'dark' ? '切换为明亮模式' : '切换为暗黑模式'}
            title={resolvedTheme === 'dark' ? '切换为明亮模式' : '切换为暗黑模式'}
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          >
            {resolvedTheme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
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
              const projectTopics = arrangeTopicTree(topics.filter((topic) => topic.projectId === project.id))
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
                    {projectTopics.map(({ topic, depth }) => (
                      <div className={`topic-row ${depth ? 'topic-branch' : ''} ${topic.id === activeTopic?.id ? 'active' : ''} ${actionMenu?.kind === 'topic' && actionMenu.id === topic.id ? 'menu-open' : ''}`} key={topic.id} style={{ '--topic-depth': depth } as React.CSSProperties}>
                        <button type="button" className="topic-select" onClick={() => selectTopic(topic.id)} title={topic.parentTopicId ? `子话题 · ${topic.title}` : topic.title}>
                          {depth ? <GitBranch className="topic-icon" size={15} /> : <MessageSquare className="topic-icon" size={15} />}
                          <span className="topic-copy"><span>{topic.title}</span><small>{topic.rounds.length} 轮讨论{depth ? ' · 分支' : ''}</small></span>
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
              {activeTopic.branchFrom && <button type="button" className="minutes-button branch-source-button" aria-label="来源话题" title={`返回来源话题“${topics.find((topic) => topic.id === activeTopic.branchFrom?.topicId)?.title || '已删除'}”并定位原回答`} onClick={openBranchSource}><CornerUpLeft size={15} /><span>来源话题</span></button>}
              <button type="button" className="minutes-button issues-button" aria-label="待裁决问题" title="管理当前议题的问题；F3 定位下一个，Shift+F3 定位上一个" onClick={openTopicIssues}><Gavel size={15} /><span>待裁决问题</span><small>{pendingIssueCount}</small></button>
              <button type="button" className="minutes-button" aria-label="会议纪要" title="查看和编辑当前议题的会议纪要" onClick={openTopicMinutes}><BookOpenText size={15} /><span>会议纪要</span></button>
              {currentStage !== 'think' && <span
                className="moderator-toggle active"
                title="共享上下文只由记录人 AI 撰写和更新，程序不代写"
              >
                <span className="status-dot" />记录人 · {activeTopic.recorderSeat || seatCodeForAgent(activeTopic, recorderAgentId(activeTopic))}
              </span>}
            </div>
            <div className="conversation-scroll" id="all-discussion">
              <div className={`conversation-content-layout ${!discussionRounds.length ? 'is-empty' : ''}`}>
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
                <img src={brandLogo} alt="AI 头脑风暴圆桌" />
                {!isExtension && <span className="web-mode-badge">推荐完整插件 · 无需 API Key</span>}
                <h1>从一个值得想清楚的问题开始</h1>
                <p>{isExtension ? '选择参与会议的 AI 席位，一次提问，各方分别回答；原网页中的连续对话会自动保留。' : '安装浏览器插件，即可复用 AI 原网页自动提问并抓回回答；无需配置模型接口。需要登录时再登录或注册，免登录页面也能直接使用。'}</p>
                {!isExtension && <button type="button" className="send-button empty-connection-button" onClick={() => setPluginGuideOpen(true)}><Puzzle size={16} />安装浏览器插件</button>}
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
                        {completedAnswerCount >= 2 && <button type="button" className="round-reconcile-button" aria-label="求同存异" title="由记录人 AI 在后台生成本轮共识、分歧和逐席位对照表，不影响继续开会" disabled={working || comparingRoundIds.includes(round.id)} onClick={() => void reconcileRound(round)}>
                          {comparingRoundIds.includes(round.id) ? <LoaderCircle size={13} className="spin" /> : <Scale size={13} />}求同存异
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
                            issues={topicIssues.filter((issue) => issue.roundId === round.id && issue.annotationId && issue.sourceQuote)}
                            reading={!!readingCards[`${round.id}-${id}`]}
                            collapsed={!!collapsedCards[`${round.id}-${id}`]}
                            retryDisabled={!!retryingKey}
                            supplementRunning={deepeningKeys.includes(`${round.id}:${id}`)}
                            manualCapturePending={manualCaptureKeys.includes(`${round.id}:${id}`)}
                            onOpen={(agentId) => void openAgent(agentId)}
                            onCaptureManual={() => void captureAnswerFromWeb(round, id)}
                            onCopy={(text) => { void navigator.clipboard.writeText(text).then(() => setNotice('回答已复制。')) }}
                            onOpenIssue={openIssueVerdict}
                            onToolAction={(action, selection) => handleQuoteToolAction(round.id, id, action, selection)}
                            onEditAnnotation={(annotation) => setAnnotationDraft({ roundId: round.id, annotation })}
                            onDeleteAnnotation={(annotation) => void deleteAnnotation(round, annotation)}
                            onQuoteAnnotation={(annotation) => addQuoteToComposer(annotation, annotationPrompt(annotation))}
                            onToggleCollapsed={() => setCollapsedCards((current) => ({ ...current, [`${round.id}-${id}`]: !current[`${round.id}-${id}`] }))}
                            onToggleRead={() => toggleReadingCard(round.id, id)}
                            onSkip={(agentId) => void skipAgent(agentId)}
                            onRetry={() => void retryAnswer(round, id)}
                            onRetrySupplement={(supplement) => retrySupplement(round, id, supplement)}
                            onDelete={() => void deleteAnswer(round, id)}
                          /> : <AnswerSeatPlaceholder key={id} agentId={id} seatCode={seatCode} nickname={nickname} role={role} side={side} disabled={working} onFollowUp={() => void retryAnswer(round, id, true)} />
                        })}
                      </div>}
                      {round.comparison && <RoundComparison
                        comparison={round.comparison}
                        recorderLabel={seatNickname(activeTopic, round.comparison.seatCode || agentSeatCode(round.comparison.chairmanId, round)) || `席位 ${round.comparison.seatCode || agentSeatCode(round.comparison.chairmanId, round)}`}
                        recorderIcon={AGENT_ICONS[round.comparison.chairmanId]}
                        seatDisplay={seatDisplay}
                        highlightAnnotations={[
                          ...(round.annotations || []),
                          ...activeTopic.rounds.flatMap((item) => item.quotes || []),
                          ...composerQuotes,
                        ].filter((item, index, items) => item.roundId === round.id && item.agentId === round.comparison!.chairmanId && items.findIndex((candidate) => candidate.id === item.id) === index)}
                        issues={topicIssues.filter((issue) => issue.roundId === round.id && issue.sourceQuote)}
                        onCopy={() => { void navigator.clipboard.writeText(round.comparison!.text).then(() => setNotice('观点对照已复制。')) }}
                        onOpenIssue={openIssueVerdict}
                        onToolAction={(action, selection) => handleQuoteToolAction(round.id, round.comparison!.chairmanId, action, selection)}
                        onEditAnnotation={(annotation) => setAnnotationDraft({ roundId: round.id, annotation })}
                      />}
                      {comparingRoundIds.includes(round.id) && <div className="comparison-pending" role="status"><LoaderCircle size={15} className="spin" />记录人正在提炼共识、分歧和逐席位对照，可继续开会</div>}
                      {round.moderation && <article className="moderation-summary" id={`${round.id}-moderation`}>
                        <header>
                          <span className="answer-avatar"><img src={AGENT_ICONS[round.moderation.chairmanId]} alt="" /></span>
                          <div><strong>记录人 {seatNickname(activeTopic, round.moderation.seatCode || agentSeatCode(round.moderation.chairmanId, round)) || `席位 ${round.moderation.seatCode || agentSeatCode(round.moderation.chairmanId, round)}`} · 会议纪要</strong><span>共享上下文由记录人 AI 撰写，程序不代写，不代替你裁决</span></div>
                          <time>{new Date(round.moderation.createdAt).toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time>
                        </header>
                        <div className="answer-content moderation-content" onClick={(event) => {
                          const issueAnchor = (event.target as HTMLElement).closest<HTMLElement>('[data-minutes-issue]')
                          if (issueAnchor?.dataset.minutesIssue) openIssueVerdict(issueAnchor.dataset.minutesIssue, issueAnchor)
                        }} dangerouslySetInnerHTML={{ __html: sanitizeIssueHtml(round.moderation.html, round.moderation.text, [], seatDisplay, topicIssues.filter((issue) => issue.roundId === round.id && issue.sourceQuote)) }} />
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
              {notice && <div className="workspace-notice" role="status">
                <div className="workspace-notice-content">
                  <span>{notice}</span>
                  {noticeAgentIds.length > 0 && <div className="workspace-notice-actions">{noticeAgentIds.map((agentId) => <a
                    key={agentId}
                    className="workspace-notice-action"
                    href={AGENT_URLS[agentId]}
                    data-agent={agentId}
                    onClick={(event) => { event.preventDefault(); void openAgent(agentId) }}
                  >{AGENTS[agentId].model} · 前往处理</a>)}</div>}
                </div>
                <button type="button" aria-label="关闭提示" onClick={() => setNotice('')}><X size={14} /></button>
              </div>}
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
              <ComposerAttachmentList files={files} onRemove={(index) => setFiles((current) => current.filter((_, i) => i !== index))} />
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
                  onPaste={handleComposerPaste}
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
                        addComposerFiles(Array.from(event.target.files || []))
                        event.target.value = ''
                      }} />
                    </label>
                    {working ? <button type="button" className="send-button stop-round-button composer-send-button" aria-label="结束等待" title="结束等待" onClick={() => void cancelCurrentRound()}><Square size={16} /></button> : <button type="button" className="send-button composer-send-button" aria-label="发送" title="发送；输入 /投票表决 可选择问题" disabled={!prompt.trim() && !files.length} onClick={() => void ask()}><Send size={17} /></button>}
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
        seatSides={activeTopic.seatSides}
        showSides={currentStage === 'debate'}
      />}
      {activeTopic && <TopicIssuesPanel
        topicId={activeTopic.id}
        topicTitle={activeTopic.title}
        minutes={activeTopic.minutes}
        open={issuesOpen}
        onOpenChange={setIssuesOpen}
        onSave={(minutes) => saveTopicMinutes(minutes, '待裁决问题及证据已保存到当前议题。')}
        onVoteIssue={handleMinutesIssueVote}
        onLocateIssue={locateIssue}
        onSaveIssueVerdict={saveInlineIssueVerdict}
        seatOptions={issueSeatOptions}
        busy={working}
      />}
      {activeTopic && activeIssue && activeIssueVerdict && !issuesOpen && <InlineIssueVerdict
        issue={activeIssue}
        issueNumber={issueNumbers[activeIssue.id] || 1}
        seatOptions={issueSeatOptions}
        top={activeIssueVerdict.top}
        left={activeIssueVerdict.left}
        onClose={() => setActiveIssueVerdict(null)}
        onSave={saveInlineIssueVerdict}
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
            }) : <div className="minutes-empty">还没有问题。请先让记录人整理“待裁决：……”问题，或在待裁决问题面板中手动添加。</div>}
          </div>
          <DialogFooter><button type="button" className="secondary-button" onClick={() => { setVoteIssuePickerOpen(false); openTopicIssues() }}><Gavel size={14} />管理问题列表</button></DialogFooter>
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
              <select className={`seat-side-select ${seatSideDrafts[code] || 'neutral'}`} aria-label={`席位 ${code} 的辩论阵营`} value={seatSideDrafts[code] || ''} onChange={(event) => setSeatSideDrafts((current) => ({ ...current, [code]: event.target.value as DebateSide | '' }))}><option value="">中立</option><option value="red">红方</option><option value="blue">蓝方</option></select>
              <label className="seat-recorder-choice"><input type="radio" name="meeting-recorder" aria-label={`指定席位 ${code} 为记录人`} checked={recorderDraft === code} onChange={() => setRecorderDraft(code)} /><span>记录人</span></label>
            </div>)}
          </div>
          <DialogFooter><button type="button" className="send-button" disabled={working} onClick={saveSeatConfig}><Check size={16} />保存席位设置</button></DialogFooter>
        </DialogContent>
      </Dialog>

      {!isExtension && <Dialog open={!!onboardingAgentId} onOpenChange={(open) => { if (!open) setOnboardingAgentId(null) }}>
        <DialogContent className="aibs-dialog seat-onboarding-dialog">
          <DialogHeader>
            <DialogTitle>{onboardingAgentId ? `检查 ${AGENTS[onboardingAgentId].model} 是否可提问` : '检查席位'}</DialogTitle>
            <DialogDescription>无需 API Key。判断依据是原网页中是否存在可见、可编辑且有发送控件的对话框，而不是是否显示“已登录”。需要登录时请登录或注册；Google AI 等免登录也能提问的页面，不强制登录。</DialogDescription>
          </DialogHeader>
          {onboardingAgentId && <div className="seat-onboarding-body">
            <div className={`seat-onboarding-state ${seatAvailabilityFor(onboardingAgentId, providerConfigs[onboardingAgentId], helperConnected, helperStatuses, manualReady).status}`} role="status">
              {helperConnected ?
                <span>{seatAvailabilityFor(onboardingAgentId, providerConfigs[onboardingAgentId], helperConnected, helperStatuses, manualReady).reason || '检测助手已连接，正在等待网页状态。'}</span>
                : <span>纯网页无法读取其他标签页。请在刚打开的原网页中确认：你能点击对话框、输入问题，并看到发送入口。</span>}
            </div>
            {!helperConnected && <details className="helper-installation">
              <summary>想要自动提问？安装 {EXTENSION_NAME}</summary>
              <div className="helper-plugin-install">
                <p>查看 Chrome／Edge 市场安装状态，或使用本地开发者安装。完整插件无需 API Key。</p>
                <button type="button" className="secondary-button" onClick={() => { setOnboardingAgentId(null); setPluginGuideOpen(true) }}><Puzzle size={15} />查看安装方式</button>
              </div>
            </details>}
          </div>}
          <DialogFooter>
            <button type="button" className="secondary-button" onClick={() => { if (onboardingAgentId) void openAgent(onboardingAgentId) }}><ExternalLink size={15} />重新打开原网页</button>
            {!helperConnected && <button type="button" className="send-button" onClick={confirmOnboardedSeat}><Check size={16} />我已看到可提问对话框</button>}
            {helperConnected && <button type="button" className="send-button" disabled><LoaderCircle size={16} className="spin" />等待自动检测</button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>}

      <PluginInstallGuide
        open={pluginGuideOpen}
        onOpenChange={(open) => {
          setPluginGuideOpen(open)
          if (!open) localStorage.setItem('aibs-plugin-guide-dismissed-v1', '1')
        }}
        onContinue={() => {
          setPluginGuideOpen(false)
          localStorage.setItem('aibs-plugin-guide-dismissed-v1', '1')
        }}
      />

      <Dialog open={!!manualAnswerDraft} onOpenChange={(open) => { if (!open) setManualAnswerDraft(null) }}>
        <DialogContent className="aibs-dialog manual-answer-dialog">
          <DialogHeader>
            <DialogTitle>录入 {manualAnswerDraft ? AGENTS[manualAnswerDraft.agentId].model : ''} 回答</DialogTitle>
            <DialogDescription>粘贴你在原网页中实际获得的回答。内容会保存到当前轮次，并纳入后续讨论上下文。</DialogDescription>
          </DialogHeader>
          <div className="manual-answer-source">
            <span>本轮问题</span>
            <p>{manualAnswerDraft?.prompt}</p>
            <div>
              <button type="button" className="secondary-button" onClick={() => { if (manualAnswerDraft) void navigator.clipboard.writeText(manualAnswerDraft.prompt).then(() => setNotice('本轮问题已复制。')) }}><Copy size={14} />复制问题</button>
              <button type="button" className="secondary-button" onClick={() => { if (manualAnswerDraft) openAgent(manualAnswerDraft.agentId) }}><ExternalLink size={14} />打开原网页</button>
            </div>
          </div>
          <textarea className="manual-answer-input" aria-label="手动回答内容" autoFocus placeholder="粘贴真实回答，支持 Markdown…" value={manualAnswerDraft?.text || ''} onChange={(event) => setManualAnswerDraft((current) => current ? { ...current, text: event.target.value } : current)} />
          <DialogFooter>
            <button type="button" className="secondary-button" onClick={() => setManualAnswerDraft(null)}>取消</button>
            <button type="button" className="send-button" disabled={!manualAnswerDraft?.text.trim()} onClick={() => void saveManualAnswer()}><Check size={16} />保存到本轮</button>
          </DialogFooter>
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
