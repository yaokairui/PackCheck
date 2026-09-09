import type { APIConfig } from './apiConfig.ts'
import type { AuditRule } from './auditRules.ts'

export interface RuleTemplateData {
  rules: AuditRule[]
  customInstructions: string
}

const SCHEMA_VERSION = 1

export class RuleTemplateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RuleTemplateError'
  }
}

export function serializeRuleTemplate(config: APIConfig): string {
  return JSON.stringify({
    schemaVersion: SCHEMA_VERSION,
    rules: config.rules.map(rule => ({ ...rule })),
    customInstructions: config.customInstructions,
  }, null, 2)
}

function parseRule(value: unknown, index: number): AuditRule {
  if (!value || typeof value !== 'object') {
    throw new RuleTemplateError(`第 ${index + 1} 条规则格式无效`)
  }

  const rule = value as Record<string, unknown>
  const isValid = (
    typeof rule.id === 'string' && Boolean(rule.id.trim()) &&
    typeof rule.name === 'string' && Boolean(rule.name.trim()) &&
    (rule.severity === 'required' || rule.severity === 'suggestion') &&
    typeof rule.instruction === 'string' && Boolean(rule.instruction.trim()) &&
    typeof rule.enabled === 'boolean' &&
    typeof rule.builtin === 'boolean'
  )

  if (!isValid) throw new RuleTemplateError(`第 ${index + 1} 条规则格式无效`)

  return {
    id: (rule.id as string).trim(),
    name: (rule.name as string).trim(),
    severity: rule.severity as AuditRule['severity'],
    instruction: (rule.instruction as string).trim(),
    enabled: rule.enabled as boolean,
    builtin: rule.builtin as boolean,
  }
}

export function parseRuleTemplate(text: string): RuleTemplateData {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new RuleTemplateError('文件不是有效的 JSON')
  }

  if (!value || typeof value !== 'object') {
    throw new RuleTemplateError('规则模板格式无效')
  }

  const template = value as Record<string, unknown>
  if (template.schemaVersion !== SCHEMA_VERSION) {
    throw new RuleTemplateError('规则模板版本不受支持')
  }
  if (!Array.isArray(template.rules) || typeof template.customInstructions !== 'string') {
    throw new RuleTemplateError('规则模板格式无效')
  }

  const rules = template.rules.map(parseRule)
  const ids = new Set<string>()
  for (const rule of rules) {
    if (ids.has(rule.id)) throw new RuleTemplateError(`规则 ID 重复：${rule.id}`)
    ids.add(rule.id)
  }

  return {
    rules,
    customInstructions: template.customInstructions.trim(),
  }
}
