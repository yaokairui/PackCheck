import { calculateOverallStatus, type AuditCheckResult, type AuditOverallStatus } from './auditResult.ts'

export const AUDIT_SCORE_VERSION = 'v2' as const
export const SUGGESTION_DEDUCTION = 2
export const SUGGESTION_DEDUCTION_CAP = 20
export const UNCERTAINTY_DEDUCTION = 5
export const UNCERTAINTY_DEDUCTION_CAP = 15
export const BLOCKING_DEDUCTION = 40

export type AuditScoreBand = 'excellent' | 'optimize' | 'review' | '整改'

export interface ScoreableAuditResult {
  checks: AuditCheckResult[]
  coreChecksComplete: boolean
  overallStatus: AuditOverallStatus
}

export interface EffectiveAuditCheck extends AuditCheckResult {
  identity: string
}

export interface AuditCheckDeduplicationGroup {
  identity: string
  effective: EffectiveAuditCheck
  merged: AuditCheckResult[]
}

export interface AuditScoreResult {
  scoreVersion: typeof AUDIT_SCORE_VERSION
  rawScore: number
  score: number
  band: AuditScoreBand
  overallStatus: AuditOverallStatus
  effectiveChecks: EffectiveAuditCheck[]
  counts: { blocking: number; uncertainty: number; suggestion: number }
  deductions: { suggestion: number; uncertainty: number; blocking: number; total: number }
  statusLimit?: { min: number; max: number; reason: AuditOverallStatus }
  deduplication: { groups: AuditCheckDeduplicationGroup[] }
}

function normalize(value: string | undefined): string { return value?.trim() ?? '' }

function identityFor(check: AuditCheckResult): string {
  const category = normalize(check.category)
  const locator = [check.field, check.source, check.location, check.expected, check.actual].map(normalize)
  if (locator.some(Boolean)) return ['structured', category, ...locator].join('|')
  return ['fallback', category, normalize(check.severity), normalize(check.verificationStatus), normalize(check.issue)].join('|')
}

export function getEffectiveChecks(checks: AuditCheckResult[]): EffectiveAuditCheck[] {
  return getEffectiveCheckGroups(checks).map(group => group.effective)
}

export function getEffectiveCheckGroups(checks: AuditCheckResult[]): AuditCheckDeduplicationGroup[] {
  const groups = new Map<string, AuditCheckDeduplicationGroup>()
  for (const check of checks) {
    const identity = identityFor(check)
    const existing = groups.get(identity)
    if (existing) {
      existing.merged.push(check)
      const priority = (item: AuditCheckResult) => {
        const kind = classification(item)
        return kind === 'blocking' ? 2 : kind === 'uncertainty' ? 1 : 0
      }
      if (priority(check) > priority(existing.effective)) existing.effective = { ...check, identity }
    }
    else groups.set(identity, { identity, effective: { ...check, identity }, merged: [] })
  }
  return [...groups.values()]
}

function classification(check: AuditCheckResult): 'blocking' | 'uncertainty' | 'suggestion' {
  if (check.severity === 'blocking' && check.verificationStatus === 'confirmed' && check.category !== 'unreadable' && check.unreadable !== true) return 'blocking'
  if (check.severity === 'blocking' || check.severity === 'review' || check.verificationStatus === 'needs_review' || check.unreadable === true) return 'uncertainty'
  return 'suggestion'
}

function statusLimit(status: AuditOverallStatus): { min: number; max: number; reason: AuditOverallStatus } {
  if (status === 'blocked') return { min: 0, max: 59, reason: status }
  if (status === 'needs_review') return { min: 60, max: 79, reason: status }
  return { min: 80, max: 100, reason: status }
}

function band(score: number): AuditScoreBand {
  if (score >= 90) return 'excellent'
  if (score >= 80) return 'optimize'
  if (score >= 60) return 'review'
  return '整改'
}

export function calculateAuditScore(input: ScoreableAuditResult): AuditScoreResult {
  const overallStatus = calculateOverallStatus({ checks: input.checks, coreChecksComplete: input.coreChecksComplete })
  const deduplicationGroups = getEffectiveCheckGroups(input.checks)
  const effectiveChecks = deduplicationGroups.map(group => group.effective)
  const counts = { blocking: 0, uncertainty: 0, suggestion: 0 }
  for (const check of effectiveChecks) counts[classification(check)] += 1
  const deductions = {
    suggestion: Math.min(counts.suggestion * SUGGESTION_DEDUCTION, SUGGESTION_DEDUCTION_CAP),
    uncertainty: Math.min(counts.uncertainty * UNCERTAINTY_DEDUCTION, UNCERTAINTY_DEDUCTION_CAP),
    blocking: counts.blocking * BLOCKING_DEDUCTION,
    total: 0,
  }
  deductions.total = deductions.suggestion + deductions.uncertainty + deductions.blocking
  const rawScore = Math.max(0, Math.min(100, 100 - deductions.total))
  const limit = statusLimit(overallStatus)
  const score = Math.max(limit.min, Math.min(limit.max, rawScore))
  return { scoreVersion: AUDIT_SCORE_VERSION, rawScore, score, band: band(score), overallStatus, effectiveChecks, counts, deductions, statusLimit: rawScore < limit.min || rawScore > limit.max ? limit : undefined, deduplication: { groups: deduplicationGroups } }
}

export function isScoreableAuditResult(value: unknown): value is ScoreableAuditResult {
  if (!value || typeof value !== 'object') return false
  const result = value as Record<string, unknown>
  return Array.isArray(result.checks) && typeof result.coreChecksComplete === 'boolean' && (result.overallStatus === 'passed' || result.overallStatus === 'needs_review' || result.overallStatus === 'blocked')
}

export function classifyEffectiveCheck(check: AuditCheckResult): 'blocking' | 'uncertainty' | 'suggestion' { return classification(check) }
