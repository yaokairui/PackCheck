import { match, doesNotMatch } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

test('creates a single-instance shared rules table and idempotently seeds stable defaults', async () => {
  const sql = await readFile(new URL('../migrations/003_shared_rules.sql', import.meta.url), 'utf8')
  match(sql, /CREATE TABLE IF NOT EXISTS rules/i)
  doesNotMatch(sql, /organization_id/i)
  for (const column of ['id', 'name', 'severity', 'instruction', 'enabled', 'builtin', 'version']) {
    match(sql, new RegExp(`\\b${column}\\b`, 'i'))
  }
  match(sql, /ON CONFLICT \(id\) DO NOTHING/i)
})
