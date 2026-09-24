import { createHash, randomBytes } from 'node:crypto'
import type { Pool, QueryResultRow } from 'pg'

export type MembershipRole = 'owner' | 'admin' | 'member'
export type UserStatus = 'active' | 'disabled'

export interface AuthSession {
  sessionId: string
  organizationId: string
  userId: string
  role: MembershipRole
  privileged: boolean
  status: UserStatus
  expiresAt: string
}

export interface SessionStore {
  create(input: { organizationId: string; userId: string }): Promise<{ token: string; expiresAt: string }>
  lookup(token: string): Promise<AuthSession | undefined>
  refresh(token: string): Promise<string | undefined>
  revokeByToken(token: string): Promise<void>
  revokeForUser(userId: string, exceptSessionId?: string): Promise<void>
  markLogin(userId: string): Promise<void>
  purgeExpired(): Promise<void>
}

interface SessionRow extends QueryResultRow {
  id: string
  organization_id: string
  user_id: string
  role: MembershipRole
  status: UserStatus
  expires_at: string | Date
}

// The browser gets a 256-bit random token; only its SHA-256 digest is stored, so a database leak
// cannot be replayed. SHA-256 (not scrypt) is correct here: a high-entropy secret needs preimage
// resistance only, unlike passwords.
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function createPgSessionStore(pool: Pool, options: { ttlMs: number }): SessionStore {
  const expiry = () => new Date(Date.now() + options.ttlMs).toISOString()

  return {
    async create({ organizationId, userId }) {
      const token = randomBytes(32).toString('base64url')
      const expiresAt = expiry()
      await pool.query(
        `INSERT INTO sessions (organization_id, user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4::timestamptz)`,
        [organizationId, userId, hashToken(token), expiresAt],
      )
      return { token, expiresAt }
    },

    async lookup(token) {
      if (!token) return undefined
      const result = await pool.query<SessionRow>(
        `SELECT s.id, s.organization_id, s.user_id, m.role, u.status, s.expires_at
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           JOIN memberships m ON m.organization_id = s.organization_id AND m.user_id = s.user_id
          WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP`,
        [hashToken(token)],
      )
      const row = result.rows[0]
      if (!row) return undefined
      return {
        sessionId: String(row.id),
        organizationId: String(row.organization_id),
        userId: String(row.user_id),
        role: row.role,
        privileged: row.role !== 'member',
        status: row.status,
        expiresAt: new Date(String(row.expires_at)).toISOString(),
      }
    },

    // Sliding renewal: only rewrite rows that have used half their lifetime, so a busy browser does
    // not issue one write per request. Returns the new expiry so the caller can re-issue Max-Age.
    async refresh(token) {
      if (!token) return undefined
      const halfLife = new Date(Date.now() + options.ttlMs / 2).toISOString()
      const result = await pool.query<{ expires_at: string | Date }>(
        `UPDATE sessions
            SET expires_at = $2::timestamptz
          WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at < $3::timestamptz
          RETURNING expires_at`,
        [hashToken(token), expiry(), halfLife],
      )
      const row = result.rows[0]
      return row ? new Date(String(row.expires_at)).toISOString() : undefined
    },

    async revokeByToken(token) {
      if (!token) return
      await pool.query(`UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE token_hash = $1 AND revoked_at IS NULL`, [hashToken(token)])
    },

    // Disabling an account or changing its role must invalidate live cookies immediately, otherwise a
    // revoked user keeps working for the remainder of the 14-day TTL.
    async revokeForUser(userId, exceptSessionId) {
      if (exceptSessionId) {
        await pool.query(`UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = $1 AND revoked_at IS NULL AND id <> $2::uuid`, [userId, exceptSessionId])
        return
      }
      await pool.query(`UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = $1 AND revoked_at IS NULL`, [userId])
    },

    async markLogin(userId) {
      await pool.query(`UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = $1`, [userId])
    },

    async purgeExpired() {
      await pool.query(`DELETE FROM sessions WHERE expires_at < CURRENT_TIMESTAMP - INTERVAL '30 days' OR revoked_at < CURRENT_TIMESTAMP - INTERVAL '30 days'`)
    },
  }
}
