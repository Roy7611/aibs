import type {
  AgentId,
  Answer,
  ContextBrief,
  ContextPacket,
  DiscussionEvent,
  DiscussionEventDraft,
  DiscussionStage,
  QuoteAnnotation,
  QuoteStance,
  Round,
  StoredDiscussionStage,
  Topic,
  VerdictDecision,
  VoteChoice,
} from '@/types'

export const AGENT_SEAT_CODES: Record<AgentId, string> = {
  deepseek: 'D',
  kimi: 'K',
  doubao: 'DB',
  qwen: 'Q',
  yuanbao: 'Y',
  chatgpt: 'GPT',
  claude: 'CL',
  google: 'G',
  gemini: 'GE',
}

export const DEFAULT_SEAT_NICKNAMES: Record<AgentId, string> = {
  deepseek: '老弟',
  kimi: '老K',
  doubao: '老豆',
  qwen: '阿Q',
  yuanbao: '阿宝',
  chatgpt: '阿GPT',
  claude: '阿CL',
  google: '老哥',
  gemini: '阿娟',
}

export function formatSeatTag(code: string): string {
  return `【${code}】`
}

export const AGENT_MODEL_NAMES: Record<AgentId, string> = {
  deepseek: 'DeepSeek',
  kimi: 'Kimi',
  doubao: '豆包',
  qwen: '通义千问',
  yuanbao: '腾讯元宝',
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  google: 'Google AI',
  gemini: 'Gemini',
}

const STAGE_NAMES: Record<StoredDiscussionStage, string> = {
  think: '各抒己见',
  debate: '自由辩论',
  vote: '投票表决',
  question: '我',
  answers: '众说',
  analysis: '异同',
  verdict: '裁决',
  summary: '总结',
}

export const VERDICT_DECISION_LABELS: Record<VerdictDecision, string> = {
  adopt: '采纳',
  reject: '否决',
  revise: '修改后采纳',
  discuss: '返回讨论',
}

export function normalizeDiscussionStage(stage?: StoredDiscussionStage): DiscussionStage {
  if (stage === 'analysis' || stage === 'debate') return 'debate'
  if (stage === 'verdict' || stage === 'summary' || stage === 'vote') return 'vote'
  return 'think'
}

export function parseVoteAnswer(answer?: Answer): { choice: VoteChoice; reason: string } | null {
  if (!answer || answer.status !== 'done' || !answer.text) return null
  const text = answer.text.trim()
  const voteMatch = text.match(/(?:表决|投票|选择|立场)\s*[:：]\s*(赞成|反对|弃权)/) || text.match(/^\s*(赞成|反对|弃权)(?:\s|$|[。，，])/m)
  if (!voteMatch) return null
  const choice = ({ 赞成: 'yes', 反对: 'no', 弃权: 'abstain' } as const)[voteMatch[1] as '赞成' | '反对' | '弃权']
  const reasonMatch = text.match(/理由\s*[:：]\s*([\s\S]+)/)
  const reason = (reasonMatch?.[1] || text.replace(voteMatch[0], '').trim() || '未说明理由。').trim()
  return { choice, reason }
}

export const QUOTE_STANCE_LABELS: Record<QuoteStance, string> = {
  quote: '引用',
  agree: '赞同',
  disagree: '反对',
  note: '记录',
}

export function formatQuotedQuestion(prompt: string, quotes: QuoteAnnotation[] = []): string {
  if (!quotes.length) return prompt
  const material = quotes.map((item, index) => [
    `【I 的引用 ${index + 1}｜${formatSeatTag(AGENT_SEAT_CODES[item.agentId])}｜${QUOTE_STANCE_LABELS[item.stance]}】`,
    `“${item.quote}”`,
    item.note.trim() ? `【I 的批注】\n${item.note.trim()}` : '',
  ].filter(Boolean).join('\n')).join('\n\n')
  return `${material}\n\n【I 的本轮发言】\n${prompt.trim() || '请回应以上引用。'}`
}

export function resolveMentionedAgents(text: string, available: AgentId[]): AgentId[] | null {
  const source = text.trimStart()
  // Leading or trailing standalone mentions route the message. A mention
  // inside a sentence (“按 @D 的意见讨论”) only refers to that viewpoint.
  if (/@All(?=\s|$|[，。！？；：,.!?;:])/i.test(source)) return available
  const aliases: Record<string, AgentId> = {
    d: 'deepseek', deepseek: 'deepseek',
    k: 'kimi', kimi: 'kimi',
    db: 'doubao', '豆包': 'doubao', doubao: 'doubao',
    q: 'qwen', '千问': 'qwen', '通义千问': 'qwen', qwen: 'qwen',
    y: 'yuanbao', '元宝': 'yuanbao', '腾讯元宝': 'yuanbao', yuanbao: 'yuanbao',
    gpt: 'chatgpt', chatgpt: 'chatgpt',
    cl: 'claude', claude: 'claude',
    g: 'google', 'google ai': 'google', google: 'google',
    ge: 'gemini', gemini: 'gemini',
  }
  const mentioned = new Set<AgentId>()
  const mentionSource = '@(Google AI|DeepSeek|ChatGPT|Claude|Doubao|Qwen|Yuanbao|Kimi|Gemini|通义千问|腾讯元宝|豆包|千问|元宝|Google|GPT|CL|DB|GE|D|K|Q|Y|G)(?=\\s|$|[，。！？；：,.!?;:])'
  const leadingPattern = new RegExp(`^${mentionSource}`, 'i')
  const addMention = (match: RegExpMatchArray) => {
    const agentId = aliases[match[1].toLowerCase()]
    if (agentId) mentioned.add(agentId)
  }

  let rest = source
  while (rest.startsWith('@')) {
    const match = rest.match(leadingPattern)
    if (!match) break
    addMention(match)
    rest = rest.slice(match[0].length)
    const separator = rest.match(/^(?:\s+|\s*[、,，]\s*)/)
    if (!separator) break
    rest = rest.slice(separator[0].length)
  }

  const trailingPattern = new RegExp(`(?:${mentionSource}(?:\\s*(?:[、,，]\\s*)?)?)+[。！？；：,.!?;:]*\\s*$`, 'i')
  const trailing = source.match(trailingPattern)?.[0]
  if (trailing) {
    for (const match of trailing.matchAll(new RegExp(mentionSource, 'gi'))) addMention(match)
  }
  return mentioned.size ? available.filter((id) => mentioned.has(id)) : null
}

export function createRoundEventDrafts(topicId: string, round: Round, contextVersion = 0, answerRecordedAt?: string): DiscussionEventDraft[] {
  const userEvent: DiscussionEventDraft = {
    id: `${round.id}:user`,
    topicId,
    createdAt: round.createdAt,
    actorType: 'user',
    actorId: 'user',
    seatCode: 'I',
    stage: normalizeDiscussionStage(round.stage),
    kind: round.stage === 'verdict' || round.stage === 'summary' || round.stage === 'vote' || round.userVerdict ? 'milestone' : 'message',
    text: formatQuotedQuestion(round.prompt, round.quotes),
    quotes: round.quotes,
    roundId: round.id,
    references: (round.quotes || []).map((item) => `${item.roundId}:${item.agentId}`),
    contextVersion,
    status: 'done',
  }
  const answerEvents = Object.entries(round.answers).flatMap(([agentId, answer]) => {
    if (!answer || (answer.status !== 'done' && answer.status !== 'error')) return []
    const id = agentId as AgentId
    return [{
      id: `${round.id}:${id}`,
      topicId,
      createdAt: answerRecordedAt || round.createdAt,
      actorType: 'agent' as const,
      actorId: id,
      seatCode: AGENT_SEAT_CODES[id],
      stage: normalizeDiscussionStage(round.stage),
      kind: round.stage === 'analysis' || round.stage === 'summary' || round.stage === 'vote' ? 'milestone' as const : 'answer' as const,
      text: answer.text || answer.error || '',
      html: answer.html || '',
      roundId: round.id,
      references: [userEvent.id],
      contextVersion,
      status: answer.status,
    }]
  })
  const moderationEvents = round.moderation ? [{
    id: `${round.id}:moderation`,
    topicId,
    createdAt: round.moderation.createdAt,
    actorType: 'agent' as const,
    actorId: round.moderation.chairmanId,
    seatCode: AGENT_SEAT_CODES[round.moderation.chairmanId],
    stage: 'debate' as const,
    kind: 'milestone' as const,
    text: round.moderation.text,
    html: round.moderation.html || '',
    roundId: round.id,
    references: [userEvent.id, ...answerEvents.map((event) => event.id)],
    contextVersion,
    status: 'done' as const,
  }] : []
  const annotationEvents = (round.annotations || []).map((annotation) => ({
    id: `${round.id}:annotation:${annotation.id}`,
    topicId,
    createdAt: annotation.updatedAt,
    actorType: 'user' as const,
    actorId: 'user' as const,
    seatCode: 'I',
    stage: normalizeDiscussionStage(round.stage),
    kind: 'message' as const,
    text: formatQuotedQuestion('记录一条批注。', [{ ...annotation, stance: annotation.stance === 'quote' ? 'note' : annotation.stance }]),
    quotes: [annotation],
    roundId: round.id,
    references: [`${annotation.roundId}:${annotation.agentId}`],
    contextVersion,
    status: 'done' as const,
  }))
  return [userEvent, ...answerEvents, ...annotationEvents, ...moderationEvents]
}

function clip(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text
  return `${text.slice(0, maxLength)}\n…［本段在发送材料中截断，完整原文仍保存在本地事件记录中］`
}

function answerText(round: Round): string {
  return Object.entries(round.answers)
    .filter(([, answer]) => answer?.status === 'done' && answer.text)
    .map(([id, answer]) => `${formatSeatTag(AGENT_SEAT_CODES[id as AgentId])}：\n${answer?.text || ''}`)
    .join('\n\n')
}

export function deriveContextBrief(topic: Topic, previous?: ContextBrief): ContextBrief {
  const roundsAt = (stage: DiscussionStage) => topic.rounds.filter((round) => normalizeDiscussionStage(round.stage) === stage)
  const background = roundsAt('think').map((round) => round.prompt).filter(Boolean)
  const decisions = roundsAt('vote').map((round) => {
    if (round.userVerdict) {
      return `${VERDICT_DECISION_LABELS[round.userVerdict.decision]}：${round.userVerdict.note || '无补充说明'}`
    }
    return round.verdict || ''
  }).filter(Boolean)
  const analyses = roundsAt('debate').map((round) => `追问：${round.prompt}\n${answerText(round)}${round.moderation ? `\n主持小结：\n${round.moderation.text}` : ''}`).filter((text) => text.trim())
  const summaries = roundsAt('vote').map((round) => round.conclusion?.markdown || '').filter(Boolean)
  const section = (title: string, items: string[], limit: number) => `## ${title}\n${items.length ? clip(items.join('\n\n'), limit) : '暂无'}`
  const text = [
    `# 研究目标\n${topic.title || '尚未命名'}`,
    section('用户背景与问题', background, 5000),
    section('用户已确认的裁决', decisions, 5000),
    section('近期异同分析', analyses.slice(-6), 8000),
    section('阶段成果', summaries.slice(-3), 5000),
  ].join('\n\n')
  const sourceRoundIds = topic.rounds.filter((round) => normalizeDiscussionStage(round.stage) !== 'think' || !!round.conclusion || !!round.userVerdict).map((round) => round.id)
  if (previous && previous.text === text) return { ...previous, sourceRoundIds }
  return {
    version: (previous?.version || 0) + 1,
    text,
    updatedAt: new Date().toISOString(),
    sourceRoundIds,
  }
}

function formatEvent(event: DiscussionEvent): string {
  const body = clip(event.text || (event.status === 'error' ? '本次回答失败。' : '无文字内容'), 14000)
  const seatCode = event.actorType === 'user' ? 'I' : event.seatCode
  return `### #${event.seq}｜${formatSeatTag(seatCode)}｜${STAGE_NAMES[event.stage]}｜${event.createdAt}\n${body}`
}

function selectEventsForPrompt(events: DiscussionEvent[], budget = 30000): { events: DiscussionEvent[]; omitted: number } {
  const total = events.reduce((sum, event) => sum + formatEvent(event).length + 2, 0)
  if (total <= budget) return { events, omitted: 0 }
  const selected: DiscussionEvent[] = []
  let used = 0
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const length = formatEvent(events[index]).length + 2
    if (used + length > budget) continue
    selected.unshift(events[index])
    used += length
  }
  return { events: selected, omitted: events.length - selected.length }
}

function seatNickname(topic: Topic, agentId: AgentId): string {
  return String(topic.seatNicknames?.[agentId] || DEFAULT_SEAT_NICKNAMES[agentId]).replace(/\s+/g, ' ').trim().slice(0, 12) || DEFAULT_SEAT_NICKNAMES[agentId]
}

export function buildContextPackets(
  topic: Topic,
  question: string,
  selected: AgentId[],
  events: DiscussionEvent[],
  currentUserEvent: DiscussionEvent,
): Record<AgentId, ContextPacket> {
  const aiBrief = topic.contextBrief?.authorId ? topic.contextBrief : undefined
  const briefVersion = aiBrief?.version || topic.contextBrief?.version || 0
  const mode = normalizeDiscussionStage(currentUserEvent.stage)
  const previousEvents = events.filter((event) => event.id !== currentUserEvent.id && event.seq < currentUserEvent.seq && event.status !== 'error')
  const directory = `${formatSeatTag('I')}=我（用户）\n${topic.selectedAgentIds.map((id) => `${formatSeatTag(AGENT_SEAT_CODES[id])}=${seatNickname(topic, id)}`).join('\n')}\n昵称只用于称呼，不代表能力、资历或权威高低。`
  const topicTitle = String(topic.title || '').trim()
  const goalSection = topicTitle && topicTitle !== '新话题' && !question.includes(topicTitle) ? `【研究目标】\n${topicTitle}` : ''
  const packets = {} as Record<AgentId, ContextPacket>

  for (const agentId of selected) {
    const delivery = topic.deliveries?.[agentId]
    const setupKey = JSON.stringify([topicTitle, directory])
    const reuseSetup = !!delivery?.setupKey && delivery.setupKey === setupKey
    const setupSection = reuseSetup ? '' : `你是 AI 头脑风暴中的固定席位 ${formatSeatTag(AGENT_SEAT_CODES[agentId])}，昵称“${seatNickname(topic, agentId)}”。\n【席位代号】\n${directory}`
    const currentGoalSection = reuseSetup ? '' : goalSection

    if (mode !== 'think') {
      const reuseBrief = !!aiBrief && !!delivery && delivery.mode !== 'think' && delivery.briefVersion === aiBrief.version
      const allVerdictEvents = previousEvents.filter((event) => event.actorType === 'user' && normalizeDiscussionStage(event.stage) === 'vote' && event.kind === 'milestone')
      // 新版完整纪要已经包含用户裁决；只有沿用旧纪要时才补新增裁决。
      const verdictEvents = reuseBrief ? allVerdictEvents.filter((event) => event.seq > delivery!.lastEventSeq) : []
      const modeChanged = delivery?.mode !== mode
      const showModeInstruction = modeChanged || !reuseSetup
      const modeInstruction = mode === 'debate'
        ? '当前处于自由辩论模式。首席 AI 的共享纪要是唯一共享上下文；针对其中的观点评价、反驳或补充依据，引用时必须使用【D】这种完整席位标记，不要只写 D，也不要代替用户裁决。'
        : '当前处于投票表决模式。各席位独立投票，其他席位本轮选票均未提供，禁止跟风或猜测别人的选择。'
      const sections = [
        setupSection,
        showModeInstruction ? modeInstruction : '',
        currentGoalSection,
        aiBrief
          ? reuseBrief
            ? `【共享纪要引用】\n沿用本对话此前的首席 ${formatSeatTag(AGENT_SEAT_CODES[aiBrief.authorId!])}纪要 v${aiBrief.version}，原文不重复发送。\n如当前对话中看不到该纪要，请明确说明，不要编造。`
            : `【首席 ${formatSeatTag(AGENT_SEAT_CODES[aiBrief.authorId!])}的共享纪要 v${aiBrief.version}】\n${aiBrief.text}`
          : '【首席 AI 共享纪要】\n暂不可用。不要虚构其他席位观点。',
        verdictEvents.length ? `【新增用户裁决原文】\n${verdictEvents.map(formatEvent).join('\n\n')}` : '',
        `【I（用户）的${mode === 'vote' ? '本轮表决项' : '本轮问题'}】\n${question}`,
        mode === 'vote'
          ? '【表决格式】\n只输出两行：\n第一行必须是“表决：赞成”“表决：反对”或“表决：弃权”。\n第二行写“理由：你的判断依据”。\n信息不足时选择弃权，不要输出其他席位可能的投票。'
          : showModeInstruction ? '【回答要求】\n请直接回答本轮问题。首席纪要未涵盖的信息不得编造；需要查看原文时明确说明。' : '',
      ].filter(Boolean)
      packets[agentId] = {
        prompt: sections.join('\n\n'),
        setupKey,
        briefVersion,
        includesBrief: !!aiBrief && !reuseBrief,
        fullSnapshot: false,
        independentFirstRound: false,
        eventCount: verdictEvents.length,
        answerEventCount: 0,
        sourceSeatCodes: [],
        throughEventSeq: currentUserEvent.seq,
        preview: aiBrief
          ? `${AGENT_SEAT_CODES[agentId]}｜${reuseBrief ? '沿用' : '首席'}纪要 v${aiBrief.version}${verdictEvents.length ? '＋新增裁决' : ''}${mode === 'vote' ? '＋独立投票' : '＋本轮问题'}`
          : `${AGENT_SEAT_CODES[agentId]}｜等待首席纪要`,
      }
      continue
    }

    const hasOwnThinkAnswers = previousEvents.some((event) => event.actorType === 'agent' && event.actorId === agentId && event.status === 'done' && normalizeDiscussionStage(event.stage) === 'think')
    const independentFirstRound = !delivery && !hasOwnThinkAnswers
    const fullSnapshot = !delivery && !independentFirstRound
    const candidates = independentFirstRound ? previousEvents.filter((event) => {
      if (event.actorType !== 'user' || normalizeDiscussionStage(event.stage) !== 'think') return false
      const addressed = resolveMentionedAgents(event.text, topic.selectedAgentIds)
      return !addressed || addressed.includes(agentId)
    }) : previousEvents.filter((event) => {
      if (normalizeDiscussionStage(event.stage) !== 'think') return false
      if (event.actorType === 'agent') {
        // 成功回答已经存在于该席位的网页对话中，续问不再回显它自己的答案。
        return fullSnapshot && event.actorId === agentId && event.status === 'done'
      }
      if (event.actorType !== 'user') return false
      const addressed = resolveMentionedAgents(event.text, topic.selectedAgentIds)
      if (addressed && !addressed.includes(agentId)) return false
      return fullSnapshot || !delivery || event.seq > delivery.lastEventSeq
    })
    const { events: includedEvents, omitted } = selectEventsForPrompt(candidates)
    const answerEvents = includedEvents.filter((event) => event.actorType === 'agent' && event.status === 'done')
    const sourceSeatCodes = [...new Set(answerEvents.map((event) => event.seatCode))]
    const modeChanged = delivery?.mode !== 'think'
    const showGuide = !reuseSetup || modeChanged
    const sections = [
      setupSection,
      showGuide ? `当前处于各抒己见模式，只根据你与 ${formatSeatTag('I')} 的独立问答继续思考；不要假设自己看过其他席位的回答。` : '',
      currentGoalSection,
    ]
    if (includedEvents.length) {
      if (independentFirstRound || fullSnapshot) sections.push('【独立上下文】\n下面仅补充你与 I 的相关问答，不包含其他席位观点，也不是首席共享纪要。')
      if (omitted) sections.push(`【材料说明】\n为控制长度，本次省略较早的 ${omitted} 条独立问答；完整记录仍在本地。`)
      const snapshotLabel = independentFirstRound ? '本话题与你相关的独立提问' : fullSnapshot ? '你的独立问答原文快照' : '新增独立提问'
      sections.push(`【${snapshotLabel}】\n${includedEvents.map(formatEvent).join('\n\n')}`)
    }
    sections.push(`【I（用户）的本轮问题】\n${question}`)
    if (showGuide) sections.push('【回答要求】\n请直接回答本轮问题。材料不足时明确说明，不要虚构他人的观点。')
    const preview = independentFirstRound
      ? `${AGENT_SEAT_CODES[agentId]}｜独立首轮＋${includedEvents.length} 条相关提问＋本轮问题`
      : fullSnapshot
        ? `${AGENT_SEAT_CODES[agentId]}｜独立上下文＋${includedEvents.length} 条相关问答＋本轮问题`
        : includedEvents.length
          ? `${AGENT_SEAT_CODES[agentId]}｜新增 ${includedEvents.length} 条独立提问＋本轮问题`
          : `${AGENT_SEAT_CODES[agentId]}｜续问，仅发送本轮问题`

    packets[agentId] = {
      prompt: sections.filter(Boolean).join('\n\n'),
      setupKey,
      briefVersion,
      includesBrief: false,
      fullSnapshot,
      independentFirstRound,
      eventCount: includedEvents.length,
      answerEventCount: answerEvents.length,
      sourceSeatCodes,
      throughEventSeq: currentUserEvent.seq,
      preview,
    }
  }
  return packets
}

export function buildDebateModerationPrompt(round: Round, previousBrief?: ContextBrief, previousModeration?: { text: string }): string {
  const previousText = previousBrief?.authorId ? previousBrief.text : previousModeration?.text || ''
  return [
    '你是 AI 头脑风暴的首席席位，负责撰写并滚动更新唯一的共享上下文。你不是裁判，不得替【I】（用户）决定采纳或否决任何方案。',
    '程序只提供原始发言并保存你的纪要，不会代写或改写共享上下文。下一轮回答席将收到你的纪要，而不是整段历史记录，因此你必须准确保留关键立场、理由、分歧和用户裁决。',
    previousText ? `【上一版首席纪要】\n${previousText}` : '【上一版首席纪要】\n暂无。请根据本轮原始材料建立第一版。',
    `【本轮议题原文】\n${round.prompt}`,
    `【本轮各方原文】\n${answerText(round) || '暂无有效发言'}`,
    `【I 的引用批注】\n${(round.annotations || []).map((item) => formatQuotedQuestion('仅记录，不代表各方共识。', [item])).join('\n\n') || '暂无'}`,
    '【首席纪要任务】\n核对各方原文，合并上一版中仍然有效的信息，删除已解决或不再相关的内容。不要引入原文没有的新论点，不要虚构共识，不要把网页验证码、同步失败等技术故障当成观点。输出不超过 1600 字的 Markdown，严格使用以下五个二级标题：\n## 研究目标与当前问题\n保留研究目标、当前约束和本轮最值得继续的问题。\n## 用户确认与裁决\n只写 I 明确确认的事实、约束或裁决；没有就写“暂无”。AI 的建议不得写成用户已确认。\n## 各方关键立场与依据\n用【D】/【K】/【Q】等完整席位标记准确保留仍重要的不同立场、核心理由和必要原文依据。\n## 共识与核心分歧\n分别列明真正形成的共识和尚未解决的分歧；不得投票或判定胜负。\n## 下一步与所需证据\n列出仍需核实的事实、证据和下一轮最值得集中讨论的问题。某节没有内容就写“暂无”，不要添加模板化收尾。',
  ].join('\n\n')
}
