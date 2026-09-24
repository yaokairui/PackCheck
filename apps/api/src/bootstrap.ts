import type { Pool } from 'pg'

import { checkPasswordPolicy, hashPassword } from './passwords.ts'
import { normalizeEmail } from './accounts.ts'

const HASH_EXISTS_SQL = `SELECT COUNT(*)::text AS count FROM users WHERE password_hash LIKE 'scrypt$%'`

export interface BootstrapInput {
  email: string
  password: string
  displayName?: string
}

export type BootstrapOutcome = 'updated' | 'skipped' | 'rejected'

/**
 * Turns the seeded pilot account (whose password_hash is the literal 'internal-pilot-no-login') into
 * a real administrator without a manual psql step. It refuses to run once any scrypt hash exists, so
 * leaving BOOTSTRAP_ADMIN_* in the environment cannot overwrite a password somebody later changed.
 */
export async function ensureSeedAdminPassword(
  pool: Pool,
  seedAdminUserId: string,
  input: BootstrapInput | undefined,
  log: (message: string) => void = message => console.warn(message),
): Promise<BootstrapOutcome> {
  if (!input) return 'skipped'

  const existing = await pool.query<{ count: string }>(HASH_EXISTS_SQL)
  if (Number(existing.rows[0]?.count ?? 0) > 0) return 'skipped'

  const email = normalizeEmail(input.email)
  const policyProblem = checkPasswordPolicy(input.password, email)
  if (policyProblem) {
    log(`管理员引导已跳过：${policyProblem}`)
    return 'rejected'
  }

  const taken = await pool.query<{ id: string }>(`SELECT id FROM users WHERE email = $1 AND id <> $2`, [email, seedAdminUserId])
  if (taken.rows[0]) {
    log('管理员引导已跳过：该邮箱已被其他账号占用')
    return 'rejected'
  }

  const passwordHash = await hashPassword(input.password)
  const updated = await pool.query<{ id: string }>(
    `UPDATE users
        SET email = $2, display_name = $3, password_hash = $4, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND password_hash NOT LIKE 'scrypt$%'
      RETURNING id`,
    [seedAdminUserId, email, input.displayName?.trim() || 'PackCheck 管理员', passwordHash],
  )
  if (!updated.rows[0]) return 'skipped'

  log('已为预置账号设置管理员密码；请登录一次后从 .env 移除 BOOTSTRAP_ADMIN_* 并重启 API。')
  return 'updated'
}
