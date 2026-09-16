import { rejects, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import { createPgAuditHistoryStore } from '../src/auditHistory.ts'

const files = Array.from({ length: 5 }, (_, i) => ({ originalFilename: `f${i}.png`, mediaType: 'image/png', fileSize: i + 1, inputRole: i === 0 ? 'reference' as const : 'package' as const }))

function fakePool(failAt = 0) {
  const calls: Array<{ sql: string; values?: unknown[] }> = []
  let itemCount = 0
  const client = { query: async (sql: string, values?: unknown[]) => { calls.push({ sql, values }); if (sql.includes('audit_batches')) return { rows: [{ id: 'batch-1' }] }; if (sql.includes('audit_items')) { itemCount++; if (itemCount === failAt) throw new Error('insert failed'); return { rows: [{ id: `item-${itemCount}` }] } } return { rows: [] } }, release() {} }
  return { calls, pool: { connect: async () => client } as never }
}

test('recordTask inserts one pending batch and N role-tagged pending items transactionally', async () => {
  const { pool, calls } = fakePool()
  const result = await createPgAuditHistoryStore(pool, { organizationId: 'org', userId: 'user' }).recordTask!( { auditMode: 'comparison', salesChannel: 'online', files, response: { success: true } })
  strictEqual(result.batchId, 'batch-1'); strictEqual(calls.filter(c => c.sql.includes('INSERT INTO audit_items')).length, 5)
  strictEqual(calls.filter(c => c.sql === 'COMMIT').length, 1); strictEqual(calls.filter(c => c.sql === 'ROLLBACK').length, 0)
  for (const call of calls.filter(c => c.sql.includes('INSERT INTO audit_items'))) { strictEqual(call.values?.[0], 'batch-1'); strictEqual(call.values?.[7], 'pending'); strictEqual(call.values?.[8], '{}') }
  strictEqual(calls[1]?.sql.includes('NULL) RETURNING id'), true)
})

test('recordTask rolls back when an item insert fails', async () => {
  const { pool, calls } = fakePool(3)
  await rejects(createPgAuditHistoryStore(pool, { organizationId: 'org', userId: 'user' }).recordTask!({ auditMode: 'document', salesChannel: 'unspecified', files, response: { success: true } }))
  strictEqual(calls.at(-1)?.sql, 'ROLLBACK'); strictEqual(calls.some(c => c.sql === 'COMMIT'), false)
})

test('getTask preserves pending item status and task fields', async () => {
  const pool = { query: async (sql: string) => sql.includes('FROM audit_batches') ? { rows: [{ id: 'batch-1', status: 'pending', file_count: 1, sales_channel: 'online', result: {}, created_at: '2026-01-01' }] } : { rows: [{ id: 'item-1', batch_id: 'batch-1', original_filename: 'x.png', media_type: 'image/png', file_size: 3, status: 'pending', created_at: '2026-01-01', input_role: 'reference', extraction: null }] } } as never
  const task = await createPgAuditHistoryStore(pool, { organizationId: 'org', userId: 'user' }).getTask!('batch-1')
  strictEqual(task?.items[0]?.status, 'pending'); strictEqual(task?.items[0]?.inputRole, 'reference'); strictEqual(task?.items[0]?.fileSize, 3)
})

test('failure finalization uses a transaction and rolls back on an update error', async () => {
  const calls: string[] = []
  const client = { query: async (sql: string) => { calls.push(sql); if (sql.includes('error_message=\'task_aborted\'')) throw new Error('db failed'); return { rows: [] } }, release() {} }
  const store = createPgAuditHistoryStore({ connect: async () => client } as never, { organizationId: 'org', userId: 'user' })
  await rejects(store.failTaskAndRemainingItems!('batch', 'item-3', 'request_error'))
  strictEqual(calls[0], 'BEGIN'); strictEqual(calls.includes('COMMIT'), false); strictEqual(calls.at(-1), 'ROLLBACK')
})

test('failure finalization commits its item and batch updates atomically', async () => {
  const calls: string[] = []
  const client = { query: async (sql: string) => { calls.push(sql); return { rows: [] } }, release() {} }
  const store = createPgAuditHistoryStore({ connect: async () => client } as never, { organizationId: 'org', userId: 'user' })
  await store.failTaskAndRemainingItems!('batch', 'item-3', 'request_error')
  strictEqual(calls[0], 'BEGIN'); strictEqual(calls.at(-1), 'COMMIT'); strictEqual(calls.includes('ROLLBACK'), false); strictEqual(calls.filter(sql => sql.startsWith('UPDATE audit_items')).length, 2)
})
