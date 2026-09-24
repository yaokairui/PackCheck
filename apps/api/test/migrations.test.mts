import { match, strictEqual } from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { test } from 'node:test'

import { runMigrations } from '../src/migrations.ts'

const migrationPath = new URL('../migrations/001_initial.sql', import.meta.url)

test('defines one initial table for each core domain entity', async () => {
  const sql = await readFile(migrationPath, 'utf8')

  for (const table of ['organizations', 'users', 'memberships', 'sessions', 'audit_batches', 'audit_items']) {
    match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\s*\\(`, 'i'))
  }
})

test('adds organization scope to every tenant-owned table', async () => {
  const sql = await readFile(migrationPath, 'utf8')

  for (const table of ['memberships', 'sessions', 'audit_batches', 'audit_items']) {
    const tableDefinition = sql.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\s*\\(([^;]+?)\\);`, 'is'))?.[1]
    match(tableDefinition ?? '', /organization_id\s+UUID\s+NOT NULL/i)
  }
})

test('enforces one membership per user and organization', async () => {
  const sql = await readFile(migrationPath, 'utf8')

  match(sql, /UNIQUE\s*\(\s*organization_id\s*,\s*user_id\s*\)/i)
})

test('stores audit result and rule snapshot as JSONB', async () => {
  const sql = await readFile(migrationPath, 'utf8')

  const auditItems = sql.match(/CREATE TABLE IF NOT EXISTS audit_items\s*\(([^;]+?)\);/is)?.[1] ?? ''
  match(auditItems, /result\s+JSONB/i)
  match(auditItems, /rule_snapshot\s+JSONB/i)
})

test('stores one constrained feedback record per audit item', async () => {
  const sql = await readFile(new URL('../migrations/004_audit_feedback.sql', import.meta.url), 'utf8')

  match(sql, /CREATE TABLE IF NOT EXISTS audit_feedback/i)
  match(sql, /audit_id UUID NOT NULL UNIQUE/i)
  match(sql, /REFERENCES audit_items \(id\) ON DELETE CASCADE/i)
  match(sql, /error_type IN \('missed_detection', 'false_positive', 'suggestion_quality', 'other'\)/i)
  match(sql, /is_correct AND error_type IS NULL/i)
})

test('uses the design status vocabulary for audit batches and items', async () => {
  const sql = await readFile(migrationPath, 'utf8')
  const expectedStatusCheck = /status\s+TEXT\s+NOT NULL\s+DEFAULT\s+'pending'\s+CHECK\s*\(status\s+IN\s*\('pending',\s*'processing',\s*'completed',\s*'failed'\)\)/i

  const auditBatch = sql.match(/CREATE TABLE IF NOT EXISTS audit_batches\s*\(([^;]+?)\);/is)?.[1] ?? ''
  const auditItem = sql.match(/CREATE TABLE IF NOT EXISTS audit_items\s*\(([^;]+?)\);/is)?.[1] ?? ''

  match(auditBatch, expectedStatusCheck)
  match(auditItem, expectedStatusCheck)
})

test('keeps audit records in one organization through composite foreign keys', async () => {
  const sql = await readFile(migrationPath, 'utf8')
  const auditBatch = sql.match(/CREATE TABLE IF NOT EXISTS audit_batches\s*\(([^;]+?)\);/is)?.[1] ?? ''
  const auditItem = sql.match(/CREATE TABLE IF NOT EXISTS audit_items\s*\(([^;]+?)\);/is)?.[1] ?? ''

  match(auditBatch, /FOREIGN KEY\s*\(\s*organization_id\s*,\s*created_by_user_id\s*\)\s+REFERENCES\s+memberships\s*\(\s*organization_id\s*,\s*user_id\s*\)/i)
  match(auditItem, /FOREIGN KEY\s*\(\s*organization_id\s*,\s*batch_id\s*\)\s+REFERENCES\s+audit_batches\s*\(\s*organization_id\s*,\s*id\s*\)/i)
  match(auditItem, /FOREIGN KEY\s*\(\s*organization_id\s*,\s*created_by_user_id\s*\)\s+REFERENCES\s+memberships\s*\(\s*organization_id\s*,\s*user_id\s*\)/i)
})

test('records each successful migration in a transaction', async () => {
  const calls: string[] = []
  const migrationClient = {
    async query(sql: string) {
      calls.push(sql)
      if (sql.startsWith('SELECT filename')) return { rows: [] }
      return { rows: [] }
    },
    release() {
      calls.push('RELEASE')
    },
  }
  const pool = {
    async connect() {
      return migrationClient
    },
  }

  await runMigrations(pool)

  strictEqual(calls[0], 'BEGIN')
  match(calls[1], /CREATE TABLE IF NOT EXISTS schema_migrations/i)
  strictEqual(calls.at(-1), 'RELEASE')
  // Derived from the directory with the same predicate the runner uses, so adding a migration file
  // does not require editing this assertion.
  const expectedMigrations = (await readdir(new URL('../migrations/', import.meta.url)))
    .filter(filename => /^\d+.*\.sql$/i.test(filename))
    .length
  strictEqual(calls.filter((call) => call.startsWith('INSERT INTO schema_migrations')).length, expectedMigrations)
})

test('rolls back and records no migration when SQL fails', async () => {
  const calls: string[] = []
  const migrationClient = {
    async query(sql: string) {
      calls.push(sql)
      if (sql.includes('CREATE TABLE IF NOT EXISTS organizations')) throw new Error('migration failed')
      if (sql.startsWith('SELECT filename')) return { rows: [] }
      return { rows: [] }
    },
    release() {
      calls.push('RELEASE')
    },
  }
  const pool = {
    async connect() {
      return migrationClient
    },
  }

  strictEqual(await runMigrations(pool).catch((error: Error) => error.message), 'migration failed')
  strictEqual(calls.at(-2), 'ROLLBACK')
  strictEqual(calls.at(-1), 'RELEASE')
  strictEqual(calls.filter((call) => call.startsWith('INSERT INTO schema_migrations')).length, 0)
})

test('handles checked-out client errors and always removes listeners before release', async () => {
  const calls: string[] = []
  let onError: ((error: Error) => void) | undefined
  const clientError = new Error('migration client failed')
  const migrationClient = {
    on(event: 'error', listener: (error: Error) => void) {
      calls.push(`ON:${event}`)
      onError = listener
      return migrationClient
    },
    removeListener(event: 'error', listener: (error: Error) => void) {
      calls.push(`REMOVE:${event}`)
      strictEqual(listener, onError)
      return migrationClient
    },
    async query(sql: string) {
      calls.push(sql)
      if (sql === 'BEGIN') onError?.(clientError)
      return { rows: [] }
    },
    release() {
      calls.push('RELEASE')
    },
  }
  const pool = {
    async connect() {
      return migrationClient
    },
  }

  strictEqual(await runMigrations(pool).catch((error: unknown) => error), clientError)
  strictEqual(calls.at(-2), 'REMOVE:error')
  strictEqual(calls.at(-1), 'RELEASE')
})
