import { DEFAULT_RULES, normalizeAuditRules, type AuditRule } from './auditRules.ts'

export interface APIConfig {
  baseUrl: string
  apiKey: string
  model: string
  rules: AuditRule[]
  customInstructions: string
}

export const DEFAULT_AUDIT_PROMPT = `你是大健康行业产品包装合规审核专家。请审核图片中的包装文字，检查：

**必查项（违规必须标出）：**
1. 广告法禁用词：国家级、最高级、最佳、第一、唯一、顶级、极致、绝对化用语
2. 虚假宣传：治疗、治愈、根治、彻底、立竿见影等医疗承诺
3. 医疗器械违规：未标注注册证号、生产许可证号、执行标准
4. 功效夸大：包治百病、药到病除、无效退款等

**建议项（优化建议）：**
1. 用词优化：更专业、更准确的表达
2. 排版建议：信息层级、可读性改进
3. 合规加分项：添加必要的安全提示、使用说明

请按以下 JSON 格式返回，不要添加 JSON 以外的说明：
{
  "violations": [
    {"type": "必查项-广告法", "text": "原文", "issue": "问题描述", "suggestion": "建议替换为"}
  ],
  "suggestions": [
    {"type": "建议项-用词优化", "text": "原文", "suggestion": "优化建议"}
  ],
  "correctedText": "完整修正后的文本（可选）"
}`

export const DEFAULT_API_CONFIG: APIConfig = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-v4-flash-vision-exp',
  rules: DEFAULT_RULES.map(rule => ({ ...rule })),
  customInstructions: '',
}

function nonBlankString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

export function normalizeApiConfig(value: unknown): APIConfig {
  const saved = value && typeof value === 'object'
    ? value as Record<string, unknown>
    : {}

  const legacyPrompt = nonBlankString(saved.prompt, '')
  const customInstructions = nonBlankString(saved.customInstructions, '') || (
    legacyPrompt && legacyPrompt !== DEFAULT_AUDIT_PROMPT.trim() ? legacyPrompt : ''
  )

  return {
    baseUrl: nonBlankString(saved.baseUrl, DEFAULT_API_CONFIG.baseUrl),
    apiKey: nonBlankString(saved.apiKey, DEFAULT_API_CONFIG.apiKey),
    model: nonBlankString(saved.model, DEFAULT_API_CONFIG.model),
    rules: normalizeAuditRules(saved.rules),
    customInstructions,
  }
}
