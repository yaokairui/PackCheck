export interface Violation {
  type: string
  text: string
  issue: string
  suggestion: string
}

export interface Suggestion {
  type: string
  text: string
  suggestion: string
}

export interface AuditResult {
  violations: Violation[]
  suggestions: Suggestion[]
  correctedText?: string
  fallbackText?: string
}

function cleanJsonText(value: string): string {
  const trimmed = value.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  return (fenced?.[1] ?? trimmed).trim()
}

function asText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function normalizeViolation(value: unknown): Violation | undefined {
  if (!value || typeof value !== 'object') return undefined
  const item = value as Record<string, unknown>
  const type = asText(item.type)
  const text = asText(item.text)
  const issue = asText(item.issue)
  const suggestion = asText(item.suggestion)
  if (!type && !text && !issue && !suggestion) return undefined

  return {
    type: type ?? '合规问题',
    text: text ?? '未标明原文',
    issue: issue ?? '请检查该处表述',
    suggestion: suggestion ?? '建议修改为更审慎、准确的表述',
  }
}

function normalizeSuggestion(value: unknown): Suggestion | undefined {
  if (!value || typeof value !== 'object') return undefined
  const item = value as Record<string, unknown>
  const type = asText(item.type)
  const text = asText(item.text)
  const suggestion = asText(item.suggestion)
  if (!type && !text && !suggestion) return undefined

  return {
    type: type ?? '优化建议',
    text: text ?? '包装整体文案',
    suggestion: suggestion ?? '建议进一步优化该处表述',
  }
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(cleanJsonText(value))
  } catch {
    return undefined
  }
}

export function parseAuditResult(input: unknown): AuditResult {
  let value = input

  if (typeof value === 'string') {
    const parsed = parseJson(value)
    if (parsed === undefined) {
      const text = value.trim()
      const looksLikeJson = text.startsWith('{') || text.startsWith('[') || text.startsWith('```')
      return {
        violations: [],
        suggestions: [],
        fallbackText: looksLikeJson ? '审核结果暂时无法整理，请重新审核。' : text,
      }
    }
    value = parsed
  }

  if (!value || typeof value !== 'object') {
    return { violations: [], suggestions: [], fallbackText: '审核结果格式异常，请重新审核。' }
  }

  const data = value as Record<string, unknown>
  if (typeof data.rawResponse === 'string') {
    const parsedRawResponse = parseJson(data.rawResponse)
    if (parsedRawResponse !== undefined) return parseAuditResult(parsedRawResponse)
  }

  const violations = Array.isArray(data.violations)
    ? data.violations.map(normalizeViolation).filter((item): item is Violation => Boolean(item))
    : []
  const suggestions = Array.isArray(data.suggestions)
    ? data.suggestions.map(normalizeSuggestion).filter((item): item is Suggestion => Boolean(item))
    : []
  const correctedText = asText(data.correctedText)
  const fallbackText = asText(data.fallbackText) ?? (
    violations.length || suggestions.length || correctedText
      ? undefined
      : asText(data.rawResponse)
  )

  return { violations, suggestions, correctedText, fallbackText }
}
