import type { Pool, PoolClient, QueryResultRow } from 'pg'

export interface AuditHistoryContext {
  organizationId: string
  userId: string
}

export interface AuditHistoryInput {
  originalFilename: string
  mediaType: string
  fileSize: number
  response: { success: boolean; data?: unknown; error?: string }
}

export interface AuditHistoryItem {
  id: string
  batchId: string
  originalFilename: string
  mediaType: string
  fileSize: number
  status: 'completed' | 'failed'
  result: unknown
  errorMessage?: string
  createdAt: string
}

export interface AuditHistoryList {
  items: AuditHistoryItem[]
  total: number
  page: number
  pageSize: number
}

export type AuditHistoryStatusFilter = 'all' | 'completed' | 'failed'

export interface AuditHistoryListOptions {
  page: number
  pageSize: number
  search?: string
  status?: AuditHistoryStatusFilter
}

export interface AuditHistoryStore {
  record(input: AuditHistoryInput): Promise<{ id: string; batchId: string }>
  list(options: AuditHistoryListOptions): Promise<AuditHistoryList>
  get(id: string): Promise<AuditHistoryItem | null>
}

const INTERNAL_STORAGE_KEY = 'not-stored-internal-pilot'

function mapItem(row: QueryResultRow): AuditHistoryItem {
  return {
    id: String(row.id),
    batchId: String(row.batch_id),
    originalFilename: String(row.original_filename),
    mediaType: String(row.media_type),
    fileSize: Number(row.file_size),
    status: row.status === 'failed' ? 'failed' : 'completed',
    result: row.result ?? {},
    ...(row.error_message ? { errorMessage: String(row.error_message) } : {}),
    createdAt: new Date(String(row.created_at)).toISOString(),
  }
}

async function rollbackQuietly(client: PoolClient): Promise<void> {
  try {
    await client.query('ROLLBACK')
  } catch {
    // Preserve the original database error.
  }
}

export function createPgAuditHistoryStore(
  pool: Pool,
  context: AuditHistoryContext,
): AuditHistoryStore {
  return {
    async record(input) {
      const client = await pool.connect()
      const status = input.response.success ? 'completed' : 'failed'
      try {
        await client.query('BEGIN')
        const batchResult = await client.query<{ id: string }>(
          `INSERT INTO audit_batches
             (organization_id, created_by_user_id, status, file_count, completed_count, failed_count, completed_at)
           VALUES ($1, $2, $3, 1, $4, $5, CURRENT_TIMESTAMP)
           RETURNING id`,
          [context.organizationId, context.userId, status, input.response.success ? 1 : 0, input.response.success ? 0 : 1],
        )
        const batchId = batchResult.rows[0]?.id
        if (!batchId) throw new Error('Audit history batch was not created')

        const itemResult = await client.query<{ id: string }>(
          `INSERT INTO audit_items
             (batch_id, organization_id, created_by_user_id, original_filename, media_type, file_size,
              storage_key, status, error_message, result, created_at, started_at, completed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb,
                   CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
           RETURNING id`,
          [
            batchId,
            context.organizationId,
            context.userId,
            input.originalFilename,
            input.mediaType,
            input.fileSize,
            INTERNAL_STORAGE_KEY,
            status,
            input.response.error ?? null,
            JSON.stringify(input.response.data ?? {}),
          ],
        )
        const id = itemResult.rows[0]?.id
        if (!id) throw new Error('Audit history item was not created')
        await client.query('COMMIT')
        return { id, batchId }
      } catch (error) {
        await rollbackQuietly(client)
        throw error
      } finally {
        client.release()
      }
    },

    async list({ page, pageSize, search, status = 'all' }) {
      const offset = (page - 1) * pageSize
      const where: string[] = ['organization_id = $1']
      const filterValues: unknown[] = [context.organizationId]

      if (search) {
        filterValues.push(search)
        where.push(`strpos(LOWER(original_filename), LOWER($${filterValues.length})) > 0`)
      }
      if (status !== 'all') {
        filterValues.push(status)
        where.push(`status = $${filterValues.length}`)
      }

      const whereClause = where.join(' AND ')
      const [countResult, itemResult] = await Promise.all([
        pool.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM audit_items WHERE ${whereClause}`,
          filterValues,
        ),
        pool.query(
          `SELECT id, batch_id, original_filename, media_type, file_size, status, result, error_message, created_at
           FROM audit_items
           WHERE ${whereClause}
           ORDER BY created_at DESC
           LIMIT $${filterValues.length + 1} OFFSET $${filterValues.length + 2}`,
          [...filterValues, pageSize, offset],
        ),
      ])
      return {
        items: itemResult.rows.map(mapItem),
        total: Number(countResult.rows[0]?.count ?? 0),
        page,
        pageSize,
      }
    },

    async get(id) {
      const result = await pool.query(
        `SELECT id, batch_id, original_filename, media_type, file_size, status, result, error_message, created_at
         FROM audit_items
         WHERE id = $1 AND organization_id = $2`,
        [id, context.organizationId],
      )
      const row = result.rows[0]
      return row ? mapItem(row) : null
    },
  }
}
