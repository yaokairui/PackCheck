import { ok, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { ensureSeedAdminPassword } from '../src/bootstrap.ts'

interface Captured { sql: string; values?: readonly unknown[] }

function scriptedPool(script: (sql: string) => unknown[]) {
  const calls: Captured[] = []
  const pool = { query: async (sql: string, values?: readonly unknown[]) => { calls.push({ sql, values }); return { rows: script(sql) as never } } } as never
  const logs: string[] = []
  return { calls, logs, pool, log: (message: string) => { logs.push(message) } }
}

const SEED_ID = '00000000-0000-0000-0000-000000000002'
const INPUT = { email: 'Boss@Example.com', password: 'a-sufficiently-long-secret', displayName: '老板' }

test('normalises the configured email and sets a real hash on the pilot account', async () => {
  const { calls, logs, pool, log } = scriptedPool(sql =>
    sql.includes('COUNT(*)') ? [{ count: '0' }]
      : sql.includes('SELECT id FROM users WHERE email') ? []
        : sql.includes('UPDATE users') ? [{ id: SEED_ID }]
          : [])

  strictEqual(await ensureSeedAdminPassword(pool, SEED_ID, INPUT, log), 'updated')
  const update = calls.find(call => call.sql.includes('UPDATE users'))
  strictEqual(update?.values?.[1], 'boss@example.com')
  strictEqual(update?.values?.[2], '老板')
  ok(String(update?.values?.[3]).startsWith('scrypt$'))
  ok(logs.some(line => line.includes('移除 BOOTSTRAP_ADMIN')))
})

test('never writes the password itself into SQL values or logs', async () => {
  const { calls, logs, pool, log } = scriptedPool(sql =>
    sql.includes('COUNT(*)') ? [{ count: '0' }] : sql.includes('UPDATE users') ? [{ id: SEED_ID }] : [])
  await ensureSeedAdminPassword(pool, SEED_ID, INPUT, log)

  for (const call of calls) ok(!call.values?.some(value => String(value).includes(INPUT.password)))
  strictEqual(logs.some(line => line.includes(INPUT.password)), false)
})

test('skips once any account already has a real password, so leftover env cannot overwrite it', async () => {
  const { calls, pool, log } = scriptedPool(sql => (sql.includes('COUNT(*)') ? [{ count: '2' }] : []))
  strictEqual(await ensureSeedAdminPassword(pool, SEED_ID, INPUT, log), 'skipped')
  strictEqual(calls.length, 1)
  strictEqual(calls.some(call => call.sql.includes('UPDATE users')), false)
})

test('skips quietly when bootstrap is not configured', async () => {
  const { calls, logs, pool, log } = scriptedPool(() => [])
  strictEqual(await ensureSeedAdminPassword(pool, SEED_ID, undefined, log), 'skipped')
  strictEqual(calls.length, 0)
  strictEqual(logs.length, 0)
})

test('rejects a password below the policy length without touching users', async () => {
  const { calls, logs, pool, log } = scriptedPool(sql => (sql.includes('COUNT(*)') ? [{ count: '0' }] : []))
  strictEqual(await ensureSeedAdminPassword(pool, SEED_ID, { ...INPUT, password: 'short' }, log), 'rejected')
  strictEqual(calls.some(call => call.sql.includes('UPDATE users')), false)
  ok(logs.some(line => line.includes('至少')))
})

test('rejects an email that already belongs to a different account', async () => {
  const { calls, pool, log } = scriptedPool(sql =>
    sql.includes('COUNT(*)') ? [{ count: '0' }] : sql.includes('SELECT id FROM users WHERE email') ? [{ id: 'someone-else' }] : [])
  strictEqual(await ensureSeedAdminPassword(pool, SEED_ID, INPUT, log), 'rejected')
  strictEqual(calls.some(call => call.sql.includes('UPDATE users')), false)
})

test('skips when the pilot row already carries a scrypt hash, even if env is still set', async () => {
  const { calls, pool, log } = scriptedPool(sql =>
    sql.includes('COUNT(*)') ? [{ count: '0' }] : sql.includes('UPDATE users') ? [] : [])
  strictEqual(await ensureSeedAdminPassword(pool, SEED_ID, INPUT, log), 'skipped')
  // The UPDATE is itself guarded, so a concurrent bootstrap cannot double-apply.
  ok(calls.some(call => call.sql.includes('UPDATE users') && call.sql.includes("NOT LIKE 'scrypt$%'")))
})
