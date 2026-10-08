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

export type AuditOverallStatus = 'passed' | 'needs_review' | 'blocked'
export type AuditSeverity = 'blocking' | 'review' | 'suggestion'
export type VerificationStatus = 'confirmed' | 'needs_review'

export interface AuditCheckResult {
  category?: 'field_mismatch' | 'compliance_risk' | 'missing_information' | 'unreadable' | 'wording_suggestion'
  field?: string
  expected?: string
  actual?: string
  source?: string
  location?: string
  severity: AuditSeverity
  verificationStatus: VerificationStatus
  issue: string
  suggestion?: string
  unreadable?: boolean
}

export interface StructuredAuditStatusInput {
  overallStatus?: AuditOverallStatus
  coreChecksComplete?: boolean
  checks?: Array<Partial<AuditCheckResult>>
}

export function calculateOverallStatus(input: StructuredAuditStatusInput): AuditOverallStatus {
  const checks = input.checks ?? []
  if (checks.some(check => check.severity === 'blocking' && check.verificationStatus === 'confirmed' && check.category !== 'unreadable' && !check.unreadable)) return 'blocked'
  if (input.coreChecksComplete !== true) return 'needs_review'
  if (checks.some(check => check.severity === 'review' || check.verificationStatus === 'needs_review' || check.unreadable || (check.severity === 'blocking' && (check.verificationStatus !== 'confirmed' || check.category === 'unreadable')))) {
    return 'needs_review'
  }
  return 'passed'
}

export interface AuditResult {
  violations: Violation[]
  suggestions: Suggestion[]
  correctedText?: string
  fallbackText?: string
  overallStatus?: AuditOverallStatus
  checks?: AuditCheckResult[]
  coreChecksComplete?: boolean
  summary?: string
  score?: AuditScoreResult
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
      return {
        violations: [],
        suggestions: [],
        fallbackText: text || '审核结果为空，请重新审核。',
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
    return parseAuditResult(data.rawResponse)
  }

  const checks = Array.isArray(data.checks)
    ? data.checks.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item): AuditCheckResult => ({
        category: asText(item.category) as AuditCheckResult['category'],
        field: asText(item.field), expected: asText(item.expected), actual: asText(item.actual),
        source: asText(item.source), location: asText(item.location),
        severity: (item.severity === 'blocking' || item.severity === 'review' || item.severity === 'suggestion' ? item.severity : 'review') as AuditSeverity,
        verificationStatus: (item.verificationStatus === 'confirmed' ? 'confirmed' : 'needs_review') as VerificationStatus,
        issue: asText(item.issue) ?? '请检查该项', suggestion: asText(item.suggestion),
        unreadable: item.unreadable === true || item.severity === undefined || item.verificationStatus === undefined,
      }))
    : undefined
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

  const coreChecksComplete = typeof data.coreChecksComplete === 'boolean' ? data.coreChecksComplete : undefined
  const overallStatus = checks ? calculateOverallStatus({ overallStatus: data.overallStatus as AuditOverallStatus, coreChecksComplete, checks }) : undefined
  const summary = asText(data.summary)
  const score = data.score && typeof data.score === 'object' ? data.score as AuditScoreResult : undefined
  return { violations, suggestions, correctedText, fallbackText, ...(summary ? { summary } : {}), ...(score ? { score } : {}), ...(checks ? { checks, ...(coreChecksComplete === undefined ? {} : { coreChecksComplete }), overallStatus } : {}) }
}
import type { AuditScoreResult } from './auditScore.ts'
