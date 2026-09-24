import { deepStrictEqual, match, ok, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createPgAccountStore, normalizeEmail } from '../src/accounts.ts'

interface Captured { sql: string; values?: readonly unknown[] }

function fakeTx(rowsFor: (sql: string) => unknown[]) {
  const calls: Captured[] = []
  const client = {
    query: async (sql: string, values?: readonly unknown[]) => { calls.push({ sql, values }); return { rows: rowsFor(sql) as never } },
    release() {},
  }
  return { calls, client, pool: { connect: async () => client } as never }
}

const EMAIL = 'sales@example.com'

test('normalizeEmail trims and lowercases before anything is stored or looked up', () => {
  strictEqual(normalizeEmail('  Boss@Example.COM '), 'boss@example.com')
})

test('register creates the user, claims the code, then adds the membership and commits', async () => {
  const { calls, pool } = fakeTx(sql =>
    sql.includes('SELECT id FROM users WHERE email') ? []
      : sql.includes('INSERT INTO users') ? [{ id: 'user-9', email: EMAIL, display_name: '小王', status: 'active', created_at: '2026-09-01T00:00:00.000Z' }]
        : sql.includes('UPDATE invite_codes') ? [{ id: 'invite-1', role: 'member' }]
          : [])

  const result = await createPgAccountStore(pool, { organizationId: 'org-1' })
    .register({ inviteCode: 'ABC', email: EMAIL, displayName: '小王', passwordHash: 'scrypt$x' })

  strictEqual(result.kind, 'ok')
  if (result.kind !== 'ok') return
  strictEqual(result.user.id, 'user-9')
  strictEqual(result.organizationId, 'org-1')

  // Order matters: the code can only be claimed after the user id exists, and the membership can
  // only be written once the claim proved the requested role.
  const sequence = calls
    .filter(call => ['INSERT INTO users', 'UPDATE invite_codes', 'INSERT INTO memberships', 'COMMIT'].some(fragment => call.sql.includes(fragment)))
    .map(call => ['INSERT INTO users', 'UPDATE invite_codes', 'INSERT INTO memberships', 'COMMIT'].find(fragment => call.sql.includes(fragment)))
  strictEqual(sequence.join(' → '), 'INSERT INTO users → UPDATE invite_codes → INSERT INTO memberships → COMMIT')
  ok(calls.some(call => call.sql === 'COMMIT'))
  strictEqual(calls.some(call => call.sql === 'ROLLBACK'), false)
  // The membership role is taken from the claimed code, not from the client.
  strictEqual(calls.find(call => call.sql.includes('INSERT INTO memberships'))?.values?.[2], 'member')
})

test('register rolls back and reports an unusable code', async () => {
  const { calls, pool } = fakeTx(sql =>
    sql.includes('SELECT id FROM users WHERE email') ? []
      : sql.includes('INSERT INTO users') ? [{ id: 'user-9', email: EMAIL, display_name: '小王', status: 'active', created_at: '2026-09-01' }]
        : [])

  const result = await createPgAccountStore(pool, { organizationId: 'org-1' })
    .register({ inviteCode: 'USED', email: EMAIL, displayName: '小王', passwordHash: 'scrypt$x' })

  strictEqual(result.kind, 'code-unavailable')
  strictEqual(calls.at(-1)?.sql, 'ROLLBACK')
  strictEqual(calls.some(call => call.sql.includes('INSERT INTO memberships')), false)
  strictEqual(calls.some(call => call.sql === 'COMMIT'), false)
})

test('register reports a taken email before inserting anything', async () => {
  const { calls, pool } = fakeTx(sql => (sql.includes('SELECT id FROM users WHERE email') ? [{ id: 'existing' }] : []))
  const result = await createPgAccountStore(pool, { organizationId: 'org-1' })
    .register({ inviteCode: 'ABC', email: EMAIL, displayName: 'x', passwordHash: 'scrypt$x' })

  strictEqual(result.kind, 'email-taken')
  strictEqual(calls.some(call => call.sql.includes('INSERT INTO users')), false)
  strictEqual(calls.at(-1)?.sql, 'ROLLBACK')
})

test('findForLogin returns the stored hash with the organization needed to open a session', async () => {
  const calls: Captured[] = []
  const pool = { query: async (sql: string, values?: readonly unknown[]) => { calls.push({ sql, values }); return { rows: [{ id: 'user-9', email: EMAIL, password_hash: 'scrypt$h', status: 'active', organization_id: 'org-1' }] } } } as never
  const record = await createPgAccountStore(pool, { organizationId: 'org-1' }).findForLogin(EMAIL)

  strictEqual(record?.userId, 'user-9')
  strictEqual(record?.organizationId, 'org-1')
  strictEqual(record?.passwordHash, 'scrypt$h')
  strictEqual(calls[0]?.values?.[0], EMAIL)
})

test('findForLogin reports an unknown email as no record', async () => {
  const pool = { query: async () => ({ rows: [] }) } as never
  strictEqual(await createPgAccountStore(pool, { organizationId: 'org-1' }).findForLogin(EMAIL), undefined)
})

test('updateUser writes status on users and role on memberships in one transaction', async () => {
  const { calls, pool } = fakeTx(sql => (sql.includes('SELECT u.id, u.email') ? [{ id: 'user-9', email: EMAIL, display_name: '小王', role: 'admin', status: 'disabled', last_login_at: null, created_at: '2026-09-01' }] : []))
  const updated = await createPgAccountStore(pool, { organizationId: 'org-1' })
    .updateUser('user-9', { status: 'disabled', role: 'admin' })

  strictEqual(updated?.role, 'admin')
  strictEqual(updated?.status, 'disabled')
  ok(calls.some(call => call.sql.includes('UPDATE users SET status')))
  ok(calls.some(call => call.sql.includes('UPDATE memberships SET role')))
  strictEqual(calls.some(call => call.sql.includes('UPDATE users SET role')), false)
  ok(calls.some(call => call.sql === 'COMMIT'))
})

test('updateUser does nothing when no field is supplied', async () => {
  const { calls, pool } = fakeTx(() => [])
  strictEqual(await createPgAccountStore(pool, { organizationId: 'org-1' }).updateUser('user-9', {}), undefined)
  strictEqual(calls.filter(call => call.sql.startsWith('UPDATE')).length, 0)
})

test('listUsers is bounded to the configured organization', async () => {
  const calls: Captured[] = []
  const pool = { query: async (sql: string, values?: readonly unknown[]) => { calls.push({ sql, values }); return { rows: [] } } } as never
  deepStrictEqual(await createPgAccountStore(pool, { organizationId: 'org-1' }).listUsers(), [])
  match(calls[0]?.sql ?? '', /m\.organization_id = \$1/)
  strictEqual(calls[0]?.values?.[0], 'org-1')
})
