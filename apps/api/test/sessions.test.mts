import { createHash } from 'node:crypto'
import { match, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createPgSessionStore } from '../src/sessions.ts'

interface Captured { sql: string; values?: readonly unknown[] }

function recordingPool(rows: unknown[] = []) {
  const calls: Captured[] = []
  const pool = { query: async (sql: string, values?: readonly unknown[]) => { calls.push({ sql, values }); return { rows: rows as never } } } as never
  return { calls, pool }
}

const TTL_MS = 14 * 24 * 60 * 60 * 1000

test('stores only the SHA-256 digest of the issued token', async () => {
  const { calls, pool } = recordingPool()
  const { token } = await createPgSessionStore(pool, { ttlMs: TTL_MS }).create({ organizationId: 'org-1', userId: 'user-1' })

  match(token, /^[A-Za-z0-9_-]{40,}$/)
  const insert = calls.find(call => call.sql.includes('INSERT INTO sessions'))
  strictEqual(insert?.values?.[0], 'org-1')
  strictEqual(insert?.values?.[1], 'user-1')
  strictEqual(insert?.values?.[2], createHash('sha256').update(token).digest('hex'))

  // The raw credential must never reach the database, in any statement, in any position.
  for (const call of calls) strictEqual(call.values?.some(value => value === token), false)
})

test('lookup hashes the presented token and rejects revoked or expired rows', async () => {
  const { calls, pool } = recordingPool()
  const session = await createPgSessionStore(pool, { ttlMs: TTL_MS }).lookup('presented-token')
  strictEqual(session, undefined)

  const select = calls.find(call => call.sql.includes('FROM sessions'))
  strictEqual(select?.values?.[0], createHash('sha256').update('presented-token').digest('hex'))
  match(select?.sql ?? '', /revoked_at IS NULL/)
  match(select?.sql ?? '', /expires_at > CURRENT_TIMESTAMP/)
  match(select?.sql ?? '', /JOIN users u/)
  match(select?.sql ?? '', /JOIN memberships m/)
})

test('lookup without a token does not touch the database', async () => {
  const { calls, pool } = recordingPool()
  strictEqual(await createPgSessionStore(pool, { ttlMs: TTL_MS }).lookup(''), undefined)
  strictEqual(calls.length, 0)
})

test('a row carrying a non-member role is privileged', async () => {
  const { pool } = recordingPool([{
    id: 'session-1', organization_id: 'org-1', user_id: 'user-1', role: 'admin', status: 'active',
    expires_at: '2026-12-01T00:00:00.000Z',
  }])
  const session = await createPgSessionStore(pool, { ttlMs: TTL_MS }).lookup('token')
  strictEqual(session?.privileged, true)
  strictEqual(session?.role, 'admin')
  strictEqual(session?.userId, 'user-1')
})

test('a member row is not privileged', async () => {
  const { pool } = recordingPool([{
    id: 'session-1', organization_id: 'org-1', user_id: 'user-1', role: 'member', status: 'active',
    expires_at: '2026-12-01T00:00:00.000Z',
  }])
  strictEqual((await createPgSessionStore(pool, { ttlMs: TTL_MS }).lookup('token'))?.privileged, false)
})

test('refresh only rewrites sessions that are close to expiry', async () => {
  const { calls, pool } = recordingPool()
  strictEqual(await createPgSessionStore(pool, { ttlMs: TTL_MS }).refresh('token'), undefined)

  const update = calls.find(call => call.sql.includes('UPDATE sessions'))
  match(update?.sql ?? '', /expires_at < \$3/)
  match(update?.sql ?? '', /revoked_at IS NULL/)
  strictEqual(update?.values?.[0], createHash('sha256').update('token').digest('hex'))
  // Half of the configured lifetime is the renewal threshold, so a busy browser writes at most once a day.
  const threshold = Date.parse(String(update?.values?.[2]))
  strictEqual(Math.abs((threshold - Date.now()) - TTL_MS / 2) < 5_000, true)
})

test('disabling an account revokes every live session for that user', async () => {
  const { calls, pool } = recordingPool()
  await createPgSessionStore(pool, { ttlMs: TTL_MS }).revokeForUser('user-9')
  const update = calls.find(call => call.sql.includes('UPDATE sessions'))
  strictEqual(update?.values?.[0], 'user-9')
  match(update?.sql ?? '', /revoked_at IS NULL/)
})

test('revoking for one user can keep the caller current session alive', async () => {
  const { calls, pool } = recordingPool()
  await createPgSessionStore(pool, { ttlMs: TTL_MS }).revokeForUser('user-9', 'session-keep')
  const update = calls.find(call => call.sql.includes('UPDATE sessions'))
  strictEqual(update?.values?.[1], 'session-keep')
  match(update?.sql ?? '', /id <> \$2/)
})

test('expired and revoked rows are swept at boot without a cron job', async () => {
  const { calls, pool } = recordingPool()
  await createPgSessionStore(pool, { ttlMs: TTL_MS }).purgeExpired()
  match(calls[0]?.sql ?? '', /DELETE FROM sessions/)
  match(calls[0]?.sql ?? '', /INTERVAL '30 days'/)
})
