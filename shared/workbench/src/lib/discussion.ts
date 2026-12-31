import type {
  AgentId,
  Answer,
  ContextBrief,
  ContextPacket,
  DebateSide,
  DiscussionEvent,
  DiscussionEventDraft,
  DiscussionStage,
  QuoteAnnotation,
  QuoteStance,
  ProjectTemplate,
  Round,
  StoredDiscussionStage,
  Topic,
  VerdictDecision,
  VoteChoice,
} from '@/types'

const LEGACY_AGENT_SEAT_CODES: Record<AgentId, string> = {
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

export function formatSeatTag(code: string, nickname = ''): string {
  const cleanNickname = nickname.replace(/[`\r\n]/g, '').trim()
  return cleanNickname && code !== 'I' ? `\`${code}·${cleanNickname}\`` : `【${code}】`
}

export function seatCodeAt(index: number): string {
  // I 已保留给“我（用户）”，AI 席位从 A-H 后跳到 J，避免第九席与用户混淆。
  const codes = 'ABCDEFGHJKLMNOPQRSTUVWXYZ'
  return index >= 0 && index < codes.length ? codes[index] : `S${index + 1}`
}

export function topicSeatOrder(topic: Topic): AgentId[] {
  return topic.seatOrder?.length ? topic.seatOrder : topic.selectedAgentIds
}

export function seatCodeForAgent(topic: Topic, agentId: AgentId, round?: Round): string {
  const snapshot = round?.seatCodes?.[agentId]
  if (snapshot) return snapshot
  return seatCodeAt(topicSeatOrder(topic).indexOf(agentId))
}

export function agentAtSeat(topic: Topic, seatCode: string): AgentId | undefined {
  return topic.selectedAgentIds.find((id) => seatCodeForAgent(topic, id) === seatCode)
}

export function seatRole(topic: Topic, seatCode: string): string {
  return String(topic.seatRoles?.[seatCode] || '').trim()
}

export function seatNickname(topic: Topic, seatCode: string, round?: Round): string {
  if (round?.seatNicknames) {
    const snapshot = Object.entries(round.seatNicknames).find(([agentId]) => seatCodeForAgent(topic, agentId as AgentId, round) === seatCode)
    if (snapshot) return String(snapshot[1] || '').trim()
  }
  return String(topic.seatNicknames?.[seatCode] || '').trim()
}

export function seatSide(topic: Topic, seatCode: string): DebateSide | undefined {
  return topic.seatSides?.[seatCode]
}

export function snapshotSeatSides(topic: Topic): Partial<Record<AgentId, DebateSide>> {
  return Object.fromEntries(topic.selectedAgentIds.flatMap((id) => {
    const side = seatSide(topic, seatCodeForAgent(topic, id))
    return side ? [[id, side] as const] : []
  }))
}

export function recorderAgentId(topic: Topic): AgentId {
  return agentAtSeat(topic, topic.recorderSeat || '') || topic.selectedAgentIds[0]
}

export function snapshotSeatCodes(topic: Topic): Partial<Record<AgentId, string>> {
  return Object.fromEntries(topicSeatOrder(topic).map((id, index) => [id, seatCodeAt(index)]))
}

export function snapshotSeatNicknames(topic: Topic): Partial<Record<AgentId, string>> {
  return Object.fromEntries(topicSeatOrder(topic).flatMap((id, index) => {
    const nickname = seatNickname(topic, seatCodeAt(index))
    return nickname ? [[id, nickname] as const] : []
  }))
}

export function normalizeDiscussionEvents(topic: Topic, events: DiscussionEvent[]): DiscussionEvent[] {
  return events.map((event) => {
    if (event.actorType !== 'agent') return event
    const agentId = event.actorId as AgentId
    if (event.seatCode !== LEGACY_AGENT_SEAT_CODES[agentId]) return event
    const round = topic.rounds.find((item) => item.id === event.roundId)
    return { ...event, seatCode: seatCodeForAgent(topic, agentId, round) }
  })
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
  custom: '我的意见',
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
  challenge: '质疑',
  note: '记录',
}

export function formatQuotedQuestion(prompt: string, quotes: QuoteAnnotation[] = [], topic: Topic): string {
  if (!quotes.length) return prompt
  const material = quotes.map((item, index) => {
    const sourceRound = topic.rounds.find((round) => round.id === item.roundId)
    const seatCode = seatCodeForAgent(topic, item.agentId, sourceRound)
    return [
    `【I 的引用 ${index + 1}｜${formatSeatTag(seatCode, seatNickname(topic, seatCode, sourceRound))}｜${QUOTE_STANCE_LABELS[item.stance]}】`,
    `“${item.quote}”`,
    item.note.trim() ? `【I 的批注】\n${item.note.trim()}` : '',
    ].filter(Boolean).join('\n')
  }).join('\n\n')
  return `${material}\n\n【I 的本轮发言】\n${prompt.trim() || '请回应以上引用。'}`
}

export function resolveMentionedAgents(text: string, available: AgentId[], topic: Topic): AgentId[] | null {
  const source = text.trimStart()
  // Leading or trailing standalone mentions route the message. A mention
  // inside a sentence (“按 @A 的意见讨论”) only refers to that viewpoint.
  if (/@All(?=\s|$|[，。！？；：,.!?;:])/i.test(source)) return available
  const aliases: Record<string, AgentId> = {
    deepseek: 'deepseek', kimi: 'kimi', doubao: 'doubao', '豆包': 'doubao',
    qwen: 'qwen', '千问': 'qwen', '通义千问': 'qwen',
    yuanbao: 'yuanbao', '元宝': 'yuanbao', '腾讯元宝': 'yuanbao',
    chatgpt: 'chatgpt', claude: 'claude', google: 'google', 'google ai': 'google', gemini: 'gemini',
  }
  const seatAliases: Record<string, AgentId> = {}
  for (const id of available) {
    const code = seatCodeForAgent(topic, id).toLowerCase()
    aliases[code] = id
    seatAliases[code] = id
  }
  const escapeToken = (token: string) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const tokens = Object.keys(aliases).sort((a, b) => b.length - a.length).map(escapeToken).join('|')
  const seatTokens = Object.keys(seatAliases).sort((a, b) => b.length - a.length).map(escapeToken).join('|')
  const nicknameSuffix = '(?:\\s*·\\s*[^\\s@`，。！？；：,.!?;:]+)?'
  // 昵称只是代号后的可读后缀，不作为独立别名；因此 @老K 永远不会路由。
  const atMention = `@(${tokens})${nicknameSuffix}`
  const taggedSeat = seatTokens ? `\`(${seatTokens})${nicknameSuffix}\`` : '(?!)'
  const mentionSource = `(?:${atMention}|${taggedSeat})(?=\\s|$|[，。！？；：,.!?;:])`
  const leadingPattern = new RegExp(`^${mentionSource}`, 'i')
  const addMention = (match: RegExpMatchArray) => {
    const token = match[1] || match[2]
    const agentId = aliases[token?.toLowerCase()]
    if (agentId && available.includes(agentId)) mentioned.add(agentId)
  }
  const mentioned = new Set<AgentId>()

  let rest = source
  while (rest.startsWith('@') || rest.startsWith('`')) {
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

const SUPPLEMENT_EVENT_LABELS = { followup: '追问', explain: '解释', verify: '求证' } as const

export function createRoundEventDrafts(topic: Topic, round: Round, contextVersion = 0, answerRecordedAt?: string): DiscussionEventDraft[] {
  const topicId = topic.id
  const userEvent: DiscussionEventDraft = {
    id: `${round.id}:user`,
    topicId,
    createdAt: round.createdAt,
    actorType: 'user',
    actorId: 'user',
    seatCode: 'I',
    stage: normalizeDiscussionStage(round.stage),
    kind: round.stage === 'verdict' || round.stage === 'summary' || round.stage === 'vote' || round.userVerdict ? 'milestone' : 'message',
    text: formatQuotedQuestion(round.prompt, round.quotes, topic),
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
      seatCode: seatCodeForAgent(topic, id, round),
      seatNickname: seatNickname(topic, seatCodeForAgent(topic, id, round), round),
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
  const supplementEvents = Object.entries(round.answers).flatMap(([agentId, answer]) => {
    const id = agentId as AgentId
    return (answer?.supplements || []).flatMap((supplement) => {
      if (supplement.answer.status !== 'done' && supplement.answer.status !== 'error') return []
      const label = SUPPLEMENT_EVENT_LABELS[supplement.kind]
      return [{
        id: `${round.id}:${id}:supplement:${supplement.id}`,
        topicId,
        createdAt: supplement.updatedAt,
        actorType: 'agent' as const,
        actorId: id,
        seatCode: seatCodeForAgent(topic, id, round),
        seatNickname: seatNickname(topic, seatCodeForAgent(topic, id, round), round),
        stage: normalizeDiscussionStage(round.stage),
        kind: 'answer' as const,
        text: `【单席${label}｜选中原文】\n${supplement.quote}\n\n【指令】\n${supplement.instruction}\n\n【补充结果】\n${supplement.answer.text || supplement.answer.error || ''}`,
        html: supplement.answer.html || '',
        roundId: round.id,
        references: [`${round.id}:${id}`],
        contextVersion,
        status: supplement.answer.status,
      }]
    })
  })
  const moderationEvents = round.moderation ? [{
    id: `${round.id}:moderation`,
    topicId,
    createdAt: round.moderation.createdAt,
    actorType: 'agent' as const,
    actorId: round.moderation.chairmanId,
    seatCode: round.moderation.seatCode || seatCodeForAgent(topic, round.moderation.chairmanId, round),
    seatNickname: seatNickname(topic, round.moderation.seatCode || seatCodeForAgent(topic, round.moderation.chairmanId, round), round),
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
    text: formatQuotedQuestion('记录一条批注。', [{ ...annotation, stance: annotation.stance === 'quote' ? 'note' : annotation.stance }], topic),
    quotes: [annotation],
    roundId: round.id,
    references: [annotation.supplementId ? `${annotation.roundId}:${annotation.agentId}:supplement:${annotation.supplementId}` : `${annotation.roundId}:${annotation.agentId}`],
    contextVersion,
    status: 'done' as const,
  }))
  return [userEvent, ...answerEvents, ...supplementEvents, ...annotationEvents, ...moderationEvents]
}

function clip(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text
  return `${text.slice(0, maxLength)}\n…［本段在发送材料中截断，完整原文仍保存在本地事件记录中］`
}

function answerText(topic: Topic, round: Round): string {
  return Object.entries(round.answers)
    .filter(([, answer]) => answer?.status === 'done' && answer.text)
    .map(([id, answer]) => {
      const seatCode = seatCodeForAgent(topic, id as AgentId, round)
      const original = `${formatSeatTag(seatCode, seatNickname(topic, seatCode, round))}：\n${answer?.text || ''}`
      const supplements = (answer?.supplements || [])
        .filter((item) => item.answer.status === 'done' && item.answer.text.trim())
        .map((item) => `${formatSeatTag(seatCode, seatNickname(topic, seatCode, round))}的单席${SUPPLEMENT_EVENT_LABELS[item.kind]}：\n选中原文：${item.quote}\n${item.answer.text}`)
      return [original, ...supplements].join('\n\n')
    })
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
  const analyses = roundsAt('debate').map((round) => `追问：${round.prompt}\n${answerText(topic, round)}${round.moderation ? `\n主持小结：\n${round.moderation.text}` : ''}`).filter((text) => text.trim())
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

function formatEvent(event: DiscussionEvent, topic?: Topic): string {
  const body = clip(event.text || (event.status === 'error' ? '本次回答失败。' : '无文字内容'), 14000)
  const seatCode = event.actorType === 'user' ? 'I' : event.seatCode
  const round = topic?.rounds.find((item) => item.id === event.roundId)
  const nickname = topic && event.actorType === 'agent' ? event.seatNickname ?? seatNickname(topic, seatCode, round) : ''
  return `### #${event.seq}｜${formatSeatTag(seatCode, nickname)}｜${STAGE_NAMES[event.stage]}｜${event.createdAt}\n${body}`
}

function selectEventsForPrompt(events: DiscussionEvent[], topic: Topic, budget = 30000): { events: DiscussionEvent[]; omitted: number } {
  const total = events.reduce((sum, event) => sum + formatEvent(event, topic).length + 2, 0)
  if (total <= budget) return { events, omitted: 0 }
  const selected: DiscussionEvent[] = []
  let used = 0
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const length = formatEvent(events[index], topic).length + 2
    if (used + length > budget) continue
    selected.unshift(events[index])
    used += length
  }
  return { events: selected, omitted: events.length - selected.length }
}

function seatDirectory(topic: Topic, includeSides = false): string {
  const recorderSeat = topic.recorderSeat || seatCodeForAgent(topic, recorderAgentId(topic))
  return [
    `${formatSeatTag('I')}=我（用户）`,
    ...topic.selectedAgentIds.map((id) => {
      const code = seatCodeForAgent(topic, id)
      const nickname = seatNickname(topic, code)
      const role = seatRole(topic, code)
      const side = includeSides ? seatSide(topic, code) : undefined
      const history = [...new Set((topic.seatNicknameHistory?.[code] || []).map((item) => item.trim()).filter((item) => item && item !== nickname))]
      const historyNote = history.length
        ? `，历史昵称${history.map((item) => `“${item}”`).join('、')}仍属于本席位；@${code}、@${code} · ${nickname || code} 和 \`${code} · ${history[0]}\` 都指 ${code}，不能仅凭昵称路由`
        : ''
      return `${formatSeatTag(code, nickname)}=席位 ${code}，昵称“${nickname || code}”${role ? `，角色“${role}”` : '，未限定角色'}${side ? `，${side === 'red' ? '红方' : '蓝方'}` : ''}${code === recorderSeat ? '，会议记录人' : ''}${historyNote}`
    }),
  ].join('\n')
}

function projectTemplateSection(projectTemplate?: ProjectTemplate): string {
  if (!projectTemplate) return ''
  return [
    '【项目成果模板】',
    `模板名称：${projectTemplate.name}`,
    `内容概要：${projectTemplate.summary}`,
    `首选成果格式：${projectTemplate.outputFormats.map((format) => format.toUpperCase()).join('、')}`,
    `成果目录：\n${projectTemplate.outline}`,
    '讨论和纪要应服务于上述成果的持续演进，但不得为了填入目录而虚构内容。',
  ].join('\n')
}

export function buildContextPackets(
  topic: Topic,
  question: string,
  selected: AgentId[],
  events: DiscussionEvent[],
  currentUserEvent: DiscussionEvent,
  projectTemplate?: ProjectTemplate,
): Record<AgentId, ContextPacket> {
  const aiBrief = topic.contextBrief?.authorId ? topic.contextBrief : undefined
  const briefVersion = aiBrief?.version || topic.contextBrief?.version || 0
  const mode = normalizeDiscussionStage(currentUserEvent.stage)
  const previousEvents = normalizeDiscussionEvents(topic, events).filter((event) => event.id !== currentUserEvent.id && event.seq < currentUserEvent.seq && event.status !== 'error')
  const directory = seatDirectory(topic)
  const debateSideSection = mode === 'debate' ? `【本轮辩论阵营】\n${topic.selectedAgentIds.map((id) => {
    const code = seatCodeForAgent(topic, id)
    const side = seatSide(topic, code)
    return `${formatSeatTag(code, seatNickname(topic, code))}=${side === 'red' ? '红方' : side === 'blue' ? '蓝方' : '未分配'}`
  }).join('\n')}` : ''
  const templateSection = projectTemplateSection(projectTemplate)
  const templateKey = projectTemplate ? [projectTemplate.id, projectTemplate.name, projectTemplate.summary, projectTemplate.outline, projectTemplate.outputFormats] : null
  const topicTitle = String(topic.title || '').trim()
  const goalSection = topicTitle && topicTitle !== '新话题' && !question.includes(topicTitle) ? `【研究目标】\n${topicTitle}` : ''
  const packets = {} as Record<AgentId, ContextPacket>

  for (const agentId of selected) {
    const delivery = topic.deliveries?.[agentId]
    const seatCode = seatCodeForAgent(topic, agentId)
    const nickname = seatNickname(topic, seatCode)
    const role = seatRole(topic, seatCode)
    const setupKey = JSON.stringify([topicTitle, directory, templateKey])
    const reuseSetup = !!delivery?.setupKey && delivery.setupKey === setupKey
    const setupSection = reuseSetup ? '' : [
      `你是本场圆桌会议的席位 ${formatSeatTag(seatCode, nickname)}。${role ? `你的讨论角色是“${role}”，请从该职责出发分析，但仍须基于事实。` : '你未被限定特定角色，请独立分析。'}\n【席位与职责】\n${directory}\n引用席位时必须使用目录中的完整 Markdown 行内标记，例如 \`A·老弟\`；不要只写 A，也不要省略反引号。`,
      templateSection,
    ].filter(Boolean).join('\n\n')
    const currentGoalSection = reuseSetup ? '' : goalSection

    if (mode !== 'think') {
      const reuseBrief = !!aiBrief && !!delivery && delivery.mode !== 'think' && delivery.briefVersion === aiBrief.version
      const allVerdictEvents = previousEvents.filter((event) => event.actorType === 'user' && normalizeDiscussionStage(event.stage) === 'vote' && event.kind === 'milestone')
      // 新版完整纪要已经包含用户裁决；只有沿用旧纪要时才补新增裁决。
      const verdictEvents = reuseBrief ? allVerdictEvents.filter((event) => event.seq > delivery!.lastEventSeq) : []
      const modeChanged = delivery?.mode !== mode
      const showModeInstruction = modeChanged || !reuseSetup
      const recorderSeat = aiBrief?.authorSeat || (aiBrief?.authorId ? seatCodeForAgent(topic, aiBrief.authorId) : topic.recorderSeat || 'A')
      const modeInstruction = mode === 'debate'
        ? '当前处于自由辩论模式。记录人的共享纪要是唯一共享上下文；红蓝方表示当前辩论立场，须基于事实论证，不得为了阵营胜负虚构依据。针对其中的观点评价、反驳或补充依据，引用时必须使用 `A·老弟` 这种完整 Markdown 行内席位标记（昵称以席位目录为准），不要只写 A，也不要代替用户裁决。'
        : '当前执行投票表决动作。各席位基于共享纪要独立投票，其他席位本轮选票均未提供，禁止跟风或猜测别人的选择。'
      const sections = [
        setupSection,
        debateSideSection,
        showModeInstruction ? modeInstruction : '',
        currentGoalSection,
        aiBrief
          ? reuseBrief
            ? `【共享纪要引用】\n沿用本对话此前的记录人 ${formatSeatTag(recorderSeat, seatNickname(topic, recorderSeat))}纪要 v${aiBrief.version}，原文不重复发送。\n如当前对话中看不到该纪要，请明确说明，不要编造。`
            : `【记录人 ${formatSeatTag(recorderSeat, seatNickname(topic, recorderSeat))}的共享纪要 v${aiBrief.version}】\n${aiBrief.text}`
          : '【记录人共享纪要】\n暂不可用。不要虚构其他席位观点。',
        verdictEvents.length ? `【新增用户裁决原文】\n${verdictEvents.map((event) => formatEvent(event, topic)).join('\n\n')}` : '',
        `【I（用户）的${mode === 'vote' ? '本轮表决项' : '本轮问题'}】\n${question}`,
        mode === 'vote'
          ? '【表决格式】\n只输出两行：\n第一行必须是“表决：赞成”“表决：反对”或“表决：弃权”。\n第二行写“理由：你的判断依据”。\n信息不足时选择弃权，不要输出其他席位可能的投票。'
          : showModeInstruction ? '【回答要求】\n请直接回答本轮问题。记录人纪要未涵盖的信息不得编造；需要查看原文时明确说明。' : '',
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
          ? `${seatCode}｜${reuseBrief ? '沿用' : '记录人'}纪要 v${aiBrief.version}${verdictEvents.length ? '＋新增裁决' : ''}${mode === 'vote' ? '＋独立投票' : '＋本轮问题'}`
          : `${seatCode}｜等待记录人纪要`,
      }
      continue
    }

    const hasOwnSeatThinkAnswers = previousEvents.some((event) => event.actorType === 'agent' && event.seatCode === seatCode && event.status === 'done' && normalizeDiscussionStage(event.stage) === 'think')
    const independentFirstRound = !delivery && !hasOwnSeatThinkAnswers
    const fullSnapshot = !delivery && !independentFirstRound
    const candidates = independentFirstRound ? previousEvents.filter((event) => {
      if (event.actorType !== 'user' || normalizeDiscussionStage(event.stage) !== 'think') return false
      const addressed = resolveMentionedAgents(event.text, topic.selectedAgentIds, topic)
      return !addressed || addressed.includes(agentId)
    }) : previousEvents.filter((event) => {
      if (normalizeDiscussionStage(event.stage) !== 'think') return false
      if (event.actorType === 'agent') {
        // 同一席位换 AI 时，新成员接手该席位历史；正常续问不回显旧答案。
        return fullSnapshot && event.seatCode === seatCode && event.status === 'done'
      }
      if (event.actorType !== 'user') return false
      const addressed = resolveMentionedAgents(event.text, topic.selectedAgentIds, topic)
      if (addressed && !addressed.includes(agentId)) return false
      return fullSnapshot || !delivery || event.seq > delivery.lastEventSeq
    })
    const { events: includedEvents, omitted } = selectEventsForPrompt(candidates, topic)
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
      if (independentFirstRound || fullSnapshot) sections.push('【独立上下文】\n下面仅补充席位历史中与 I 的相关问答，不包含其他席位观点，也不是记录人共享纪要。')
      if (omitted) sections.push(`【材料说明】\n为控制长度，本次省略较早的 ${omitted} 条独立问答；完整记录仍在本地。`)
      const snapshotLabel = independentFirstRound ? '本话题与你相关的独立提问' : fullSnapshot ? '你的独立问答原文快照' : '新增独立提问'
      sections.push(`【${snapshotLabel}】\n${includedEvents.map((event) => formatEvent(event, topic)).join('\n\n')}`)
    }
    sections.push(`【I（用户）的本轮问题】\n${question}`)
    if (showGuide) sections.push('【回答要求】\n请直接回答本轮问题。材料不足时明确说明，不要虚构他人的观点。')
    const preview = independentFirstRound
      ? `${seatCode}｜独立首轮＋${includedEvents.length} 条相关提问＋本轮问题`
      : fullSnapshot
        ? `${seatCode}｜独立上下文＋${includedEvents.length} 条相关问答＋本轮问题`
        : includedEvents.length
          ? `${seatCode}｜新增 ${includedEvents.length} 条独立提问＋本轮问题`
          : `${seatCode}｜续问，仅发送本轮问题`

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

export function buildDebateModerationPrompt(
  topic: Topic,
  round: Round,
  previousBrief?: ContextBrief,
  previousModeration?: { text: string },
  projectTemplate?: ProjectTemplate,
): string {
  const previousText = previousBrief?.authorId ? previousBrief.text : previousModeration?.text || ''
  const recorderSeat = topic.recorderSeat || seatCodeForAgent(topic, recorderAgentId(topic))
  const statusLabels = { 'pending-evidence': '待论证', 'pending-vote': '待投票', 'pending-verdict': '待裁决', decided: '已裁决' } as const
  const existingIssues = (topic.minutes?.issues || []).map((issue, index) => {
    const verdict = issue.verdict ? `；I 的裁决：${VERDICT_DECISION_LABELS[issue.verdict.decision]}${issue.verdict.note ? `（${issue.verdict.note.slice(0, 160)}）` : ''}` : ''
    return `${index + 1}. [${statusLabels[issue.status]}] ${issue.title}${verdict}`
  }).join('\n')
  return [
    `你是本场圆桌会议的记录人，席位 ${formatSeatTag(recorderSeat, seatNickname(topic, recorderSeat))}，负责撰写并滚动更新唯一的共享上下文。你不是裁判，不得替【I】（用户）决定采纳或否决任何方案。`,
    `【席位与职责】\n${seatDirectory(topic, true)}`,
    projectTemplateSection(projectTemplate),
    '程序只提供原始发言并保存你的纪要，不会代写或改写共享上下文。下一轮回答者将收到你的纪要，而不是整段历史记录，因此你必须准确保留关键立场、理由、分歧和用户裁决。',
    previousText ? `【上一版记录人纪要】\n${previousText}` : '【上一版记录人纪要】\n暂无。请根据本轮原始材料建立第一版。',
    `【已有结构化问题清单】\n${existingIssues || '暂无。'}\n先对照此清单合并同一问题：意思相同但措辞不同的问题只保留一个；已裁决问题不得再次作为“待裁决”新开。程序会做精确去重，但语义合并由你负责。`,
    `【本轮议题原文】\n${round.prompt}`,
    `【本轮各方原文】\n${answerText(topic, round) || '暂无有效发言'}`,
    `【I 的引用批注】\n${(round.annotations || []).map((item) => formatQuotedQuestion('仅记录，不代表各方共识。', [item], topic)).join('\n\n') || '暂无'}`,
    '【记录人纪要任务】\n项目成果模板只用于确定长期成果的演进方向，不改变本纪要的结构。核对各方原文，合并上一版中仍然有效的信息，删除已解决或不再相关的内容。不要引入原文没有的新论点，不要虚构共识，不要把网页验证码、同步失败等技术故障当成观点。输出不超过 1600 字的 Markdown，严格使用以下五个二级标题：\n## 研究目标与当前问题\n保留研究目标、当前约束和本轮最值得继续的问题。\n## 用户确认与裁决\n只写 I 明确确认的事实、约束或裁决；没有就写“暂无”。AI 的建议不得写成用户已确认。\n## 各方关键立场与依据\n用 `A·老弟` / `B·老K` / `C·老豆` 等席位目录中的实际 Markdown 行内标记准确保留仍重要的不同立场、核心理由和必要原文依据。\n## 共识与核心分歧\n分别列明真正形成的共识和尚未解决的分歧；不得投票或判定胜负。\n## 下一步与所需证据\n列出仍需核实的事实、证据和下一轮最值得集中讨论的问题。凡是需要 I 作出最终决定的问题，必须单独成行并以“待裁决：”开头，便于汇入结构化待裁决问题列表；不要为了凑列表而把普通研究任务写成裁决项。某节没有内容就写“暂无”，不要添加模板化收尾。',
  ].join('\n\n')
}

export function buildRoundComparisonPrompt(topic: Topic, round: Round): string {
  const orderedIds = [...topicSeatOrder(topic), ...Object.keys(round.answers) as AgentId[]]
  const answerIds = [...new Set(orderedIds)].filter((id) => round.answers[id]?.status === 'done' && round.answers[id]?.text.trim())
  const seats = answerIds.map((id) => {
    const code = seatCodeForAgent(topic, id, round)
    return { code, nickname: seatNickname(topic, code, round), role: seatRole(topic, code) }
  })
  const recorderSeat = topic.recorderSeat || seatCodeForAgent(topic, recorderAgentId(topic))
  const tableHeader = `| 比较维度 | ${seats.map((seat) => formatSeatTag(seat.code, seat.nickname)).join(' | ')} |`
  const tableSeparator = `| --- | ${seats.map(() => '---').join(' | ')} |`
  const exampleRow = `| 示例维度 | ${seats.map(() => '简短要点').join(' | ')} |`
  return [
    `你是本场圆桌会议的记录人，席位 ${formatSeatTag(recorderSeat, seatNickname(topic, recorderSeat))}。现在只制作本轮“求同存异”观点对照，不更新会议纪要，不延续上一版纪要，也不得替【I】（用户）裁决。`,
    `【本轮参与比较的席位】\n${seats.map((seat) => `${formatSeatTag(seat.code, seat.nickname)}：席位 ${seat.code}，昵称“${seat.nickname || seat.code}”${seat.role ? `，角色“${seat.role}”` : ''}`).join('\n')}`,
    `【本轮议题原文】\n${round.prompt}`,
    `【本轮各方原文】\n${answerText(topic, round)}`,
    `【求同存异任务】\n逐项核对原始回答，提炼可横向比较的维度。不得引入原文没有的观点，不得把少数意见写成共识，不得复述整段答案。只输出 Markdown，不输出 JSON，不使用代码围栏，严格使用以下四个二级标题，不加导言或结语：\n## 共识\n用 1—5 条短句列出所有参与席位都明确支持的结论；没有真正共识就写“暂无”。\n## 观点对照\n输出 4—7 行表格，第一列是比较维度，后面严格按下列席位顺序各占一列。每个单元格最多 60 字，只写该席位的核心立场、依据或方案；可用「<br>」分隔两个短要点。该席位没有涉及就写“未涉及”，禁止填入其他人的观点。单元格内不要使用未转义的竖线。\n${tableHeader}\n${tableSeparator}\n${exampleRow}\n## 核心分歧\n用 1—5 条短句列出真正影响选择的分歧，每条说明“分歧点＋各方不同选择＋尚需什么证据”；没有就写“暂无”。\n## 待裁决\n仅列出需要 I 作出最终决定的问题，每行以“- 待裁决：”开头；不要裁决，不要把普通研究任务凑成裁决项；没有就写“暂无”。`,
  ].join('\n\n')
}
