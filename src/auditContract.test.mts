import { deepStrictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import type { AuditLifecyclePhase } from './auditContract.ts'
import type { ServerTaskHistoryItem } from './serverAuditGateway.ts'

test('task lifecycle contract accepts every persisted phase without widening to string', () => {
  const phases: AuditLifecyclePhase[] = ['created', 'recognition', 'review', 'completed', 'failed', 'interrupted']
  const payloads: ServerTaskHistoryItem[] = phases.map((phase, index) => ({ batchId: `batch-${index}`, status: phase === 'completed' ? 'completed' : phase === 'failed' ? 'failed' : phase === 'interrupted' ? 'failed' : index === 0 ? 'pending' : 'processing', phase, salesChannel: 'unspecified', fileCount: 2, createdAt: '2026-01-01T00:00:00.000Z' }))
  deepStrictEqual(payloads.map(payload => payload.phase), phases)
})
