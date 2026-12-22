import type { ProjectOutputFormat, ProjectTemplate } from '@/types'

const now = () => new Date().toISOString()

function preset(
  id: string,
  name: string,
  icon: ProjectTemplate['icon'],
  summary: string,
  outline: string,
  outputFormats: ProjectOutputFormat[],
  seatRoles: Record<string, string> = {},
): ProjectTemplate {
  const timestamp = now()
  return { id, name, icon, summary, outline: outline.trim(), outputFormats, seatRoles, builtIn: true, createdAt: timestamp, updatedAt: timestamp }
}

export const OUTPUT_FORMAT_LABELS: Record<ProjectOutputFormat, string> = {
  docx: 'Word 文档（docx）',
  pptx: '演示文稿（pptx）',
  md: 'Markdown 文档',
}

export const PRESET_PROJECT_TEMPLATES: ProjectTemplate[] = [
  preset(
    'preset-business-plan',
    '创业商业计划书',
    'briefcase',
    '用于创业者验证商业机会并形成商业计划书，重点沉淀客户问题、解决方案、商业模式、增长路径、财务测算和融资里程碑。',
    `# 商业计划书
## 执行摘要
## 客户问题与需求
## 产品与服务
## 市场规模与竞争
## 商业模式与定价
## 获客与增长策略
## 运营计划与团队
## 财务计划与融资需求
## 风险、验证与里程碑`,
    ['pptx', 'docx'],
    { A: '毒舌VC', B: '客户洞察官', C: '财务风控官' },
  ),
  preset(
    'preset-academic-research',
    '学术论文与科研',
    'graduation',
    '适用于大学生论文、教师科研和学术研究，围绕研究问题、文献证据、方法设计、实验结果、讨论局限和参考文献逐步演进。',
    `# 学术研究论文
## 研究背景与问题
## 文献综述
## 研究假设与分析框架
## 研究设计与方法
## 数据、实验与证据
## 研究结果
## 讨论与研究局限
## 结论与参考文献`,
    ['docx'],
    { A: '方法论质疑者', B: '文献取证者', C: '统计审查者' },
  ),
  preset(
    'preset-product-development',
    '产品可研与研发设计',
    'product',
    '适用于软件产品经理的可研、立项、产品研发与设计方案，贯通需求、可行性、产品范围、技术设计、资源计划和验收标准。',
    `# 产品可研与研发设计报告
## 背景与立项依据
## 用户需求与业务场景
## 市场、技术与经济可行性
## 产品目标与范围
## 产品功能与交互方案
## 技术架构与研发设计
## 项目计划与资源预算
## 成本收益与风险
## 测试验收与迭代计划`,
    ['docx', 'pptx'],
    { A: '用户价值守护者', B: '技术架构师', C: '交付风控官' },
  ),
  preset(
    'preset-presales-solution',
    '售前技术方案',
    'presentation',
    '用于售前顾问面向客户形成可宣讲、可评审的技术方案，明确客户现状、需求约束、总体架构、集成实施、安全验收和服务边界。',
    `# 售前技术方案
## 项目背景与客户现状
## 需求、约束与建设目标
## 总体架构与技术路线
## 功能、数据与集成方案
## 部署、安全与性能设计
## 实施、迁移与培训计划
## 测试与验收标准
## 运维服务与方案边界`,
    ['pptx', 'docx'],
    { A: '客户需求官', B: '解决方案架构师', C: '交付风控官' },
  ),
  preset(
    'preset-open-brainstorm',
    '自由头脑风暴',
    'lightbulb',
    '不预设行业成果，适用于开放探索、方案比较和决策讨论，保留问题定义、关键观点、证据分歧、裁决和行动项。',
    `# 自由头脑风暴成果
## 问题定义与目标
## 关键观点与备选方案
## 证据、共识与分歧
## 裁决结论与行动项`,
    ['md'],
    {},
  ),
]

export const DEFAULT_PROJECT_TEMPLATE_ID = 'preset-open-brainstorm'

export function projectTemplateById(templates: ProjectTemplate[], id: string): ProjectTemplate {
  return templates.find((template) => template.id === id) || PRESET_PROJECT_TEMPLATES.at(-1)!
}

export function createCustomTemplateDraft(source?: ProjectTemplate): ProjectTemplate {
  const timestamp = now()
  return {
    id: `template-${crypto.randomUUID()}`,
    name: source ? `${source.name}（自定义）` : '',
    icon: source?.icon || 'file',
    outline: source?.outline || '# 成果文档\n## 背景与目标\n## 核心内容\n## 结论与行动',
    summary: source?.summary || '',
    outputFormats: [...(source?.outputFormats || ['docx'])],
    seatRoles: { ...(source?.seatRoles || {}) },
    builtIn: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}
