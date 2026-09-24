import { randomBytes } from 'node:crypto'
import type { Pool, QueryResultRow } from 'pg'

export type InviteRole = 'admin' | 'member'

export interface InviteListItem {
  id: string
  label?: string
  role: InviteRole
  state: 'open' | 'used' | 'revoked' | 'expired'
  usedByEmail?: string
  createdAt: string
  expiresAt?: string
}

export interface InviteCode extends InviteListItem {
  code: string
}

export interface ConsumedInvite {
  id: string
  role: InviteRole
}

export interface InviteCodeStore {
  create(input: { label?: string; role: InviteRole; expiresInDays?: number; createdBy: string }): Promise<InviteCode>
  list(): Promise<InviteListItem[]>
  revoke(id: string): Promise<'revoked' | 'unavailable' | 'missing'>
  /** Atomically claims an open code inside the caller's transaction; returns undefined if it is not usable. */
  claim(client: { query: <T extends QueryResultRow = QueryResultRow>(sql: string, values?: readonly unknown[]) => Promise<{ rows: T[] }> }, code: string, userId: string): Promise<ConsumedInvite | undefined>
}

interface InviteBaseRow extends QueryResultRow {
  id: string
  label: string | null
  role: InviteRole
  used_at: string | Date | null
  revoked_at: string | Date | null
  expires_at: string | Date | null
  created_at: string | Date
  used_by_email: string | null
}

interface InviteRow extends InviteBaseRow {
  code: string
}

function toIso(value: string | Date | null | undefined): string | undefined {
  return value === null || value === undefined ? undefined : new Date(String(value)).toISOString()
}

function stateOf(row: InviteBaseRow): InviteListItem['state'] {
  if (row.used_at) return 'used'
  if (row.revoked_at) return 'revoked'
  const expiresAt = toIso(row.expires_at)
  if (expiresAt && Date.parse(expiresAt) <= Date.now()) return 'expired'
  return 'open'
}

function mapInviteListItem(row: InviteBaseRow): InviteListItem {
  return {
    id: String(row.id),
    ...(row.label ? { label: row.label } : {}),
    role: row.role,
    state: stateOf(row),
    ...(row.used_by_email ? { usedByEmail: row.used_by_email } : {}),
    createdAt: String(toIso(row.created_at)),
    ...(toIso(row.expires_at) ? { expiresAt: toIso(row.expires_at) } : {}),
  }
}

function mapInvite(row: InviteRow): InviteCode {
  return { ...mapInviteListItem(row), code: String(row.code) }
}

// Hex avoids the 0/O and 1/l ambiguity people hit when copying a code out of a chat window.
function newCode(): string {
  return randomBytes(8).toString('hex').toUpperCase()
}

export function createPgInviteCodeStore(pool: Pool): InviteCodeStore {
  return {
    async create({ label, role, expiresInDays, createdBy }) {
      const code = newCode()
      const result = await pool.query<InviteRow>(
        `INSERT INTO invite_codes (code, label, role, created_by, expires_at)
         VALUES ($1, NULLIF($2, ''), $3, $4, CASE WHEN $5::int IS NULL THEN NULL ELSE CURRENT_TIMESTAMP + make_interval(days => $5::int) END)
         RETURNING id, code, label, role, used_at, revoked_at, expires_at, created_at, NULL::text AS used_by_email`,
        [code, label ?? '', role, createdBy, expiresInDays ?? null],
      )
      return mapInvite(result.rows[0] as InviteRow)
    },

    async list() {
      const result = await pool.query<InviteBaseRow>(
        `SELECT i.id, i.label, i.role, i.used_at, i.revoked_at, i.expires_at, i.created_at, u.email AS used_by_email
           FROM invite_codes i
           LEFT JOIN users u ON u.id = i.used_by
          ORDER BY i.created_at DESC`,
      )
      return result.rows.map(mapInviteListItem)
    },

    async revoke(id) {
      const used = await pool.query<{ id: string }>(`SELECT id FROM invite_codes WHERE id = $1::uuid AND used_at IS NOT NULL`, [id])
      if (used.rows[0]) return 'unavailable'
      const result = await pool.query<{ id: string }>(
        `UPDATE invite_codes SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1::uuid AND revoked_at IS NULL AND used_at IS NULL
          RETURNING id`,
        [id],
      )
      return result.rows[0] ? 'revoked' : 'missing'
    },

    // A guarded UPDATE...RETURNING is the claim: two concurrent registrations with the same code
    // cannot both win, because only one statement can move used_at from NULL.
    async claim(client, code, userId) {
      const result = await client.query<{ id: string; role: InviteRole }>(
        `UPDATE invite_codes
            SET used_by = $2::uuid, used_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE code = $1
            AND used_at IS NULL
            AND revoked_at IS NULL
            AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
          RETURNING id, role`,
        [code.trim().toUpperCase(), userId],
      )
      const row = result.rows[0]
      return row ? { id: String(row.id), role: row.role } : undefined
    },
  }
}
