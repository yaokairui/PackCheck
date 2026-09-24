import { deepStrictEqual, match, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createPgAuditFeedbackStore } from '../src/auditFeedback.ts'
import type { AuditScope } from '../src/auditScope.ts'

const orgScope: AuditScope = { organizationId: 'org-1', userId: 'user-1', mode: 'org', privileged: true }
const selfScope: AuditScope = { organizationId: 'org-1', userId: 'user-1', mode: 'self', privileged: false }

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

test('upserts one organization-scoped feedback row for an existing audit', async () => {
  calls.length = 0
  const store = createPgAuditFeedbackStore(pool as never)

  const feedback = await store.upsert('audit-1', {
    isCorrect: false, errorType: 'missed_detection', comment: '漏掉医疗宣称',
  }, orgScope)

  deepStrictEqual(feedback, {
    id: 'feedback-1', auditId: 'audit-1', isCorrect: false,
    errorType: 'missed_detection', comment: '漏掉医疗宣称',
    createdAt: '2026-09-09T00:00:00.000Z', updatedAt: '2026-09-09T00:01:00.000Z',
  })
  match(calls[0]?.sql ?? '', /ON CONFLICT \(audit_id\) DO UPDATE/i)
  match(calls[0]?.sql ?? '', /organization_id = \$2/i)
  strictEqual(calls[0]?.sql?.includes('created_by_user_id'), false)
  deepStrictEqual(calls[0]?.values, ['audit-1', 'org-1', false, 'missed_detection', '漏掉医疗宣称'])
})

// The owner check lives inside the INSERT...SELECT, so a member writing to somebody else's audit
// matches no row and silently writes nothing.
test('member upsert is narrowed to the rows they created', async () => {
  calls.length = 0
  await createPgAuditFeedbackStore(pool as never)
    .upsert('audit-1', { isCorrect: true, errorType: null, comment: '' }, selfScope)

  match(calls[0]?.sql ?? '', /AND created_by_user_id = \$6/)
  deepStrictEqual(calls[0]?.values, ['audit-1', 'org-1', true, null, '', 'user-1'])
})

test('member feedback read is joined through the owning audit item', async () => {
  calls.length = 0
  await createPgAuditFeedbackStore(pool as never).get('audit-1', selfScope)

  match(calls[0]?.sql ?? '', /INNER JOIN audit_items audit/)
  match(calls[0]?.sql ?? '', /audit\.created_by_user_id = \$3/)
  deepStrictEqual(calls[0]?.values, ['audit-1', 'org-1', 'user-1'])
})

test('returns null when feedback targets an audit outside the internal organization', async () => {
  const empty = { query: async () => ({ rows: [] }) }
  const store = createPgAuditFeedbackStore(empty as never)

  strictEqual(await store.upsert('missing', { isCorrect: true, errorType: null, comment: '' }, orgScope), null)
})
