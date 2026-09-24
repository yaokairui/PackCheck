import type { Pool, QueryResultRow } from 'pg'

import type { MembershipRole, UserStatus } from './sessions.ts'
import { createPgInviteCodeStore } from './inviteCodes.ts'
import type { InviteRole } from './inviteCodes.ts'

export interface AccountUser {
  id: string
  email: string
  displayName: string
  role: MembershipRole
  status: UserStatus
  lastLoginAt?: string
  createdAt: string
}

export interface LoginRecord {
  userId: string
  organizationId: string
  passwordHash: string
  status: UserStatus
  email: string
  displayName: string
  role: MembershipRole
}

export type RegisterResult =
  | { kind: 'ok'; user: AccountUser; organizationId: string }
  | { kind: 'code-unavailable' }
  | { kind: 'email-taken' }

export interface AccountStore {
  register(input: { inviteCode: string; email: string; displayName: string; passwordHash: string }): Promise<RegisterResult>
  findForLogin(email: string): Promise<LoginRecord | undefined>
  findById(id: string): Promise<AccountUser | undefined>
  getCredential(id: string): Promise<{ passwordHash: string } | undefined>
  listUsers(): Promise<AccountUser[]>
  updateUser(id: string, patch: { status?: UserStatus; role?: InviteRole | 'owner' }): Promise<AccountUser | undefined>
  updatePassword(id: string, passwordHash: string): Promise<void>
}

interface UserRow extends QueryResultRow {
  id: string
  email: string
  display_name: string
  role: MembershipRole
  status: UserStatus
  last_login_at: string | Date | null
  created_at: string | Date
  organization_id?: string
  password_hash?: string
}

function toIso(value: string | Date | null | undefined): string | undefined {
  return value === null || value === undefined ? undefined : new Date(String(value)).toISOString()
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function mapUser(row: UserRow): AccountUser {
  return {
    id: String(row.id),
    email: String(row.email),
    displayName: String(row.display_name),
    role: row.role,
    status: row.status,
    ...(toIso(row.last_login_at) ? { lastLoginAt: toIso(row.last_login_at) } : {}),
    createdAt: String(toIso(row.created_at)),
  }
}

async function rollbackQuietly(client: { query: (sql: string) => Promise<unknown> }): Promise<void> {
  try {
    await client.query('ROLLBACK')
  } catch {
    // Preserve the original database error.
  }
}

/**
 * Every account is created inside the single existing organization, because `memberships`,
 * `sessions` and `audit_batches` all carry composite foreign keys that require an
 * (organization_id, user_id) pair to exist together.
 */
export function createPgAccountStore(pool: Pool, options: { organizationId: string }): AccountStore {
  const invites = createPgInviteCodeStore(pool)

  return {
    async register({ inviteCode, email, displayName, passwordHash }) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')

        const taken = await client.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email])
        if (taken.rows[0]) {
          await rollbackQuietly(client)
          return { kind: 'email-taken' }
        }

        const created = await client.query<{ id: string; email: string; display_name: string; status: UserStatus; created_at: string | Date }>(
          `INSERT INTO users (email, display_name, password_hash)
           VALUES ($1, $2, $3)
           RETURNING id, email, display_name, status, created_at`,
          [email, displayName, passwordHash],
        )
        const row = created.rows[0]
        if (!row) throw new Error('User was not created')

        const claimed = await invites.claim(client, inviteCode, String(row.id))
        if (!claimed) {
          await rollbackQuietly(client)
          return { kind: 'code-unavailable' }
        }

        await client.query(
          `INSERT INTO memberships (organization_id, user_id, role) VALUES ($1, $2, $3)`,
          [options.organizationId, String(row.id), claimed.role],
        )
        await client.query('COMMIT')

        return {
          kind: 'ok',
          organizationId: options.organizationId,
          user: mapUser({ ...row, role: claimed.role, last_login_at: null }),
        }
      } catch (error) {
        await rollbackQuietly(client)
        throw error
      } finally {
        client.release()
      }
    },

    async findForLogin(email) {
      const result = await pool.query<UserRow>(
        `SELECT u.id, u.email, u.display_name, u.password_hash, u.status, m.organization_id, m.role
           FROM users u
           JOIN memberships m ON m.user_id = u.id
          WHERE u.email = $1
          ORDER BY m.created_at ASC
          LIMIT 1`,
        [email],
      )
      const row = result.rows[0]
      if (!row) return undefined
      return {
        userId: String(row.id),
        organizationId: String(row.organization_id),
        passwordHash: String(row.password_hash),
        status: row.status,
        email: String(row.email),
        displayName: String(row.display_name),
        role: row.role,
      }
    },

    async findById(id) {
      const result = await pool.query<UserRow>(
        `SELECT u.id, u.email, u.display_name, u.status, u.last_login_at, u.created_at, m.role
           FROM users u JOIN memberships m ON m.user_id = u.id
          WHERE u.id = $1 AND m.organization_id = $2`,
        [id, options.organizationId],
      )
      return result.rows[0] ? mapUser(result.rows[0]) : undefined
    },

    async getCredential(id) {
      const result = await pool.query<{ password_hash: string }>(`SELECT password_hash FROM users WHERE id = $1`, [id])
      return result.rows[0] ? { passwordHash: String(result.rows[0].password_hash) } : undefined
    },

    async listUsers() {
      const result = await pool.query<UserRow>(
        `SELECT u.id, u.email, u.display_name, u.status, u.last_login_at, u.created_at, m.role, m.organization_id
           FROM users u
           JOIN memberships m ON m.user_id = u.id
          WHERE m.organization_id = $1
          ORDER BY u.created_at ASC`,
        [options.organizationId],
      )
      return result.rows.map(mapUser)
    },

    // status lives on users, role lives on memberships, so the two are written separately and then
    // re-read together.
    async updateUser(id, patch) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        if (patch.status) {
          await client.query(`UPDATE users SET status = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [id, patch.status])
        }
        if (patch.role) {
          await client.query(`UPDATE memberships SET role = $2 WHERE user_id = $1 AND organization_id = $3`, [id, patch.role, options.organizationId])
        }
        const result = await client.query<UserRow>(
          `SELECT u.id, u.email, u.display_name, u.status, u.last_login_at, u.created_at, m.role
             FROM users u JOIN memberships m ON m.user_id = u.id
            WHERE u.id = $1 AND m.organization_id = $2`,
          [id, options.organizationId],
        )
        await client.query('COMMIT')
        return result.rows[0] ? mapUser(result.rows[0]) : undefined
      } catch (error) {
        await rollbackQuietly(client)
        throw error
      } finally {
        client.release()
      }
    },

    async updatePassword(id, passwordHash) {
      await pool.query(`UPDATE users SET password_hash = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [id, passwordHash])
    },
  }
}
