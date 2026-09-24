import { match, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createPgInviteCodeStore } from '../src/inviteCodes.ts'

interface Captured { sql: string; values?: readonly unknown[] }

function recordingPool(rows: unknown[] = []) {
  const calls: Captured[] = []
  const pool = { query: async (sql: string, values?: readonly unknown[]) => { calls.push({ sql, values }); return { rows: rows as never } } } as never
  return { calls, pool }
}

const inviteRow = {
  id: 'invite-1', code: 'A1B2C3D4E5F6A7B8', label: '客户 A 试用', role: 'member',
  used_at: null, revoked_at: null, expires_at: null, created_at: '2026-09-01T00:00:00.000Z', used_by_email: null,
}

test('create issues an unambiguous uppercase code and records the requested role', async () => {
  const { calls, pool } = recordingPool([inviteRow])
  const created = await createPgInviteCodeStore(pool).create({ label: '客户 A 试用', role: 'member', expiresInDays: 7, createdBy: 'admin-1' })

  match(created.code, /^[0-9A-F]{16}$/)
  strictEqual(created.role, 'member')
  const insert = calls.find(call => call.sql.includes('INSERT INTO invite_codes'))
  strictEqual(insert?.values?.[1], '客户 A 试用')
  strictEqual(insert?.values?.[2], 'member')
  strictEqual(insert?.values?.[3], 'admin-1')
  strictEqual(insert?.values?.[4], 7)
})

test('create leaves the code open-ended when no expiry is requested', async () => {
  const { calls, pool } = recordingPool([inviteRow])
  await createPgInviteCodeStore(pool).create({ role: 'admin', createdBy: 'admin-1' })
  strictEqual(calls.find(call => call.sql.includes('INSERT INTO invite_codes'))?.values?.[4], null)
})

test('claim is a guarded update so only one registration can win a code', async () => {
  const { calls, pool } = recordingPool([{ id: 'invite-1', role: 'member' }])
  const claimed = await createPgInviteCodeStore(pool).claim(
    { query: async (sql: string, values?: readonly unknown[]) => { calls.push({ sql, values }); return { rows: [{ id: 'invite-1', role: 'member' }] } } } as never,
    '  a1b2c3d4e5f6a7b8  ',
    'user-1',
  )

  strictEqual(claimed?.role, 'member')
  const update = calls[0]
  match(update?.sql ?? '', /UPDATE invite_codes/)
  // The whole claim is this predicate: an already-used, revoked or expired code matches nothing.
  match(update?.sql ?? '', /used_at IS NULL/)
  match(update?.sql ?? '', /revoked_at IS NULL/)
  match(update?.sql ?? '', /expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP/)
  match(update?.sql ?? '', /RETURNING/)
  strictEqual(update?.values?.[0], 'A1B2C3D4E5F6A7B8')
  strictEqual(update?.values?.[1], 'user-1')
})

test('claim reports failure when the guarded update matches no row', async () => {
  const { pool } = recordingPool([])
  const client = { query: async () => ({ rows: [] }) } as never
  strictEqual(await createPgInviteCodeStore(pool).claim(client, 'USED-CODE', 'user-1'), undefined)
})

/** Returns rows chosen by the statement that was issued, so multi-step flows can be scripted. */
function scriptedPool(script: (sql: string) => unknown[]) {
  const calls: Captured[] = []
  const pool = { query: async (sql: string, values?: readonly unknown[]) => { calls.push({ sql, values }); return { rows: script(sql) as never } } } as never
  return { calls, pool }
}

test('revoke refuses to retract a code that somebody already registered with', async () => {
  const { calls, pool } = scriptedPool(sql => (sql.includes('used_at IS NOT NULL') ? [{ id: 'invite-1' }] : []))
  strictEqual(await createPgInviteCodeStore(pool).revoke('invite-1'), 'unavailable')
  // Short-circuits before issuing any UPDATE.
  strictEqual(calls.length, 1)
})

test('revoke marks an open code that is neither used nor already revoked', async () => {
  const { calls, pool } = scriptedPool(sql => (sql.includes('used_at IS NOT NULL') ? [] : sql.includes('SET revoked_at') ? [{ id: 'invite-1' }] : []))
  strictEqual(await createPgInviteCodeStore(pool).revoke('invite-1'), 'revoked')
  strictEqual(calls.length, 2)
  match(calls[1]?.sql ?? '', /SET revoked_at = CURRENT_TIMESTAMP/)
  match(calls[1]?.sql ?? '', /revoked_at IS NULL/)
  match(calls[1]?.sql ?? '', /used_at IS NULL/)
})

test('revoke reports missing when nothing matches the code id', async () => {
  const { calls, pool } = scriptedPool(() => [])
  strictEqual(await createPgInviteCodeStore(pool).revoke('nope'), 'missing')
  strictEqual(calls.length, 2)
})

test('list reports expiry as a distinct state from revoked and used', async () => {
  const { pool } = recordingPool([
    { ...inviteRow, id: 'a' },
    { ...inviteRow, id: 'b', used_at: '2026-09-02T00:00:00.000Z', used_by_email: 'a@example.com' },
    { ...inviteRow, id: 'c', revoked_at: '2026-09-02T00:00:00.000Z' },
    { ...inviteRow, id: 'd', expires_at: '2000-01-01T00:00:00.000Z' },
    { ...inviteRow, id: 'e', expires_at: '2999-01-01T00:00:00.000Z' },
  ])
  const items = await createPgInviteCodeStore(pool).list()
  strictEqual(items.map(item => item.state).join(','), 'open,used,revoked,expired,open')
  strictEqual(items[1]?.usedByEmail, 'a@example.com')
  strictEqual(items[0]?.usedByEmail, undefined)
})
