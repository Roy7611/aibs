export type AgentId = 'deepseek' | 'kimi' | 'doubao' | 'qwen' | 'yuanbao' | 'chatgpt' | 'claude' | 'google' | 'gemini'
export type DiscussionStage = 'think' | 'debate' | 'vote'
export type DebateSide = 'red' | 'blue'
export type LegacyDiscussionStage = 'question' | 'answers' | 'analysis' | 'verdict' | 'summary'
export type StoredDiscussionStage = DiscussionStage | LegacyDiscussionStage
export type AnswerStatus = 'idle' | 'running' | 'done' | 'error'
export type AnswerPhase = 'connecting' | 'thinking' | 'streaming'
export type VoteChoice = 'yes' | 'no' | 'abstain'
export type VerdictDecision = 'adopt' | 'reject' | 'revise' | 'discuss' | 'custom'

export interface Answer {
  status: AnswerStatus
  text: string
  html: string
  error: string
  url: string
  /** 网页实时进度；旧记录没有该字段时由状态和正文推断。 */
  phase?: AnswerPhase
  /** 从绑定的 AI 原网页抓回的手动补答。 */
  capturedFromWeb?: boolean
  capturedAt?: string
  /** 针对原回答的单席追问、解释与求证，追加保存而不覆盖原文。 */
  supplements?: AnswerSupplement[]
}

export type AnswerSupplementKind = 'followup' | 'explain' | 'verify'

export interface AnswerSupplement {
  id: string
  kind: AnswerSupplementKind
  quote: string
  instruction: string
  answer: Answer
  createdAt: string
  updatedAt: string
}

export interface AttachmentPayload {
  name: string
  type: string
  size: number
  data: string
}

export interface AttachmentMeta {
  name: string
  type: string
  size: number
}

export interface Synthesis {
  chairmanId: AgentId
  /** 纪要所属席位；chairmanId 仅保留为实际调用模型的兼容字段。 */
  seatCode?: string
  text: string
  html: string
  createdAt: string
}

export interface Conclusion {
  chairmanId: AgentId | 'user'
  markdown: string
  createdAt: string
  updatedAt: string
}

export interface UserVerdict {
  decision: VerdictDecision
  note: string
  /** 用户本次采纳的一个或多个席位；空数组表示只保存了其他答案。 */
  selectedSeatCodes?: string[]
  /** 用户单独填写的其他答案；note 则保存完整的可展示裁决。 */
  comment?: string
  decidedAt: string
}

export type EvidenceLevel = 'fact' | 'inference' | 'speculation'
export type EvidenceVerification = 'unverified' | 'verified' | 'disputed' | 'stale'
export type MinutesIssueStatus = 'pending-evidence' | 'pending-vote' | 'pending-verdict' | 'decided'
export type MinutesIssueSource = 'recorder' | 'challenge' | 'manual'

export interface MinutesEvidence {
  id: string
  level: EvidenceLevel
  claim: string
  reference: string
  excerpt: string
  verification: EvidenceVerification
}

export interface MinutesIssueOptionSet {
  /** 选项对应的原始发言轮次；切换来源轮次后必须重新提炼。 */
  roundId: string
  /** 键为稳定席位代号，值为记录人提炼的 Markdown 短选项。 */
  options: Record<string, string>
  generatedAt: string
}

export interface MinutesIssue {
  id: string
  title: string
  description: string
  sourceType: MinutesIssueSource
  sourceLabel: string
  status: MinutesIssueStatus
  roundId?: string
  /** 自动采集的原文，用于在求同存异或纪要正文中原位锚定和逐项裁决。 */
  sourceQuote?: string
  annotationId?: string
  /** 从该问题发起的表决轮次；裁决结果仍由同一 VoteBoard 维护。 */
  voteRoundId?: string
  /** AI 从该问题来源轮次提炼的可选主张，不替代原始发言。 */
  aiOptions?: MinutesIssueOptionSet
  verdict?: UserVerdict
  evidence: MinutesEvidence[]
  createdAt: string
  updatedAt: string
}

export interface TopicMinutes {
  summary: string
  /** 用户改过正文后，自动采集保留手工版本，不再被后续记录人纪要覆盖。 */
  summaryEdited: boolean
  issues: MinutesIssue[]
  collectedModerationKeys: string[]
  collectedAnnotationIds: string[]
  /** 结构化问题采集器版本；升级解析规则后对旧纪要补扫一次。 */
  collectorVersion: number
  updatedAt: string
}

export type QuoteStance = 'quote' | 'agree' | 'disagree' | 'challenge' | 'note'

export interface QuoteAnnotation {
  id: string
  roundId: string
  agentId: AgentId
  quote: string
  prefix?: string
  suffix?: string
  /** 引用来自普通回答、求同存异对照还是行内会议纪要，用于回到正确的原文位置。 */
  source?: 'answer' | 'comparison' | 'minutes'
  /** 引用来自卡片内某次单席补充；缺省表示原始回答。 */
  supplementId?: string
  stance: QuoteStance
  note: string
  createdAt: string
  updatedAt: string
}

export interface Round {
  id: string
  prompt: string
  createdAt: string
  answers: Partial<Record<AgentId, Answer>>
  quotes?: QuoteAnnotation[]
  annotations?: QuoteAnnotation[]
  deletedAgentIds?: AgentId[]
  /** 本轮开始时的席位占用快照，换 AI 后仍能还原本轮 A/B/C 身份。 */
  seatCodes?: Partial<Record<AgentId, string>>
  /** 自由辩论开始时的红蓝方快照；各抒己见和投票不展示阵营。 */
  seatSides?: Partial<Record<AgentId, DebateSide>>
  /** 本轮开始时的席位昵称快照；改名后仍按当时昵称展示历史发言。 */
  seatNicknames?: Partial<Record<AgentId, string>>
  stage?: StoredDiscussionStage
  attachments?: AttachmentMeta[]
  moderation?: Synthesis
  /** 本轮独立的求同存异对照，不进入记录人共享纪要。 */
  comparison?: Synthesis
  analysis?: Synthesis
  verdict?: string
  userVerdict?: UserVerdict
  conclusion?: Conclusion
  /** 非空时表示本轮是会议纪要中某个问题的独立表决。 */
  minutesIssueId?: string
  /** 投票动作结束后返回的工作模式；旧投票记录缺省时返回自由辩论。 */
  returnStage?: 'think' | 'debate'
}

export type ProjectTemplateIcon = 'briefcase' | 'graduation' | 'flask' | 'product' | 'presentation' | 'lightbulb' | 'file'
export type ProjectOutputFormat = 'docx' | 'pptx' | 'md'

export interface ProjectTemplate {
  id: string
  name: string
  icon: ProjectTemplateIcon
  /** 一级标题表示成果文档，二级标题表示固定章节，不使用更深层级。 */
  outline: string
  summary: string
  outputFormats: ProjectOutputFormat[]
  /** 新建话题时按 A/B/C 席位自动带入的角色，会中仍可调整。 */
  seatRoles: Record<string, string>
  builtIn: boolean
  createdAt: string
  updatedAt: string
}

export interface Project {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  /** 创建项目时保存模板快照，后续模板修改或删除不影响历史项目。 */
  template?: ProjectTemplate
  pinnedAt?: string
  archivedAt?: string
}

export interface ContextBrief {
  version: number
  text: string
  updatedAt: string
  sourceRoundIds: string[]
  /** 共享纪要只能由用户指定的记录人撰写；没有该字段的旧纪要不得作为共享上下文发送。 */
  authorId?: AgentId
  /** 撰写时的记录人席位，换人后仍保留来源。 */
  authorSeat?: string
}

export interface SeatDelivery {
  briefVersion: number
  lastEventSeq: number
  mode?: DiscussionStage
  /** 首次席位说明、席位目录与研究目标的版本；一致时续问不再重复发送。 */
  setupKey?: string
  updatedAt: string
}

export type DiscussionActorType = 'user' | 'agent' | 'system'
export type DiscussionEventKind = 'message' | 'answer' | 'milestone'

export interface DiscussionEvent {
  id: string
  topicId: string
  seq: number
  createdAt: string
  actorType: DiscussionActorType
  actorId: 'user' | 'system' | AgentId
  seatCode: string
  /** 发言时的席位昵称；旧事件缺省时回退到所属轮次快照。 */
  seatNickname?: string
  stage: StoredDiscussionStage
  kind: DiscussionEventKind
  text: string
  html?: string
  quotes?: QuoteAnnotation[]
  roundId: string
  references: string[]
  contextVersion: number
  status: AnswerStatus
}

export type DiscussionEventDraft = Omit<DiscussionEvent, 'seq'> & { seq?: number }

export interface ContextPacket {
  prompt: string
  setupKey: string
  briefVersion: number
  includesBrief: boolean
  fullSnapshot: boolean
  independentFirstRound: boolean
  eventCount: number
  answerEventCount: number
  sourceSeatCodes: string[]
  throughEventSeq: number
  preview: string
}

export interface TopicBranchSource {
  topicId: string
  roundId: string
  agentId: AgentId
  quote: string
  prefix?: string
  suffix?: string
  source?: 'answer' | 'comparison' | 'minutes'
  supplementId?: string
}

export interface Topic {
  id: string
  projectId: string
  title: string
  createdAt: string
  updatedAt: string
  rounds: Round[]
  selectedAgentIds: AgentId[]
  /** 席位占用顺序，索引 0/1/2 分别对应 A/B/C；离开会议的席位仍保留编号。 */
  seatOrder?: AgentId[]
  /** 可选讨论角色，绑定 A/B/C 席位而不是 AI 模型。 */
  seatRoles?: Record<string, string>
  /** 面向用户的席位昵称，绑定 A/B/C 席位而不是 AI 模型。 */
  seatNicknames?: Record<string, string>
  /** 曾经使用过的昵称，仅用于说明同席身份；路由始终只认席位代号。 */
  seatNicknameHistory?: Record<string, string[]>
  /** 自由辩论的红蓝方，与角色和昵称相互独立。 */
  seatSides?: Record<string, DebateSide>
  /** 用户指定的记录人席位，换 AI 后职责不变。 */
  recorderSeat?: string
  activeStage: StoredDiscussionStage
  /** @deprecated 旧版首席模型，仅用于迁移 recorderSeat。 */
  chairmanId?: AgentId
  moderatorEnabled?: boolean
  contextBrief?: ContextBrief
  /** 记录人更新失败时阻止下一轮共享提问，直到成功重写纪要。 */
  contextBriefError?: string
  /** 当前议题独立的结构化会议纪要，随 Topic 一起写入 IndexedDB。 */
  minutes?: TopicMinutes
  deliveries?: Partial<Record<AgentId, SeatDelivery>>
  /** 从另一话题的选中原文创建分支时保留来源，不复制整段历史。 */
  parentTopicId?: string
  branchFrom?: TopicBranchSource
}

export interface AgentDefinition {
  id: AgentId
  shortName: string
  model: string
  color: string
  description: string
}

export interface ExtensionResult {
  ok: boolean
  error?: string
  round?: Round
  started?: boolean
  recoveringExisting?: boolean
  conversationRestored?: boolean
  titleFallback?: boolean
  roundId?: string
  session?: { rounds: Round[]; activeRound: Round | null }
  results?: Array<{ agentId: AgentId; ok: boolean; status?: string; error?: string }>
}
