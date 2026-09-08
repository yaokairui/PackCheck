export type RuleSeverity = 'required' | 'suggestion'

export interface AuditRule {
  id: string
  name: string
  severity: RuleSeverity
  instruction: string
  enabled: boolean
  builtin: boolean
}

export const DEFAULT_RULES: AuditRule[] = [
  {
    id: 'absolute-claims',
    name: '广告法禁用词',
    severity: 'required',
    instruction: '检查国家级、最高级、最佳、第一、唯一、顶级、极致等绝对化用语。',
    enabled: true,
    builtin: true,
  },
  {
    id: 'medical-promises',
    name: '虚假宣传',
    severity: 'required',
    instruction: '检查治疗、治愈、根治、彻底、立竿见影等医疗承诺。',
    enabled: true,
    builtin: true,
  },
  {
    id: 'medical-device-labels',
    name: '医疗器械标注',
    severity: 'required',
    instruction: '检查注册证号、生产许可证号和执行标准等必要信息是否缺失。',
    enabled: true,
    builtin: true,
  },
  {
    id: 'exaggerated-efficacy',
    name: '功效夸大',
    severity: 'required',
    instruction: '检查包治百病、药到病除、无效退款等夸大功效表述。',
    enabled: true,
    builtin: true,
  },
  {
    id: 'wording-quality',
    name: '用词优化',
    severity: 'suggestion',
    instruction: '提出更专业、更准确且审慎的表达建议。',
    enabled: true,
    builtin: true,
  },
  {
    id: 'layout-readability',
    name: '排版可读性',
    severity: 'suggestion',
    instruction: '检查信息层级和文字可读性并提出改进建议。',
    enabled: true,
    builtin: true,
  },
  {
    id: 'safety-information',
    name: '安全信息',
    severity: 'suggestion',
    instruction: '建议补充必要的安全提示、适用人群和使用说明。',
    enabled: true,
    builtin: true,
  },
]

function formatRules(title: string, rules: AuditRule[]): string | undefined {
  if (rules.length === 0) return undefined
  return `${title}\n${rules.map((rule, index) => `${index + 1}. ${rule.name}：${rule.instruction}`).join('\n')}`
}

export function buildAuditPrompt(rules: AuditRule[], customInstructions: string): string {
  const enabled = rules.filter(rule => rule.enabled)
  const sections = [
    '你是大健康行业产品包装合规审核专家。请审核图片中的包装文字。',
    formatRules('【必查项】', enabled.filter(rule => rule.severity === 'required')),
    formatRules('【建议项】', enabled.filter(rule => rule.severity === 'suggestion')),
    customInstructions.trim()
      ? `【自定义补充要求】\n${customInstructions.trim()}`
      : undefined,
    `请只按以下 JSON 格式返回，不要添加 JSON 以外的说明：
{
  "violations": [
    {"type": "必查项-规则名称", "text": "原文", "issue": "问题描述", "suggestion": "建议替换为"}
  ],
  "suggestions": [
    {"type": "建议项-规则名称", "text": "原文", "suggestion": "优化建议"}
  ],
  "correctedText": "完整修正后的文本（可选）"
}`,
  ]

  return sections.filter((section): section is string => Boolean(section)).join('\n\n')
}

function isSeverity(value: unknown): value is RuleSeverity {
  return value === 'required' || value === 'suggestion'
}

export function normalizeAuditRules(value: unknown): AuditRule[] {
  if (!Array.isArray(value)) return DEFAULT_RULES.map(rule => ({ ...rule }))

  const rules = value.flatMap((item): AuditRule[] => {
    if (!item || typeof item !== 'object') return []
    const rule = item as Record<string, unknown>
    if (
      typeof rule.id !== 'string' || !rule.id.trim() ||
      typeof rule.name !== 'string' || !rule.name.trim() ||
      !isSeverity(rule.severity) ||
      typeof rule.instruction !== 'string' || !rule.instruction.trim()
    ) return []

    return [{
      id: rule.id.trim(),
      name: rule.name.trim(),
      severity: rule.severity,
      instruction: rule.instruction.trim(),
      enabled: rule.enabled !== false,
      builtin: rule.builtin === true,
    }]
  })

  return rules.length > 0 ? rules : DEFAULT_RULES.map(rule => ({ ...rule }))
}
