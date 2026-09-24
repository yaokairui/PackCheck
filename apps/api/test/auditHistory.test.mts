import { rejects, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createPgAuditHistoryStore } from '../src/auditHistory.ts'
import type { AuditScope } from '../src/auditScope.ts'

const files = Array.from({ length: 5 }, (_, i) => ({ originalFilename: `f${i}.png`, mediaType: 'image/png', fileSize: i + 1, inputRole: i === 0 ? 'reference' as const : 'package' as const }))

// Organization-wide scope keeps these tests on persistence shape; per-user narrowing is covered by
// auditHistoryScope.test.mts.
const scope: AuditScope = { organizationId: 'org', userId: 'user', mode: 'org', privileged: true }
const scopeA: AuditScope = { organizationId: 'org-a', userId: 'user', mode: 'org', privileged: true }

function fakePool(failAt = 0) {
  const calls: Array<{ sql: string; values?: unknown[] }> = []
  let itemCount = 0
  const client = { query: async (sql: string, values?: unknown[]) => { calls.push({ sql, values }); if (sql.includes('audit_batches')) return { rows: [{ id: 'batch-1' }] }; if (sql.includes('audit_items')) { itemCount++; if (itemCount === failAt) throw new Error('insert failed'); return { rows: [{ id: `item-${itemCount}` }] } } return { rows: [] } }, release() {} }
  return { calls, pool: { connect: async () => client } as never }
}

test('recordTask inserts one pending batch and N role-tagged pending items transactionally', async () => {
  const { pool, calls } = fakePool()
  const result = await createPgAuditHistoryStore(pool).recordTask!({ auditMode: 'comparison', salesChannel: 'online', files, response: { success: true } }, scope)
  strictEqual(result.batchId, 'batch-1'); strictEqual(calls.filter(c => c.sql.includes('INSERT INTO audit_items')).length, 5)
  strictEqual(calls.filter(c => c.sql === 'COMMIT').length, 1); strictEqual(calls.filter(c => c.sql === 'ROLLBACK').length, 0)
  for (const call of calls.filter(c => c.sql.includes('INSERT INTO audit_items'))) { strictEqual(call.values?.[0], 'batch-1'); strictEqual(call.values?.[8], 'pending'); strictEqual(call.values?.[9], '{}') }
  strictEqual(calls[1]?.sql.includes('NULL) RETURNING id'), true)
  const batchInsert = calls.find(call => call.sql.includes('INSERT INTO audit_batches'))
  strictEqual(batchInsert?.values?.[11], null)
})

test('recordTask attributes the batch and every item to the calling user', async () => {
  const { pool, calls } = fakePool()
  await createPgAuditHistoryStore(pool).recordTask!({ auditMode: 'document', salesChannel: 'unspecified', files: [files[0]!], response: { success: true } }, scope)
  strictEqual(calls.find(call => call.sql.includes('INSERT INTO audit_batches'))?.values?.[1], 'user')
  strictEqual(calls.find(call => call.sql.includes('INSERT INTO audit_items'))?.values?.[2], 'user')
})

test('recordTask rolls back when an item insert fails', async () => {
  const { pool, calls } = fakePool(3)
  await rejects(createPgAuditHistoryStore(pool).recordTask!({ auditMode: 'document', salesChannel: 'unspecified', files, response: { success: true } }, scope))
  strictEqual(calls.at(-1)?.sql, 'ROLLBACK'); strictEqual(calls.some(c => c.sql === 'COMMIT'), false)
})

test('getTask preserves pending item status and task fields', async () => {
  const pool = { query: async (sql: string) => sql.includes('FROM audit_batches') ? { rows: [{ id: 'batch-1', status: 'pending', file_count: 1, sales_channel: 'online', result: {}, created_at: '2026-01-01' }] } : { rows: [{ id: 'item-1', batch_id: 'batch-1', original_filename: 'x.png', media_type: 'image/png', file_size: 3, status: 'pending', created_at: '2026-01-01', input_role: 'reference', extraction: null }] } } as never
  const task = await createPgAuditHistoryStore(pool).getTask!('batch-1', scope)
  strictEqual(task?.items[0]?.status, 'pending'); strictEqual(task?.items[0]?.inputRole, 'reference'); strictEqual(task?.items[0]?.fileSize, 3)
})

test('failure finalization uses a transaction and rolls back on an update error', async () => {
  const calls: string[] = []
  const client = { query: async (sql: string) => { calls.push(sql); if (sql.includes('error_message=\'task_aborted\'')) throw new Error('db failed'); return { rows: [] } }, release() {} }
  const store = createPgAuditHistoryStore({ connect: async () => client } as never)
  await rejects(store.failTaskAndRemainingItems!('batch', 'item-3', 'request_error', scope))
  strictEqual(calls[0], 'BEGIN'); strictEqual(calls.includes('COMMIT'), false); strictEqual(calls.at(-1), 'ROLLBACK')
})

test('failure finalization commits its item and batch updates atomically', async () => {
  const calls: string[] = []
  const client = { query: async (sql: string) => { calls.push(sql); return { rows: [] } }, release() {} }
  const store = createPgAuditHistoryStore({ connect: async () => client } as never)
  await store.failTaskAndRemainingItems!('batch', 'item-3', 'request_error', scope)
  strictEqual(calls[0], 'BEGIN'); strictEqual(calls.at(-1), 'COMMIT'); strictEqual(calls.includes('ROLLBACK'), false); strictEqual(calls.filter(sql => sql.startsWith('UPDATE audit_items')).length, 2)
})

test('saveItemExtraction counts only completed items after each file', async () => {
  const sql: string[] = []
  const pool = { query: async (statement: string) => { sql.push(statement); return { rows: [] } } } as never
  const store = createPgAuditHistoryStore(pool)
  await store.saveItemExtraction!('item-1', {}, scope)
  await store.saveItemExtraction!('item-2', {}, scope)
  const countQueries = sql.filter(value => value.includes('UPDATE audit_batches SET completed_count'))
  strictEqual(countQueries.length, 2)
  strictEqual(countQueries.every(value => value.includes("status='completed'")), true)
})

test('failed item finalization persists failed phase', async () => {
  const sql: string[] = []
  const client = { query: async (statement: string) => { sql.push(statement); return { rows: [] } }, release() {} }
  const store = createPgAuditHistoryStore({ connect: async () => client } as never)
  await store.failTaskAndRemainingItems!('batch', 'item-1', 'request_error', scope)
  strictEqual(sql.some(value => value.includes("status='failed', phase='failed'")), true)
})

test('display-name patch is organization-scoped and preserves the original audit fields', async () => {
  const calls: Array<{ sql: string; values?: unknown[] }> = []
  const pool = { query: async (sql: string, values?: unknown[]) => { calls.push({ sql, values }); if (sql.includes('FROM audit_batches')) return { rows: [{ id: 'batch-1', product_name: '原始名称', status: 'completed', phase: 'completed', review_status: 'passed', result: {}, file_count: 1, sales_channel: 'online', created_at: '2026-01-01' }] }; return { rows: [{ id: 'item-1', batch_id: 'batch-1', original_filename: 'x.png', media_type: 'image/png', file_size: 1, status: 'completed', input_role: 'reference', extraction: { fields: {} }, created_at: '2026-01-01' }] } } } as never
  const task = await createPgAuditHistoryStore(pool).patchTaskDisplayName!('batch-1', '新名称', scopeA)
  strictEqual(task?.productName, '原始名称'); strictEqual(calls[0]?.sql.includes('display_product_name=$1'), true); strictEqual(calls[0]?.values?.[0], '新名称'); strictEqual(calls[0]?.values?.[2], 'org-a')
  calls.length = 0; await createPgAuditHistoryStore(pool).patchTaskDisplayName!('batch-1', null, scopeA); strictEqual(calls[0]?.values?.[0], null)
})

test('restart interruption updates only active items and recomputes both counts without AI calls', async () => {
  const sql: string[] = []; const client = { query: async (statement: string) => { sql.push(statement); return { rows: [] } }, release() {} }; const pool = { connect: async () => client } as never
  await createPgAuditHistoryStore(pool).interruptTasks!(scopeA)
  strictEqual(sql[0], 'BEGIN'); strictEqual(sql.at(-1), 'COMMIT'); strictEqual(sql.includes('ROLLBACK'), false)
  strictEqual(sql.filter(statement => statement.startsWith('UPDATE audit_items')).length, 1)
  strictEqual(sql[1].includes("status='failed'"), true); strictEqual(sql[2].includes("phase='interrupted'"), true); strictEqual(sql[2].includes("status='completed'"), true); strictEqual(sql[2].includes("status='failed'"), true)
})

test('restart interruption rolls back item updates when the batch update fails', async () => {
  const sql: string[] = []; const client = { query: async (statement: string) => { sql.push(statement); if (statement.startsWith('UPDATE audit_batches')) throw new Error('batch update failed'); return { rows: [] } }, release() {} }; const pool = { connect: async () => client } as never
  await rejects(createPgAuditHistoryStore(pool).interruptTasks!(scopeA))
  strictEqual(sql[0], 'BEGIN'); strictEqual(sql.some(statement => statement === 'COMMIT'), false); strictEqual(sql.at(-1), 'ROLLBACK')
})
