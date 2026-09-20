import { deepStrictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import { orderStructuredChecks } from './auditCheckDisplay.ts'
import type { AuditCheckResult } from './auditResult.ts'

const check = (issue: string, severity: AuditCheckResult['severity'], verificationStatus: AuditCheckResult['verificationStatus'] = 'confirmed'): AuditCheckResult => ({ issue, severity, verificationStatus })

test('orders structured checks by severity while preserving order within each priority', () => {
  const checks = [check('suggestion 1', 'suggestion'), check('review', 'review'), check('blocking', 'blocking'), check('suggestion 2', 'suggestion'), check('needs review suggestion', 'suggestion', 'needs_review')]
  deepStrictEqual(orderStructuredChecks(checks).map(item => item.issue), ['blocking', 'review', 'needs review suggestion', 'suggestion 1', 'suggestion 2'])
})
