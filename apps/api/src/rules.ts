import { randomUUID } from 'node:crypto'
import type { Pool, QueryResultRow } from 'pg'

export type RuleSeverity = 'required' | 'suggestion'

export interface RuleRecord {
  id: string
  name: string
  severity: RuleSeverity
  instruction: string
  enabled: boolean
  builtin: boolean
  version: number
  createdAt: string
  updatedAt: string
}

export interface RuleInput {
  name: string
  severity: RuleSeverity
  instruction: string
  enabled?: boolean
  builtin?: boolean
}

export interface RulePatch {
  name?: string
  severity?: RuleSeverity
  instruction?: string
  enabled?: boolean
  version?: number
}

export interface RuleConflict { conflict: true }

export interface RuleStore {
  list(): Promise<RuleRecord[]>
  create(input: RuleInput): Promise<RuleRecord>
  update(id: string, input: RulePatch): Promise<RuleRecord | null | RuleConflict>
}

function mapRule(row: QueryResultRow): RuleRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    severity: row.severity === 'suggestion' ? 'suggestion' : 'required',
    instruction: String(row.instruction),
    enabled: Boolean(row.enabled),
    builtin: Boolean(row.builtin),
    version: Number(row.version ?? 1),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  }
}

export function createPgRuleStore(pool: Pool): RuleStore {
  const select = 'id, name, severity, instruction, enabled, builtin, version, created_at, updated_at'
  return {
    async list() {
      const result = await pool.query(`SELECT ${select} FROM rules ORDER BY enabled DESC, created_at ASC, id ASC`)
      return result.rows.map(mapRule)
    },

    async create(input) {
      const result = await pool.query(
        `INSERT INTO rules (id, name, severity, instruction, enabled, builtin)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${select}`,
        [randomUUID(), input.name, input.severity, input.instruction, input.enabled ?? true, input.builtin ?? false],
      )
      const row = result.rows[0]
      if (!row) throw new Error('Rule was not created')
      return mapRule(row)
    },

    async update(id, input) {
      const expectedVersion = input.version
      if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 1) return null
      const result = await pool.query(
        `UPDATE rules
         SET name = COALESCE($2, name), severity = COALESCE($3, severity),
             instruction = COALESCE($4, instruction), enabled = COALESCE($5, enabled),
             version = version + 1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND version = $6
         RETURNING ${select}`,
        [id, input.name ?? null, input.severity ?? null, input.instruction ?? null, input.enabled ?? null, expectedVersion],
      )
      const row = result.rows[0]
      if (row) return mapRule(row)
      const exists = await pool.query('SELECT 1 FROM rules WHERE id = $1', [id])
      return exists.rowCount ? { conflict: true } : null
    },
  }
}
