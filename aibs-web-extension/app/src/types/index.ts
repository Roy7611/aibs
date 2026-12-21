export type AgentId = 'deepseek' | 'kimi' | 'doubao' | 'qwen' | 'yuanbao' | 'chatgpt' | 'claude' | 'google' | 'gemini'
export type DiscussionStage = 'think' | 'debate' | 'vote'
export type LegacyDiscussionStage = 'question' | 'answers' | 'analysis' | 'verdict' | 'summary'
export type StoredDiscussionStage = DiscussionStage | LegacyDiscussionStage
export type AnswerStatus = 'idle' | 'running' | 'done' | 'error'
export type AnswerPhase = 'connecting' | 'thinking' | 'streaming'
export type VoteChoice = 'yes' | 'no' | 'abstain'
export type VerdictDecision = 'adopt' | 'reject' | 'revise' | 'discuss'

export interface Answer {
  status: AnswerStatus
  text: string
  html: string
  error: string
  url: string
  /** 网页实时进度；旧记录没有该字段时由状态和正文推断。 */
  phase?: AnswerPhase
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
  decidedAt: string
}

export type QuoteStance = 'quote' | 'agree' | 'disagree' | 'note'

export interface QuoteAnnotation {
  id: string
  roundId: string
  agentId: AgentId
  quote: string
  prefix?: string
  suffix?: string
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
  stage?: StoredDiscussionStage
  attachments?: AttachmentMeta[]
  moderation?: Synthesis
  analysis?: Synthesis
  verdict?: string
  userVerdict?: UserVerdict
  conclusion?: Conclusion
}

export interface Project {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  pinnedAt?: string
  archivedAt?: string
}

export interface ContextBrief {
  version: number
  text: string
  updatedAt: string
  sourceRoundIds: string[]
  /** 共享纪要只能由首席 AI 撰写；没有该字段的旧纪要不得作为共享上下文发送。 */
  authorId?: AgentId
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

export interface Topic {
  id: string
  projectId: string
  title: string
  createdAt: string
  updatedAt: string
  rounds: Round[]
  selectedAgentIds: AgentId[]
  seatOrder?: AgentId[]
  /** 当前话题中对外使用的匿名席位昵称；真实模型名只显示给本地用户。 */
  seatNicknames?: Partial<Record<AgentId, string>>
  activeStage: StoredDiscussionStage
  chairmanId?: AgentId
  moderatorEnabled?: boolean
  contextBrief?: ContextBrief
  /** 首席更新失败时阻止下一轮共享提问，直到首席成功重写纪要。 */
  contextBriefError?: string
  deliveries?: Partial<Record<AgentId, SeatDelivery>>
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
  roundId?: string
  session?: { rounds: Round[]; activeRound: Round | null }
  results?: Array<{ agentId: AgentId; ok: boolean; error?: string }>
}
