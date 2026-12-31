import type { MinutesIssue } from '@/types'

export interface IssueOptionSource {
  code: string
  label: string
  text: string
}

/** 让记录人把原始发言提炼成可选择的主张；原文仍留在各席位卡片中。 */
export function buildIssueOptionsPrompt(issue: MinutesIssue, sources: IssueOptionSource[]): string {
  const sourceText = sources.map((source) => `### 席位 ${source.code} · ${source.label || source.code}\n${source.text}`).join('\n\n')
  return [
    '你是圆桌会议的记录人。现在只把一个待裁决问题相关的原始发言提炼成简明选项，不更新会议纪要，也不得替用户裁决。',
    `【待裁决问题】\n${issue.title}`,
    issue.description ? `【问题背景】\n${issue.description}` : '',
    `【各方原始发言】\n${sourceText}`,
    `【选项提炼任务】\n逐席阅读原始发言，把每席与问题直接相关的核心主张压缩为一个可选择项，像考试选择题一样清楚，但必须忠于原文。每个选项 20—70 字，优先写成“行动方案＋关键条件或理由”；不要复制整段回答，不要引入新观点，不要写发言过程、客套话或技术故障。不同席位主张相近时也要分别保留，不能擅自合并或判定胜负。支持在选项内使用 Markdown 加粗，但不要使用标题、表格、引用块或代码围栏。\n只输出 Markdown 列表，每个已提供原文的席位恰好一项，顺序和代号严格如下：${sources.map((source) => source.code).join('、')}。格式示例：\n- A. **先验证企业客户**：选择三家研发部门完成付费访谈，再决定是否扩大投入。\n- B. **先验证通用用户**：用小范围付费测试确认需求，再进入企业市场。\n不要输出“其他答案”，其他答案由用户自己填写；不要添加导言、结语或额外说明。`,
  ].filter(Boolean).join('\n\n')
}

/** 只接受逐席 Markdown 列表，避免把 AI 的额外说明误当成可选项。 */
export function parseIssueOptions(text: string, expectedCodes: string[]): Record<string, string> {
  const options: Record<string, string> = {}
  const source = text.trim().replace(/^```(?:markdown|md)?\s*/i, '').replace(/\s*```$/, '')
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^[-*+]\s+/, '')
    const match = line.match(/^(?:\*\*|__)?([A-Z])\s*[.、:：）)](?:\*\*|__)?\s+(.+)$/)
      || line.match(/^(?:\*\*|__)?([A-Z])\s*[.、:：）)](?:\*\*|__)?(\*\*.*)$/)
    if (!match || !expectedCodes.includes(match[1]) || options[match[1]]) continue
    const summary = match[2].trim()
    if (summary) options[match[1]] = summary
  }
  const missing = expectedCodes.filter((code) => !options[code])
  if (missing.length) throw new Error(`记录人返回的选项不完整，缺少席位 ${missing.join('、')}；请重试提炼。`)
  return Object.fromEntries(expectedCodes.map((code) => [code, options[code]]))
}
