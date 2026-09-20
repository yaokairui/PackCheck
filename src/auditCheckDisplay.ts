import type { AuditCheckResult } from './auditResult'

export function orderStructuredChecks(checks: AuditCheckResult[]): AuditCheckResult[] {
  return checks
    .map((check, index) => ({ check, index }))
    .sort((left, right) => {
      const priority = (check: AuditCheckResult) => check.severity === 'blocking' ? 0 : check.severity === 'review' || check.verificationStatus === 'needs_review' ? 1 : check.severity === 'suggestion' ? 2 : 3
      return priority(left.check) - priority(right.check) || left.index - right.index
    })
    .map(item => item.check)
}
