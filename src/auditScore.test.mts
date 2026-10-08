import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { describe, it } from 'node:test'
import { calculateAuditScore, getEffectiveChecks, isScoreableAuditResult, type ScoreableAuditResult } from './auditScore.ts'
import { parseAuditResult } from './auditResult.ts'

const base = (overrides: Partial<ScoreableAuditResult> = {}): ScoreableAuditResult => ({
  checks: [], coreChecksComplete: true, overallStatus: 'passed', ...overrides,
})

const suggestion = (issue = '优化文案') => ({ category: 'wording_suggestion' as const, severity: 'suggestion' as const, verificationStatus: 'confirmed' as const, issue })
const review = (issue = '无法确认') => ({ category: 'unreadable' as const, severity: 'review' as const, verificationStatus: 'needs_review' as const, issue, unreadable: true })
const blocking = (issue = '明确不一致') => ({ category: 'field_mismatch' as const, severity: 'blocking' as const, verificationStatus: 'confirmed' as const, issue })

describe('calculateAuditScore', () => {
  it('returns a clean v2 score of 100 without changing the result shape', () => {
    const result = calculateAuditScore(base())
    strictEqual(result.scoreVersion, 'v2'); strictEqual(result.rawScore, 100); strictEqual(result.score, 100); strictEqual(result.band, 'excellent')
    deepStrictEqual(Object.keys(result).sort(), ['band', 'counts', 'deductions', 'deduplication', 'effectiveChecks', 'overallStatus', 'rawScore', 'score', 'scoreVersion', 'statusLimit'].sort())
  })

  it('deducts suggestions but keeps three suggestions passed at 94', () => {
    const result = calculateAuditScore(base({ checks: [suggestion('a'), suggestion('b'), suggestion('c')] }))
    strictEqual(result.score, 94); strictEqual(result.overallStatus, 'passed')
  })

  it('deducts five per review and explains the needs-review ceiling', () => {
    const result = calculateAuditScore(base({ checks: [review()], overallStatus: 'needs_review' }))
    strictEqual(result.rawScore, 95); strictEqual(result.deductions.uncertainty, 5); strictEqual(result.score, 79); strictEqual(result.statusLimit?.max, 79); strictEqual(result.statusLimit?.reason, 'needs_review')
  })

  it('caps uncertainty deductions at 15 while retaining status-aware score ranges', () => {
    const twoReviews = calculateAuditScore(base({ checks: [review('a'), review('b')], overallStatus: 'needs_review' }))
    strictEqual(twoReviews.rawScore, 90); strictEqual(twoReviews.deductions.uncertainty, 10); strictEqual(twoReviews.score, 79)
    const manyReviews = calculateAuditScore(base({ checks: Array.from({ length: 5 }, (_, index) => review(`review ${index}`)), overallStatus: 'needs_review' }))
    strictEqual(manyReviews.deductions.uncertainty, 15); strictEqual(manyReviews.rawScore, 85); strictEqual(manyReviews.score, 79)
  })

  it('keeps blocking and suggestion deductions unchanged', () => {
    const blocked = calculateAuditScore(base({ checks: [blocking()], overallStatus: 'blocked' }))
    strictEqual(blocked.deductions.blocking, 40); strictEqual(blocked.rawScore, 60); strictEqual(blocked.score, 59)
    const suggestions = calculateAuditScore(base({ checks: [suggestion('a'), suggestion('b'), suggestion('c')] }))
    strictEqual(suggestions.deductions.suggestion, 6); strictEqual(suggestions.score, 94); strictEqual(suggestions.overallStatus, 'passed')
  })

  it('scores unconfirmed blocking labels as uncertainty rather than blocking', () => {
    const result = calculateAuditScore(base({ checks: [{ severity: 'blocking', verificationStatus: 'needs_review', issue: '无法确认' }], overallStatus: 'needs_review' }))
    strictEqual(result.counts.blocking, 0)
    strictEqual(result.counts.uncertainty, 1)
    strictEqual(result.deductions.blocking, 0)
  })

  it('scores the reported review-plus-suggestion examples with the uncertainty cap', () => {
    const first = calculateAuditScore(base({ checks: [review('r1'), review('r2'), suggestion('s1'), suggestion('s2')], overallStatus: 'needs_review' }))
    strictEqual(first.rawScore, 86); strictEqual(first.score, 79)
    const second = calculateAuditScore(base({ checks: [review('r1'), review('r2'), suggestion('s1'), suggestion('s2'), suggestion('s3'), suggestion('s4')], overallStatus: 'needs_review' }))
    strictEqual(second.rawScore, 82); strictEqual(second.score, 79)
  })

  it('deduplicates structured and fallback identities without merging distinct issues', () => {
    const duplicate = { ...blocking(), field: 'name', source: 'front', location: 'top', expected: 'A', actual: 'B' }
    const distinct = { ...duplicate, actual: 'C' }
    const fallback = suggestion('同一建议')
    const effective = getEffectiveChecks([duplicate, { ...duplicate }, distinct, fallback, { ...fallback }, suggestion('另一建议')])
    strictEqual(effective.length, 4)
    deepStrictEqual(effective.map(item => item.issue), ['明确不一致', '明确不一致', '同一建议', '另一建议'])
    const scored = calculateAuditScore(base({ checks: [duplicate, { ...duplicate }, distinct, fallback, { ...fallback }, suggestion('另一建议')] }))
    strictEqual(scored.deduplication.groups.find(group => group.merged.length > 0)?.merged.length, 1)
  })

  it('keeps the strongest final severity when duplicate checks arrive weaker-first', () => {
    const baseCheck = { category: 'field_mismatch' as const, field: 'specification', expected: '600g', actual: '500g', issue: '净含量不一致' }
    const result = calculateAuditScore(base({
      checks: [
        { ...baseCheck, severity: 'review', verificationStatus: 'needs_review' },
        { ...baseCheck, severity: 'blocking', verificationStatus: 'confirmed' },
      ],
      overallStatus: 'blocked',
    }))
    strictEqual(result.effectiveChecks[0].severity, 'blocking')
    strictEqual(result.counts.blocking, 1)
    strictEqual(result.counts.uncertainty, 0)
  })

  it('does not score legacy results or results missing explicit core completion', () => {
    strictEqual(isScoreableAuditResult(parseAuditResult({ violations: [], suggestions: [] })), false)
    strictEqual(isScoreableAuditResult(parseAuditResult({ checks: [], overallStatus: 'needs_review' })), false)
    strictEqual(isScoreableAuditResult(parseAuditResult({ checks: [], coreChecksComplete: false, overallStatus: 'needs_review' })), true)
  })

  it('caps an empty incomplete audit at the needs-review score ceiling', () => {
    const result = calculateAuditScore(base({ checks: [], coreChecksComplete: false, overallStatus: 'needs_review' }))
    strictEqual(result.rawScore, 100)
    strictEqual(result.score, 79)
    strictEqual(result.overallStatus, 'needs_review')
  })

  it('derives score status from final checks instead of trusting a mismatched caller status', () => {
    const blocked = calculateAuditScore(base({ checks: [blocking()], overallStatus: 'passed' }))
    strictEqual(blocked.overallStatus, 'blocked')
    strictEqual(blocked.score, 59)
    const passed = calculateAuditScore(base({ checks: [], overallStatus: 'blocked' }))
    strictEqual(passed.overallStatus, 'passed')
    strictEqual(passed.score, 100)
  })
})
