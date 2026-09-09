import { deepStrictEqual, match, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createPgAuditFeedbackStore } from '../src/auditFeedback.ts'

test('upserts one organization-scoped feedback row for an existing audit', async () => {
  const calls: Array<{ sql: string; values?: readonly unknown[] }> = []
  const row = {
    id: 'feedback-1', audit_id: 'audit-1', is_correct: false,
    error_type: 'missed_detection', comment: '漏掉医疗宣称',
    created_at: '2026-09-09T00:00:00.000Z', updated_at: '2026-09-09T00:01:00.000Z',
  }
  const pool = {
    async query(sql: string, values?: readonly unknown[]) {
      calls.push({ sql, values })
      return { rows: [row] }
    },
  }
  const store = createPgAuditFeedbackStore(pool as never, { organizationId: 'org-1' })

  const feedback = await store.upsert('audit-1', {
    isCorrect: false, errorType: 'missed_detection', comment: '漏掉医疗宣称',
  })

  deepStrictEqual(feedback, {
    id: 'feedback-1', auditId: 'audit-1', isCorrect: false,
    errorType: 'missed_detection', comment: '漏掉医疗宣称',
    createdAt: '2026-09-09T00:00:00.000Z', updatedAt: '2026-09-09T00:01:00.000Z',
  })
  match(calls[0]?.sql ?? '', /ON CONFLICT \(audit_id\) DO UPDATE/i)
  match(calls[0]?.sql ?? '', /organization_id = \$2/i)
  deepStrictEqual(calls[0]?.values, ['audit-1', 'org-1', false, 'missed_detection', '漏掉医疗宣称'])
})

test('returns null when feedback targets an audit outside the internal organization', async () => {
  const pool = { query: async () => ({ rows: [] }) }
  const store = createPgAuditFeedbackStore(pool as never, { organizationId: 'org-1' })

  strictEqual(await store.upsert('missing', { isCorrect: true, errorType: null, comment: '' }), null)
})
