import { doesNotMatch, match } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const authSql = await readFile(new URL('../migrations/007_auth_accounts.sql', import.meta.url), 'utf8')
const rulesSql = await readFile(new URL('../migrations/003_shared_rules.sql', import.meta.url), 'utf8')

test('invite codes are single-use, role-bearing and revocable', () => {
  match(authSql, /CREATE TABLE IF NOT EXISTS invite_codes/)
  match(authSql, /code TEXT NOT NULL UNIQUE/)
  match(authSql, /role TEXT NOT NULL DEFAULT 'member' CHECK \(role IN \('admin', 'member'\)\)/)
  match(authSql, /used_by UUID REFERENCES users \(id\) ON DELETE SET NULL/)
  match(authSql, /used_at TIMESTAMPTZ/)
  match(authSql, /revoked_at TIMESTAMPTZ/)
  match(authSql, /expires_at TIMESTAMPTZ/)
  // The partial index exists to make "which codes are still open" cheap on the admin page.
  match(authSql, /CREATE INDEX IF NOT EXISTS invite_codes_open_idx[\s\S]*?WHERE used_at IS NULL AND revoked_at IS NULL/)
})

test('the seeded pilot account is promoted to administrator', () => {
  match(authSql, /UPDATE memberships SET role = 'admin'/)
  match(authSql, /'00000000-0000-0000-0000-000000000001'/)
  match(authSql, /'00000000-0000-0000-0000-000000000002'/)
  // Re-running migrations must not demote a role an admin has since changed by hand.
  match(authSql, /AND role = 'owner'/)
})

test('session lookups and login telemetry are indexed for the guard path', () => {
  match(authSql, /ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at/)
  match(authSql, /CREATE INDEX IF NOT EXISTS sessions_user_active_idx[\s\S]*?WHERE revoked_at IS NULL/)
  match(authSql, /CREATE INDEX IF NOT EXISTS sessions_expires_at_idx/)
})

// runMigrations retries the whole set in one transaction, so a half-applied file must be safe to replay.
test('every schema statement is replay-safe', () => {
  doesNotMatch(authSql, /^CREATE TABLE (?!IF NOT EXISTS)/im)
  doesNotMatch(authSql, /^CREATE INDEX (?!IF NOT EXISTS)/im)
  doesNotMatch(authSql, /^ALTER TABLE .* ADD COLUMN (?!IF NOT EXISTS)/im)
})

// The company keeps one shared compliance library on purpose; per-customer rule sets were explicitly
// rejected, so this pins that decision next to the change that could otherwise erode it.
test('the shared rule library stays organization-free', () => {
  doesNotMatch(rulesSql, /organization_id/i)
})
