import { marked } from 'marked'
import type { AgentId, Answer, AttachmentPayload, ExtensionResult } from '@/types'

export type WebProtocol = 'openai' | 'anthropic'
export type WebAnswerMode = 'manual' | 'api'

export interface WebProviderConfig {
  mode: WebAnswerMode
  protocol: WebProtocol
  endpoint: string
  model: string
  apiKey: string
}

export type WebProviderConfigs = Record<AgentId, WebProviderConfig>

const STORAGE_KEY = 'aibs-web-providers-v1'

export const DEFAULT_WEB_PROVIDER_CONFIGS: WebProviderConfigs = {
  deepseek: { mode: 'manual', protocol: 'openai', endpoint: 'https://api.deepseek.com/chat/completions', model: 'deepseek-flash', apiKey: '' },
  kimi: { mode: 'manual', protocol: 'openai', endpoint: 'https://api.moonshot.cn/v1/chat/completions', model: 'kimi-k3', apiKey: '' },
  doubao: { mode: 'manual', protocol: 'openai', endpoint: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions', model: '', apiKey: '' },
  qwen: { mode: 'manual', protocol: 'openai', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-plus', apiKey: '' },
  yuanbao: { mode: 'manual', protocol: 'openai', endpoint: '', model: '', apiKey: '' },
  chatgpt: { mode: 'manual', protocol: 'openai', endpoint: 'https://api.openai.com/v1/chat/completions', model: 'gpt-5-mini', apiKey: '' },
  claude: { mode: 'manual', protocol: 'anthropic', endpoint: 'https://api.anthropic.com/v1/messages', model: 'claude-sonnet-5', apiKey: '' },
  google: { mode: 'manual', protocol: 'openai', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-3-flash-preview', apiKey: '' },
  gemini: { mode: 'manual', protocol: 'openai', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-3-flash-preview', apiKey: '' },
}

export function loadWebProviderConfigs(): WebProviderConfigs {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Partial<Record<AgentId, Partial<WebProviderConfig>>>
    return Object.fromEntries(Object.entries(DEFAULT_WEB_PROVIDER_CONFIGS).map(([id, fallback]) => {
      const config = stored[id as AgentId]
      return [id, {
        ...fallback,
        ...config,
        mode: config?.mode === 'api' ? 'api' : 'manual',
        protocol: config?.protocol === 'anthropic' ? 'anthropic' : fallback.protocol,
      }]
    })) as WebProviderConfigs
  } catch {
    return structuredClone(DEFAULT_WEB_PROVIDER_CONFIGS)
  }
}

export function saveWebProviderConfigs(configs: WebProviderConfigs) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(configs))
}

export function isWebProviderReady(config: WebProviderConfig) {
  return config.mode === 'api' && Boolean(config.endpoint.trim() && config.model.trim() && config.apiKey.trim())
}

function emptyAnswer(status: Answer['status'], error = ''): Answer {
  return { status, text: '', html: '', error, url: '', phase: status === 'running' ? 'thinking' : undefined }
}

export function markdownToHtml(text: string) {
  return marked.parse(text, { async: false, gfm: true, breaks: true })
}

function decodeTextAttachment(attachment: AttachmentPayload) {
  const binary = atob(attachment.data)
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

function isTextAttachment(attachment: AttachmentPayload) {
  return attachment.type.startsWith('text/')
    || /(?:json|javascript|typescript|xml|yaml|csv|markdown)/i.test(attachment.type)
    || /\.(?:txt|md|csv|json|py|ts|tsx|js|jsx|css|html|xml|ya?ml)$/i.test(attachment.name)
}

function attachmentPrompt(attachments: AttachmentPayload[]) {
  const unsupported = attachments.filter((attachment) => !attachment.type.startsWith('image/') && !isTextAttachment(attachment))
  if (unsupported.length) {
    throw new Error(`纯网页直连支持图片和文本附件；${unsupported.map((file) => file.name).join('、')} 需要先在原网页上传，再手动录入回答。`)
  }
  return attachments.filter(isTextAttachment).map((attachment) => [
    `【附件：${attachment.name}】`,
    decodeTextAttachment(attachment),
  ].join('\n')).join('\n\n')
}

function openAIContent(prompt: string, attachments: AttachmentPayload[]) {
  const text = [prompt, attachmentPrompt(attachments)].filter(Boolean).join('\n\n')
  const images = attachments.filter((attachment) => attachment.type.startsWith('image/'))
  if (!images.length) return text
  return [
    { type: 'text', text },
    ...images.map((attachment) => ({
      type: 'image_url',
      image_url: { url: `data:${attachment.type};base64,${attachment.data}` },
    })),
  ]
}

function anthropicContent(prompt: string, attachments: AttachmentPayload[]) {
  const text = [prompt, attachmentPrompt(attachments)].filter(Boolean).join('\n\n')
  return [
    ...attachments.filter((attachment) => attachment.type.startsWith('image/')).map((attachment) => ({
      type: 'image',
      source: { type: 'base64', media_type: attachment.type, data: attachment.data },
    })),
    { type: 'text', text },
  ]
}

async function responseError(response: Response) {
  const fallback = `API 请求失败（HTTP ${response.status}）。`
  try {
    const payload = await response.json() as { error?: { message?: string } | string; message?: string }
    if (typeof payload.error === 'string') return payload.error
    return payload.error?.message || payload.message || fallback
  } catch {
    return fallback
  }
}

function connectionError(error: unknown) {
  if (error instanceof DOMException && error.name === 'AbortError') return '本轮请求已由你停止。'
  if (error instanceof TypeError) {
    return '浏览器无法连接该 API，可能是地址、网络或 CORS 跨域限制。纯网页版不经过中转，请使用允许浏览器访问的端点，或切换为手动模式。'
  }
  return error instanceof Error ? error.message : 'API 请求失败，请检查连接设置。'
}

async function requestOpenAI(config: WebProviderConfig, prompt: string, attachments: AttachmentPayload[], signal?: AbortSignal) {
  const response = await fetch(config.endpoint.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey.trim()}` },
    body: JSON.stringify({
      model: config.model.trim(),
      messages: [
        { role: 'system', content: '你是 AI 圆桌会议中的一个独立席位。请直接回应用户提供的席位任务与上下文，不要虚构其他席位的发言，也不要代替用户裁决。使用 Markdown 输出。' },
        { role: 'user', content: openAIContent(prompt, attachments) },
      ],
      stream: false,
    }),
    signal,
  })
  if (!response.ok) throw new Error(await responseError(response))
  const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> }
  const content = payload.choices?.[0]?.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.map((part) => {
      if (typeof part === 'string') return part
      if (part && typeof part === 'object' && 'text' in part) return String((part as { text?: unknown }).text || '')
      return ''
    }).join('')
  }
  return ''
}

async function requestAnthropic(config: WebProviderConfig, prompt: string, attachments: AttachmentPayload[], signal?: AbortSignal) {
  const response = await fetch(config.endpoint.trim(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': config.apiKey.trim(),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: config.model.trim(),
      max_tokens: 8192,
      system: '你是 AI 圆桌会议中的一个独立席位。请直接回应用户提供的席位任务与上下文，不要虚构其他席位的发言，也不要代替用户裁决。使用 Markdown 输出。',
      messages: [{ role: 'user', content: anthropicContent(prompt, attachments) }],
    }),
    signal,
  })
  if (!response.ok) throw new Error(await responseError(response))
  const payload = await response.json() as { content?: Array<{ type?: string; text?: string }> }
  return (payload.content || []).filter((part) => part.type === 'text').map((part) => part.text || '').join('\n')
}

export async function requestWebAnswer(options: {
  config: WebProviderConfig
  prompt: string
  attachments?: AttachmentPayload[]
  signal?: AbortSignal
}): Promise<Answer> {
  const { config, prompt, attachments = [], signal } = options
  if (config.mode === 'manual') {
    return emptyAnswer('error', '手动模式：打开原网页完成对话，再点击“录入回答”粘贴到这里。')
  }
  if (!config.endpoint.trim() || !config.model.trim() || !config.apiKey.trim()) {
    return emptyAnswer('error', 'API 连接尚未配置完整，请填写接口地址、模型和 API Key，或切换为手动模式。')
  }
  try {
    const text = config.protocol === 'anthropic'
      ? await requestAnthropic(config, prompt, attachments, signal)
      : await requestOpenAI(config, prompt, attachments, signal)
    if (!text.trim()) return emptyAnswer('error', 'API 已返回，但没有可显示的正文；请检查模型与接口兼容性。')
    return { ...emptyAnswer('done'), text, html: markdownToHtml(text) }
  } catch (error) {
    return emptyAnswer('error', connectionError(error))
  }
}

export async function runWebDiscussion(options: {
  prompt: string
  promptByAgent: Partial<Record<AgentId, string>>
  agentIds: AgentId[]
  attachments?: AttachmentPayload[]
  configs: WebProviderConfigs
  signal?: AbortSignal
  registerController?: (agentId: AgentId, controller: AbortController) => void
  onAnswer?: (agentId: AgentId, answer: Answer) => void
}): Promise<ExtensionResult> {
  const { prompt, promptByAgent, agentIds, attachments = [], configs, signal, registerController, onAnswer } = options
  const answers = Object.fromEntries(agentIds.map((id) => [id, emptyAnswer('running')])) as Partial<Record<AgentId, Answer>>
  await Promise.all(agentIds.map(async (agentId) => {
    const controller = new AbortController()
    registerController?.(agentId, controller)
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    try {
      const answer = await requestWebAnswer({
        config: configs[agentId],
        prompt: promptByAgent[agentId] || prompt,
        attachments,
        signal: controller.signal,
      })
      answers[agentId] = answer
      onAnswer?.(agentId, answer)
    } finally {
      signal?.removeEventListener('abort', abort)
    }
  }))
  return {
    ok: agentIds.every((id) => answers[id]?.status === 'done'),
    round: { id: `web-${Date.now()}`, prompt, createdAt: new Date().toISOString(), answers },
  }
}
