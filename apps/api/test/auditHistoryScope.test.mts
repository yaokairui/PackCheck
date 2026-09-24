import { match, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createPgAuditHistoryStore } from '../src/auditHistory.ts'
import type { AuditScope } from '../src/auditScope.ts'

const member: AuditScope = { organizationId: 'org-1', userId: 'user-a', mode: 'self', privileged: false }
const admin: AuditScope = { organizationId: 'org-1', userId: 'user-b', mode: 'org', privileged: true }

function capture(options: { countRows?: unknown[]; dataRows?: unknown[] } = {}) {
  const countRows = options.countRows ?? [{ count: '0' }]
  const dataRows = options.dataRows ?? []
  const calls: Array<{ sql: string; values: readonly unknown[] }> = []
  const pool = {
    query: async (sql: string, values: readonly unknown[] = []) => {
      calls.push({ sql, values })
      return { rows: (sql.trimStart().toUpperCase().startsWith('SELECT COUNT') ? countRows : dataRows) as never }
    },
  } as never
  return { calls, pool }
}

const batchRow = {
  id: 'batch-1', batch_id: 'batch-1', status: 'completed', file_count: 1, sales_channel: 'online',
  result: {}, created_at: '2026-01-01', completed_count: 1, failed_count: 0, audit_mode: 'comparison',
}

test('member task list is narrowed to their own rows and keeps the organization predicate', async () => {
  const { calls, pool } = capture()
  await createPgAuditHistoryStore(pool).listTasks!({ page: 1, pageSize: 20 }, member)

  for (const call of calls) {
    match(call.sql, /b\.organization_id = \$1/)
    match(call.sql, /b\.created_by_user_id = \$2/)
    strictEqual(call.values[0], 'org-1')
    strictEqual(call.values[1], 'user-a')
  }
})

test('admin task list keeps the organization predicate and drops the owner predicate', async () => {
  const { calls, pool } = capture()
  await createPgAuditHistoryStore(pool).listTasks!({ page: 1, pageSize: 20 }, admin)

  strictEqual(calls.length, 2)
  for (const call of calls) {
    match(call.sql, /b\.organization_id = \$1/)
    strictEqual(call.sql.includes('created_by_user_id = $'), false)
  }
})

// The owner filter is appended after the joined filters, so its parameter number has to follow the
// search and status values that were pushed before it.
test('member narrowing composes with search and status filters without renumbering parameters', async () => {
  const { calls, pool } = capture()
  await createPgAuditHistoryStore(pool).listTasks!({ page: 1, pageSize: 20, search: '胶囊', status: 'completed' }, member)

  for (const call of calls) {
    match(call.sql, /b\.created_by_user_id = \$4/)
    strictEqual(call.values[3], 'user-a')
  }
})

test('admin task list joins the owner so the shared history can name who ran it', async () => {
  const { calls, pool } = capture({ countRows: [{ count: '1' }], dataRows: [{ ...batchRow, owner_id: 'user-a', owner_name: '小王' }] })
  const result = await createPgAuditHistoryStore(pool).listTasks!({ page: 1, pageSize: 20 }, admin)

  strictEqual(calls[1]?.sql.includes('LEFT JOIN users u'), true)
  strictEqual(result.items[0]?.owner?.displayName, '小王')
})

test('member task list does not expose an owner field', async () => {
  const { pool } = capture({ countRows: [{ count: '1' }], dataRows: [{ ...batchRow, owner_id: 'user-a', owner_name: '小王' }] })
  const result = await createPgAuditHistoryStore(pool).listTasks!({ page: 1, pageSize: 20 }, member)
  strictEqual(result.items[0]?.owner, undefined)
})

test('member task detail is scoped on both the batch and its items', async () => {
  const { calls, pool } = capture()
  strictEqual(await createPgAuditHistoryStore(pool).getTask!('batch-1', member), null)

  strictEqual(calls.length, 1)
  match(calls[0]?.sql ?? '', /organization_id=\$2/)
  match(calls[0]?.sql ?? '', /created_by_user_id = \$3/)
  strictEqual(calls[0]?.values[2], 'user-a')
})

test('member image lookup is scoped, so a leaked URL cannot fetch another user packaging photo', async () => {
  const { calls, pool } = capture()
  strictEqual(await createPgAuditHistoryStore(pool).getImageKeys!('item-1', member), null)
  match(calls[0]?.sql ?? '', /created_by_user_id = \$3/)
  strictEqual(calls[0]?.values[2], 'user-a')

  const adminCapture = capture()
  await createPgAuditHistoryStore(adminCapture.pool).getImageKeys!('item-1', admin)
  strictEqual(adminCapture.calls[0]?.sql.includes('created_by_user_id = $'), false)
})

test('member rename is scoped to their own batch', async () => {
  const { calls, pool } = capture()
  await createPgAuditHistoryStore(pool).patchTaskDisplayName!('batch-1', '新名称', member)
  match(calls[0]?.sql ?? '', /display_product_name=\$1/)
  match(calls[0]?.sql ?? '', /created_by_user_id = \$4/)
  strictEqual(calls[0]?.values[3], 'user-a')
})

test('legacy audit list and single read are scoped for members and unscoped for admins', async () => {
  const memberRead = capture()
  await createPgAuditHistoryStore(memberRead.pool).list({ page: 1, pageSize: 20 }, member)
  match(memberRead.calls[1]?.sql ?? '', /organization_id = \$1/)
  match(memberRead.calls[1]?.sql ?? '', /created_by_user_id = \$2/)

  const adminRead = capture()
  await createPgAuditHistoryStore(adminRead.pool).get('item-1', admin)
  strictEqual(adminRead.calls[0]?.sql.includes('created_by_user_id = $'), false)
  match(adminRead.calls[0]?.sql ?? '', /organization_id = \$2/)
})

// Restart cleanup spans the organization on purpose: every account shares it, so another user's
// stuck task must still be marked interrupted.
test('restart interruption never narrows by user', async () => {
  const sql: string[] = []
  const client = { query: async (statement: string) => { sql.push(statement); return { rows: [] } }, release() {} }
  await createPgAuditHistoryStore({ connect: async () => client } as never).interruptTasks!(admin)

  strictEqual(sql.some(statement => statement.includes('created_by_user_id = $')), false)
  strictEqual(sql.filter(statement => statement.includes('organization_id')).length, 2)
})
