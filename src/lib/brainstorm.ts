import type {
  BrainstormMessage,
  BrainstormRoom,
  Conclusion,
  Participant,
} from '@/types/brainstorm'

const ROOM_PREFIX = 'aibs-room-'
const CLIENT_KEY = 'aibs-client-id'
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

export const AI_PARTICIPANTS: Participant[] = [
  { id: 'deepseek', name: 'DeepSeek', role: '破题与风险', kind: 'ai' },
  { id: 'kimi', name: 'Kimi', role: '归纳与行动', kind: 'ai' },
]

function randomId(length = 10) {
  const values = new Uint32Array(length)
  window.crypto.getRandomValues(values)
  return Array.from(values, (value) => CODE_ALPHABET[value % CODE_ALPHABET.length]).join('')
}

export function getClientId() {
  const existing = window.sessionStorage.getItem(CLIENT_KEY)
  if (existing) return existing
  const id = `human-${randomId(12)}`
  window.sessionStorage.setItem(CLIENT_KEY, id)
  return id
}

export function loadRoom(roomId: string): BrainstormRoom | null {
  try {
    const value = window.localStorage.getItem(`${ROOM_PREFIX}${roomId}`)
    return value ? (JSON.parse(value) as BrainstormRoom) : null
  } catch {
    return null
  }
}

export function saveRoom(room: BrainstormRoom) {
  window.localStorage.setItem(`${ROOM_PREFIX}${room.id}`, JSON.stringify(room))
}

export function createRoom(topic: string, context: string, hostName: string) {
  const hostId = getClientId()
  const room: BrainstormRoom = {
    id: randomId(6),
    topic: topic.trim(),
    context: context.trim(),
    hostId,
    hostName: hostName.trim(),
    createdAt: new Date().toISOString(),
    participants: [
      { id: hostId, name: hostName.trim(), role: '主持人', kind: 'human' },
      ...AI_PARTICIPANTS,
    ],
    messages: [
      {
        id: `system-${randomId(8)}`,
        senderId: 'system',
        senderName: 'AI脑暴',
        kind: 'system',
        text: '议题已就绪。可先复制链接邀请伙伴，再开始 AI 讨论。',
        createdAt: new Date().toISOString(),
      },
    ],
    round: 0,
    decisionStatus: 'pending',
    conclusion: null,
  }
  saveRoom(room)
  return room
}

export function normalizeRoomCode(value: string) {
  const routeMatch = value.match(/#\/room\/([a-zA-Z0-9]{4,8})/)
  if (routeMatch) return routeMatch[1].toUpperCase()
  const normalized = value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  return /^[A-Z0-9]{4,8}$/.test(normalized) ? normalized : ''
}

export function getShareUrl(roomId: string, origin = window.location.origin) {
  return `${origin}${window.location.pathname}#/room/${roomId}`
}

export function formatTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value))
}

export function createMessage(
  sender: Participant,
  text: string,
): BrainstormMessage {
  return {
    id: `${sender.id}-${randomId(10)}`,
    senderId: sender.id,
    senderName: sender.name,
    kind: sender.kind,
    text,
    createdAt: new Date().toISOString(),
  }
}

export function buildRoundMessages(room: BrainstormRoom): BrainstormMessage[] {
  const deepseek = AI_PARTICIPANTS[0]
  const kimi = AI_PARTICIPANTS[1]
  const latestHuman = [...room.messages]
    .reverse()
    .find((message) => message.kind === 'human')?.text

  const opening = [
    [deepseek, `先不急着给「${room.topic}」找标准答案。我建议先确认目标、不可突破的约束，以及哪一个判断一旦出错，最容易造成返工。`],
    [kimi, '同意。为了避免讨论一直发散，可以把今天的收敛标准定为：选出一个小成本、短周期、结果可观察的验证动作，而不是一次决定全部方案。'],
    [deepseek, '可以保留两个视角：一条线验证最关键的新假设，另一条线记录现有做法作为对照。这样结果出现时，我们知道改进究竟来自哪里。'],
    [kimi, '这里有一个需要主持人裁决的分歧：如果资源只够做一次尝试，设置对照可能分散投入；但完全没有基线，又可能让结果难以解释。'],
    [deepseek, '那就把对照缩小为当前数据或一次简单复测，不额外建设完整方案。优先验证最可能导致失败、同时最容易被观察的假设。'],
    [kimi, '可以收敛为下一步：明确唯一的关键假设，约定负责人、完成时间和判断标准。其余想法先保留为候选项，不在本轮同时展开。'],
  ] as const

  const followUp = [
    [deepseek, `刚才有人补充「${latestHuman ?? '需要进一步聚焦'}」。这说明原议题里还有一个需要显式处理的约束，建议先判断它是必须满足的条件，还是可以调整的偏好。`],
    [kimi, '我会把这个补充转化为一个验证问题：如果这项约束成立，哪个候选方向仍然可行？如果它不成立，我们是否愿意改变原来的优先级？'],
    [deepseek, '接下来不要继续增加观点，先寻找一项能区分候选方案的证据。实验、历史数据或一次用户访谈，都比继续推测更有价值。'],
    [kimi, '本轮可以先形成条件性结论：保留当前优先方向，同时为关键假设设置停止条件。达到什么结果就继续，出现什么结果就及时换路。'],
  ] as const

  const source = room.round === 0 ? opening : followUp
  return source.map(([sender, text]) => createMessage(sender, text))
}

export function buildConclusion(room: BrainstormRoom): Conclusion {
  return {
    options: [
      `最小验证：围绕「${room.topic}」只选一个关键假设，用一次低成本实验取得结果。`,
      '轻量对照：保留现有数据或当前做法作为基线，在相同约束下比较成本、质量与周期。',
      '分阶段推进：先处理最可能导致返工的风险，再决定是否扩大投入。',
    ],
    tensions: [
      '短期速度与长期可维护性，哪一个应当优先？',
      '当前证据是否足以支持决断，还需要补充哪一项数据？',
    ],
    actions: [
      '主持人确认本次脑暴的核心目标和不可突破的约束。',
      '选择一项关键假设，约定验证负责人、完成时间和判断标准。',
      '验证结束后回到本场脑暴补充结果，再决定是否沉淀为企业经验。',
    ],
  }
}

export function buildConclusionMarkdown(room: BrainstormRoom) {
  if (!room.conclusion) return ''
  const lines = [
    `# AI脑暴：${room.topic}`,
    '',
    `> 状态：${room.decisionStatus === 'decided' ? '已决断，待验证' : '待讨论与验证'}`,
    `> 主持人：${room.hostName}`,
    '',
  ]
  if (room.context) lines.push('## 背景与约束', '', room.context, '')
  lines.push('## 候选方向', '')
  room.conclusion.options.forEach((item) => lines.push(`- ${item}`))
  lines.push('', '## 需要验证的分歧', '')
  room.conclusion.tensions.forEach((item) => lines.push(`- ${item}`))
  lines.push('', '## 下一步', '')
  room.conclusion.actions.forEach((item, index) => lines.push(`${index + 1}. ${item}`))
  lines.push('', '---', '本文件由 AI脑暴交互原型生成，演示内容不代表真实模型分析。')
  return lines.join('\n')
}
