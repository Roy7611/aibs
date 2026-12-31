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
    'preset-product-feasibility',
    '产品可研与立项',
    'product',
    '用于软件产品的机会评估和立项决策，回答是否值得做、能否实现以及需要哪些资源，形成明确的立项结论，并为后续产品 PRD 提供目标和范围输入。',
    `# 产品可行性研究与立项报告
## 背景与问题
## 目标用户与需求证据
## 市场、竞品与差异化
## 产品构想与初步范围
## 技术可行性
## 成本、资源与周期
## 收益与商业价值
## 风险与合规
## 立项结论与决策条件
## 下一阶段计划`,
    ['docx', 'pptx'],
    { A: '市场取证者', B: '技术评估者', C: '毒舌VC' },
  ),
  preset(
    'preset-product-prd',
    '产品 PRD',
    'file',
    '用于立项后的产品需求定义和交付评审，明确目标、范围、业务流程、功能优先级、异常边界、数据权限和验收标准，不重复展开市场可研论证。',
    `# 产品需求文档（PRD）
## 产品目标与衡量指标
## 用户、场景与业务流程
## 本期范围与非目标
## 功能需求与优先级
## 交互流程与页面状态
## 异常处理与边界条件
## 数据、权限与接口要求
## 性能、安全与兼容性
## 埋点与效果评估
## 验收标准与迭代计划`,
    ['docx'],
    { A: '用户代表', B: '技术架构师', C: '测试质疑者' },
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
