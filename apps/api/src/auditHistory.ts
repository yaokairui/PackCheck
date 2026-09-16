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

export interface AuditTaskFileInput {
  originalFilename: string
  mediaType: string
  fileSize: number
  inputRole: 'reference' | 'package'
}
export interface AuditTaskItemIdentity { id: string; inputRole: 'reference' | 'package'; inputIndex: number }
export interface AuditTaskRecordResult { id: string; batchId: string; items: AuditTaskItemIdentity[] }

export interface AuditTaskInput {
  auditMode: 'document' | 'comparison'
  productName?: string
  customerName?: string
  salesChannel: 'online' | 'offline' | 'unspecified'
  files: AuditTaskFileInput[]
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

export interface AuditTaskHistoryItem {
  batchId: string
  auditMode?: 'document' | 'comparison'
  productName?: string
  customerName?: string
  salesChannel: 'online' | 'offline' | 'unspecified'
  reviewStatus?: 'passed' | 'needs_review' | 'blocked'
  status: 'pending' | 'processing' | 'completed' | 'failed'
  fileCount: number
  createdAt: string
  completedAt?: string
}

export interface AuditTaskHistoryDetail extends AuditTaskHistoryItem {
  result: unknown
  errorMessage?: string
  items: AuditTaskHistoryFile[]
}

export interface AuditTaskHistoryFile {
  id: string; batchId: string; originalFilename: string; mediaType: string; fileSize: number
  status: 'pending' | 'processing' | 'completed' | 'failed'; inputRole?: 'reference' | 'package'
  extraction: unknown; errorMessage?: string; createdAt: string; startedAt?: string; completedAt?: string
}

export type AuditHistoryStatusFilter = 'all' | 'completed' | 'failed'
export type AuditTaskHistoryStatusFilter = 'all' | 'pending' | 'processing' | 'completed' | 'failed'

export interface AuditHistoryListOptions {
  page: number
  pageSize: number
  search?: string
  status?: AuditHistoryStatusFilter
}

export interface AuditTaskHistoryListOptions extends Omit<AuditHistoryListOptions, 'status'> {
  status?: AuditTaskHistoryStatusFilter
}

export interface AuditHistoryStore {
  record(input: AuditHistoryInput): Promise<{ id: string; batchId: string }>
  recordTask?: (input: AuditTaskInput) => Promise<AuditTaskRecordResult>
  list(options: AuditHistoryListOptions): Promise<AuditHistoryList>
  get(id: string): Promise<AuditHistoryItem | null>
  listTasks?: (options: AuditTaskHistoryListOptions) => Promise<{ items: AuditTaskHistoryItem[]; total: number; page: number; pageSize: number }>
  getTask?: (batchId: string) => Promise<AuditTaskHistoryDetail | null>
  markTaskProcessing?: (batchId: string) => Promise<void>
  markItemProcessing?: (itemId: string) => Promise<void>
  saveItemExtraction?: (itemId: string, extraction: unknown) => Promise<void>
  markItemFailed?: (itemId: string, error: string) => Promise<void>
  completeTask?: (batchId: string, result: unknown, reviewStatus: 'passed' | 'needs_review' | 'blocked') => Promise<void>
  failTask?: (batchId: string, error: string) => Promise<void>
  failTaskAndRemainingItems?: (batchId: string, itemId: string, error: string) => Promise<void>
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

function mapTaskItem(row: QueryResultRow): AuditTaskHistoryFile {
  const optionalDate = (value: unknown) => value ? new Date(String(value)).toISOString() : undefined
  return { id: String(row.id), batchId: String(row.batch_id), originalFilename: String(row.original_filename), mediaType: String(row.media_type), fileSize: Number(row.file_size), status: ['processing', 'completed', 'failed'].includes(String(row.status)) ? row.status : 'pending', ...(row.input_role ? { inputRole: row.input_role } : {}), extraction: row.extraction ?? null, ...(row.error_message ? { errorMessage: String(row.error_message) } : {}), createdAt: new Date(String(row.created_at)).toISOString(), ...(optionalDate(row.started_at) ? { startedAt: optionalDate(row.started_at) } : {}), ...(optionalDate(row.completed_at) ? { completedAt: optionalDate(row.completed_at) } : {}) }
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

    async recordTask(input) {
      const client = await pool.connect()
      const status = 'pending'
      try {
        await client.query('BEGIN')
        const batch = await client.query<{ id: string }>(
          `INSERT INTO audit_batches (organization_id, created_by_user_id, status, file_count, completed_count, failed_count,
             audit_mode, product_name, customer_name, sales_channel, result, review_status, error_message, completed_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,NULL) RETURNING id`,
          [context.organizationId, context.userId, status, input.files.length, 0, 0, input.auditMode, input.productName ?? null, input.customerName ?? null,
            input.salesChannel, JSON.stringify(input.response.data ?? {}), 'needs_review', input.response.error ?? null],
        )
        const batchId = batch.rows[0]?.id
        if (!batchId) throw new Error('Audit history batch was not created')
        let firstId: string | undefined
        const identities: AuditTaskItemIdentity[] = []
        for (const [inputIndex, file] of input.files.entries()) {
          const item = await client.query<{ id: string }>(
            `INSERT INTO audit_items (batch_id, organization_id, created_by_user_id, original_filename, media_type, file_size,
              storage_key, status, error_message, result, input_role, extraction, created_at, started_at, completed_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL,$9::jsonb,$10,NULL,CURRENT_TIMESTAMP,NULL,NULL) RETURNING id`,
            [batchId, context.organizationId, context.userId, file.originalFilename, file.mediaType, file.fileSize,
              INTERNAL_STORAGE_KEY, 'pending', '{}', file.inputRole],
          )
          if (!firstId) firstId = item.rows[0]?.id
          const itemId = item.rows[0]?.id
          if (!itemId) throw new Error('Audit history item was not created')
          identities.push({ id: itemId, inputRole: file.inputRole, inputIndex })
        }
        if (!firstId) throw new Error('Audit history items were not created')
        await client.query('COMMIT')
        return { id: batchId, batchId, items: identities }
      } catch (error) { await rollbackQuietly(client); throw error } finally { client.release() }
    },

    async listTasks({ page, pageSize, search, status = 'all' }) {
      const offset = (page - 1) * pageSize
      const values: unknown[] = [context.organizationId]
      const where = ['b.organization_id = $1']
      if (search) { values.push(search); where.push(`(strpos(LOWER(COALESCE(b.product_name,'')), LOWER($${values.length})) > 0 OR strpos(LOWER(COALESCE(b.customer_name,'')), LOWER($${values.length})) > 0)`) }
      if (status !== 'all') { values.push(status); where.push(`b.status = $${values.length}`) }
      const clause = where.join(' AND ')
      const [count, rows] = await Promise.all([
        pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM audit_batches b WHERE ${clause}`, values),
        pool.query(`SELECT b.id AS batch_id,b.audit_mode,b.product_name,b.customer_name,b.sales_channel,b.review_status,b.status,b.file_count,b.created_at,b.completed_at FROM audit_batches b WHERE ${clause} ORDER BY b.created_at DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, pageSize, offset]),
      ])
      return { items: rows.rows.map(row => ({ batchId: String(row.batch_id), ...(row.audit_mode ? { auditMode: row.audit_mode } : {}), ...(row.product_name ? { productName: row.product_name } : {}), ...(row.customer_name ? { customerName: row.customer_name } : {}), salesChannel: row.sales_channel ?? 'unspecified', ...(row.review_status ? { reviewStatus: row.review_status } : {}), status: row.status, fileCount: Number(row.file_count), createdAt: new Date(String(row.created_at)).toISOString(), ...(row.completed_at ? { completedAt: new Date(String(row.completed_at)).toISOString() } : {}) })), total: Number(count.rows[0]?.count ?? 0), page, pageSize }
    },

    async getTask(batchId) {
      const batch = await pool.query(`SELECT id,audit_mode,product_name,customer_name,sales_channel,review_status,status,file_count,result,error_message,created_at,completed_at FROM audit_batches WHERE id=$1 AND organization_id=$2`, [batchId, context.organizationId])
      const row = batch.rows[0]
      if (!row) return null
      const items = await pool.query(`SELECT id,batch_id,original_filename,media_type,file_size,status,result,error_message,created_at,started_at,completed_at,input_role,extraction FROM audit_items WHERE batch_id=$1 AND organization_id=$2 ORDER BY created_at ASC`, [batchId, context.organizationId])
      return { batchId: String(row.id), ...(row.audit_mode ? { auditMode: row.audit_mode } : {}), ...(row.product_name ? { productName: row.product_name } : {}), ...(row.customer_name ? { customerName: row.customer_name } : {}), salesChannel: row.sales_channel ?? 'unspecified', ...(row.review_status ? { reviewStatus: row.review_status } : {}), status: row.status, fileCount: Number(row.file_count), result: row.result ?? {}, ...(row.error_message ? { errorMessage: row.error_message } : {}), createdAt: new Date(String(row.created_at)).toISOString(), ...(row.completed_at ? { completedAt: new Date(String(row.completed_at)).toISOString() } : {}), items: items.rows.map(mapTaskItem) }
    },

    async markTaskProcessing(batchId) {
      await pool.query(`UPDATE audit_batches SET status='processing' WHERE id=$1 AND organization_id=$2`, [batchId, context.organizationId])
    },
    async markItemProcessing(itemId) {
      await pool.query(`UPDATE audit_items SET status='processing', started_at=CURRENT_TIMESTAMP WHERE id=$1 AND organization_id=$2`, [itemId, context.organizationId])
    },
    async saveItemExtraction(itemId, extraction) {
      await pool.query(`UPDATE audit_items SET status='completed', extraction=$1::jsonb, completed_at=CURRENT_TIMESTAMP WHERE id=$2 AND organization_id=$3`, [JSON.stringify(extraction), itemId, context.organizationId])
    },
    async markItemFailed(itemId, error) {
      await pool.query(`UPDATE audit_items SET status='failed', error_message=$1, completed_at=CURRENT_TIMESTAMP WHERE id=$2 AND organization_id=$3`, [error, itemId, context.organizationId])
    },
    async completeTask(batchId, result, reviewStatus) {
      await pool.query(`UPDATE audit_batches SET status='completed', result=$1::jsonb, review_status=$2, completed_count=file_count, failed_count=0, completed_at=CURRENT_TIMESTAMP WHERE id=$3 AND organization_id=$4`, [JSON.stringify(result), reviewStatus, batchId, context.organizationId])
    },
    async failTask(batchId, error) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query(`UPDATE audit_items SET status='failed', error_message=$1, completed_at=CURRENT_TIMESTAMP WHERE batch_id=$2 AND organization_id=$3 AND status IN ('pending','processing')`, ['task_aborted', batchId, context.organizationId])
        await client.query(`UPDATE audit_batches SET status='failed', error_message=$1, completed_count=(SELECT COUNT(*) FROM audit_items WHERE batch_id=$2 AND organization_id=$3 AND status='completed'), failed_count=(SELECT COUNT(*) FROM audit_items WHERE batch_id=$2 AND organization_id=$3 AND status='failed'), completed_at=CURRENT_TIMESTAMP WHERE id=$2 AND organization_id=$3`, [error, batchId, context.organizationId])
        await client.query('COMMIT')
      } catch (error) { await rollbackQuietly(client); throw error } finally { client.release() }
    },
    async failTaskAndRemainingItems(batchId, itemId, error) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query(`UPDATE audit_items SET status='failed', error_message=$1, completed_at=CURRENT_TIMESTAMP WHERE id=$2 AND batch_id=$3 AND organization_id=$4`, [error, itemId, batchId, context.organizationId])
        await client.query(`UPDATE audit_items SET status='failed', error_message='task_aborted', completed_at=CURRENT_TIMESTAMP WHERE batch_id=$1 AND organization_id=$2 AND status IN ('pending','processing')`, [batchId, context.organizationId])
        await client.query(`UPDATE audit_batches SET status='failed', error_message=$1, completed_count=(SELECT COUNT(*) FROM audit_items WHERE batch_id=$2 AND organization_id=$3 AND status='completed'), failed_count=(SELECT COUNT(*) FROM audit_items WHERE batch_id=$2 AND organization_id=$3 AND status='failed'), completed_at=CURRENT_TIMESTAMP WHERE id=$2 AND organization_id=$3`, [error, batchId, context.organizationId])
        await client.query('COMMIT')
      } catch (error) { await rollbackQuietly(client); throw error } finally { client.release() }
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
