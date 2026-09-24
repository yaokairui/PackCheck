import type { Pool, PoolClient, QueryResultRow } from 'pg'

import type { AuditScope } from './auditScope.ts'
import { ownerCondition } from './auditScope.ts'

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
  storageKey?: string
  thumbnailStorageKey?: string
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
  phase?: 'created' | 'recognition' | 'review' | 'completed' | 'failed' | 'interrupted'
  completedCount?: number
  failedCount?: number
  thumbnailUrl?: string
  fileCount: number
  createdAt: string
  completedAt?: string
  /** Only populated for privileged callers browsing the whole organization. */
  owner?: { id: string; displayName: string }
}

export interface AuditTaskHistoryDetail extends AuditTaskHistoryItem {
  result: unknown
  errorMessage?: string
  items: AuditTaskHistoryFile[]
}

export interface AuditTaskHistoryFile {
  id: string; batchId: string; originalFilename: string; mediaType: string; fileSize: number
  status: 'pending' | 'processing' | 'completed' | 'failed'; inputRole?: 'reference' | 'package'
  extraction: unknown; errorMessage?: string; createdAt: string; startedAt?: string; completedAt?: string; imageUrl?: string; thumbnailUrl?: string; imageAvailable?: boolean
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
  record(input: AuditHistoryInput, scope: AuditScope): Promise<{ id: string; batchId: string }>
  recordTask?: (input: AuditTaskInput, scope: AuditScope) => Promise<AuditTaskRecordResult>
  list(options: AuditHistoryListOptions, scope: AuditScope): Promise<AuditHistoryList>
  get(id: string, scope: AuditScope): Promise<AuditHistoryItem | null>
  listTasks?: (options: AuditTaskHistoryListOptions, scope: AuditScope) => Promise<{ items: AuditTaskHistoryItem[]; total: number; page: number; pageSize: number }>
  getTask?: (batchId: string, scope: AuditScope) => Promise<AuditTaskHistoryDetail | null>
  markTaskProcessing?: (batchId: string, scope: AuditScope) => Promise<void>
  markItemProcessing?: (itemId: string, scope: AuditScope) => Promise<void>
  saveItemExtraction?: (itemId: string, extraction: unknown, scope: AuditScope) => Promise<void>
  markItemFailed?: (itemId: string, error: string, scope: AuditScope) => Promise<void>
  completeTask?: (batchId: string, result: unknown, reviewStatus: 'passed' | 'needs_review' | 'blocked', scope: AuditScope) => Promise<void>
  failTask?: (batchId: string, error: string, scope: AuditScope) => Promise<void>
  failTaskAndRemainingItems?: (batchId: string, itemId: string, error: string, scope: AuditScope) => Promise<void>
  patchTaskDisplayName?: (batchId: string, displayName: string | null, scope: AuditScope) => Promise<AuditTaskHistoryDetail | null>
  interruptTasks?: (scope: AuditScope) => Promise<void>
  getImageKey?: (itemId: string, scope: AuditScope) => Promise<string | null>
  getImageKeys?: (itemId: string, scope: AuditScope) => Promise<{ storageKey: string | null; thumbnailStorageKey: string | null } | null>
  setTaskReview?: (batchId: string, scope: AuditScope) => Promise<void>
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
  return { id: String(row.id), batchId: String(row.batch_id), originalFilename: String(row.original_filename), mediaType: String(row.media_type), fileSize: Number(row.file_size), status: ['processing', 'completed', 'failed'].includes(String(row.status)) ? row.status : 'pending', ...(row.input_role ? { inputRole: row.input_role } : {}), extraction: row.extraction ?? null, ...(row.error_message ? { errorMessage: String(row.error_message) } : {}), createdAt: new Date(String(row.created_at)).toISOString(), ...(optionalDate(row.started_at) ? { startedAt: optionalDate(row.started_at) } : {}), ...(optionalDate(row.completed_at) ? { completedAt: optionalDate(row.completed_at) } : {}), ...(row.storage_key && row.storage_key !== INTERNAL_STORAGE_KEY ? { imageAvailable: true, imageUrl: `/api/audit-tasks/${row.batch_id}/items/${row.id}/image`, ...(row.thumbnail_storage_key ? { thumbnailUrl: `/api/audit-tasks/${row.batch_id}/items/${row.id}/thumbnail` } : {}) } : { imageAvailable: false }) }
}

async function rollbackQuietly(client: PoolClient): Promise<void> {
  try {
    await client.query('ROLLBACK')
  } catch {
    // Preserve the original database error.
  }
}

export function createPgAuditHistoryStore(pool: Pool): AuditHistoryStore {
  return {
    async record(input, scope) {
      const client = await pool.connect()
      const status = input.response.success ? 'completed' : 'failed'
      try {
        await client.query('BEGIN')
        const batchResult = await client.query<{ id: string }>(
          `INSERT INTO audit_batches
             (organization_id, created_by_user_id, status, file_count, completed_count, failed_count, completed_at)
           VALUES ($1, $2, $3, 1, $4, $5, CURRENT_TIMESTAMP)
           RETURNING id`,
          [scope.organizationId, scope.userId, status, input.response.success ? 1 : 0, input.response.success ? 0 : 1],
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
            scope.organizationId,
            scope.userId,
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

    async recordTask(input, scope) {
      const client = await pool.connect()
      const status = 'pending'
      try {
        await client.query('BEGIN')
        const batch = await client.query<{ id: string }>(
          `INSERT INTO audit_batches (organization_id, created_by_user_id, status, file_count, completed_count, failed_count,
             audit_mode, product_name, customer_name, sales_channel, result, review_status, error_message, completed_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,NULL) RETURNING id`,
          [scope.organizationId, scope.userId, status, input.files.length, 0, 0, input.auditMode, input.productName ?? null, input.customerName ?? null,
            input.salesChannel, JSON.stringify(input.response.data ?? {}), null, input.response.error ?? null],
        )
        const batchId = batch.rows[0]?.id
        if (!batchId) throw new Error('Audit history batch was not created')
        let firstId: string | undefined
        const identities: AuditTaskItemIdentity[] = []
        for (const [inputIndex, file] of input.files.entries()) {
          const item = await client.query<{ id: string }>(
            `INSERT INTO audit_items (batch_id, organization_id, created_by_user_id, original_filename, media_type, file_size,
              storage_key, thumbnail_storage_key, status, error_message, result, input_role, extraction, created_at, started_at, completed_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NULL,$10::jsonb,$11,NULL,CURRENT_TIMESTAMP,NULL,NULL) RETURNING id`,
            [batchId, scope.organizationId, scope.userId, file.originalFilename, file.mediaType, file.fileSize,
              file.storageKey ?? INTERNAL_STORAGE_KEY, file.thumbnailStorageKey ?? null, 'pending', '{}', file.inputRole],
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

    async listTasks({ page, pageSize, search, status = 'all' }, scope) {
      const offset = (page - 1) * pageSize
      const values: unknown[] = [scope.organizationId]
      const where = ['b.organization_id = $1']
      if (search) { values.push(search); where.push(`(strpos(LOWER(COALESCE(b.display_product_name,b.product_name,'')), LOWER($${values.length})) > 0 OR strpos(LOWER(COALESCE(b.customer_name,'')), LOWER($${values.length})) > 0)`) }
      if (status !== 'all') { values.push(status); where.push(`b.status = $${values.length}`) }
      // The owner predicate is appended after the joined filters because that is also the position its
      // parameter was pushed into `values`.
      const clause = where.join(' AND ') + ownerCondition(scope, values, 'b.')
      const [count, rows] = await Promise.all([
        pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM audit_batches b WHERE ${clause}`, values),
        pool.query(`SELECT b.id AS batch_id,b.audit_mode,COALESCE(b.display_product_name,b.product_name) AS product_name,b.customer_name,b.sales_channel,b.review_status,b.status,b.phase,b.completed_count,b.failed_count,b.file_count,b.created_at,b.completed_at,u.id AS owner_id,u.display_name AS owner_name,(SELECT CONCAT('/api/audit-tasks/', b.id, '/items/', i.id, '/thumbnail') FROM audit_items i WHERE i.batch_id=b.id AND i.organization_id=b.organization_id AND i.thumbnail_storage_key IS NOT NULL ORDER BY i.created_at ASC LIMIT 1) AS thumbnail_url FROM audit_batches b LEFT JOIN users u ON u.id = b.created_by_user_id WHERE ${clause} ORDER BY b.created_at DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, pageSize, offset]),
      ])
      return { items: rows.rows.map(row => ({ batchId: String(row.batch_id), ...(row.audit_mode ? { auditMode: row.audit_mode } : {}), ...(row.product_name ? { productName: row.product_name } : {}), ...(row.customer_name ? { customerName: row.customer_name } : {}), salesChannel: row.sales_channel ?? 'unspecified', ...(row.review_status ? { reviewStatus: row.review_status } : {}), status: row.status, phase: row.phase, completedCount: Number(row.completed_count ?? 0), failedCount: Number(row.failed_count ?? 0), fileCount: Number(row.file_count), ...(row.thumbnail_url ? { thumbnailUrl: String(row.thumbnail_url) } : {}), createdAt: new Date(String(row.created_at)).toISOString(), ...(row.completed_at ? { completedAt: new Date(String(row.completed_at)).toISOString() } : {}), ...(scope.mode === 'org' && row.owner_id ? { owner: { id: String(row.owner_id), displayName: String(row.owner_name) } } : {}) })), total: Number(count.rows[0]?.count ?? 0), page, pageSize }
    },

    async getTask(batchId, scope) {
      const batchValues: unknown[] = [batchId, scope.organizationId]
      const batch = await pool.query(`SELECT id,audit_mode,COALESCE(display_product_name,product_name) AS product_name,customer_name,sales_channel,review_status,status,phase,completed_count,failed_count,file_count,result,error_message,created_at,completed_at FROM audit_batches WHERE id=$1 AND organization_id=$2${ownerCondition(scope, batchValues)}`, batchValues)
      const row = batch.rows[0]
      if (!row) return null
      const itemValues: unknown[] = [batchId, scope.organizationId]
      const items = await pool.query(`SELECT id,batch_id,original_filename,media_type,file_size,status,storage_key,thumbnail_storage_key,result,error_message,created_at,started_at,completed_at,input_role,extraction FROM audit_items WHERE batch_id=$1 AND organization_id=$2${ownerCondition(scope, itemValues)} ORDER BY created_at ASC`, itemValues)
      return { batchId: String(row.id), ...(row.audit_mode ? { auditMode: row.audit_mode } : {}), ...(row.product_name ? { productName: row.product_name } : {}), ...(row.customer_name ? { customerName: row.customer_name } : {}), salesChannel: row.sales_channel ?? 'unspecified', ...(row.review_status ? { reviewStatus: row.review_status } : {}), status: row.status, phase: row.phase, completedCount: Number(row.completed_count ?? 0), failedCount: Number(row.failed_count ?? 0), fileCount: Number(row.file_count), result: row.result ?? {}, ...(row.error_message ? { errorMessage: row.error_message } : {}), createdAt: new Date(String(row.created_at)).toISOString(), ...(row.completed_at ? { completedAt: new Date(String(row.completed_at)).toISOString() } : {}), items: items.rows.map(mapTaskItem) }
    },

    async markTaskProcessing(batchId, scope) {
      await pool.query(`UPDATE audit_batches SET status='processing', phase='recognition' WHERE id=$1 AND organization_id=$2`, [batchId, scope.organizationId])
    },
    async markItemProcessing(itemId, scope) {
      await pool.query(`UPDATE audit_items SET status='processing', started_at=CURRENT_TIMESTAMP WHERE id=$1 AND organization_id=$2`, [itemId, scope.organizationId])
    },
    async saveItemExtraction(itemId, extraction, scope) {
      await pool.query(`UPDATE audit_items SET status='completed', extraction=$1::jsonb, completed_at=CURRENT_TIMESTAMP WHERE id=$2 AND organization_id=$3`, [JSON.stringify(extraction), itemId, scope.organizationId])
      await pool.query(`UPDATE audit_batches SET completed_count=(SELECT COUNT(*) FROM audit_items WHERE batch_id=(SELECT batch_id FROM audit_items WHERE id=$1) AND organization_id=$2 AND status='completed') WHERE id=(SELECT batch_id FROM audit_items WHERE id=$1) AND organization_id=$2`, [itemId, scope.organizationId])
    },
    async markItemFailed(itemId, error, scope) {
      await pool.query(`UPDATE audit_items SET status='failed', error_message=$1, completed_at=CURRENT_TIMESTAMP WHERE id=$2 AND organization_id=$3`, [error, itemId, scope.organizationId])
    },
    async completeTask(batchId, result, reviewStatus, scope) {
      await pool.query(`UPDATE audit_batches SET status='completed', phase='completed', result=$1::jsonb, review_status=$2, completed_count=file_count, failed_count=0, completed_at=CURRENT_TIMESTAMP WHERE id=$3 AND organization_id=$4`, [JSON.stringify(result), reviewStatus, batchId, scope.organizationId])
    },
    async setTaskReview(batchId, scope) {
      await pool.query(`UPDATE audit_batches SET phase='review' WHERE id=$1 AND organization_id=$2`, [batchId, scope.organizationId])
    },
    async failTask(batchId, error, scope) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query(`UPDATE audit_items SET status='failed', error_message=$1, completed_at=CURRENT_TIMESTAMP WHERE batch_id=$2 AND organization_id=$3 AND status IN ('pending','processing')`, ['task_aborted', batchId, scope.organizationId])
        await client.query(`UPDATE audit_batches SET status='failed', phase='failed', error_message=$1, completed_count=(SELECT COUNT(*) FROM audit_items WHERE batch_id=$2 AND organization_id=$3 AND status='completed'), failed_count=(SELECT COUNT(*) FROM audit_items WHERE batch_id=$2 AND organization_id=$3 AND status='failed'), completed_at=CURRENT_TIMESTAMP WHERE id=$2 AND organization_id=$3`, [error, batchId, scope.organizationId])
        await client.query('COMMIT')
      } catch (error) { await rollbackQuietly(client); throw error } finally { client.release() }
    },
    async patchTaskDisplayName(batchId, displayName, scope) {
      const values: unknown[] = [displayName, batchId, scope.organizationId]
      await pool.query(`UPDATE audit_batches SET display_product_name=$1 WHERE id=$2 AND organization_id=$3${ownerCondition(scope, values)}`, values)
      const batch = await this.getTask?.(batchId, scope)
      return batch ?? null
    },
    async interruptTasks(scope) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query(`UPDATE audit_items SET status='failed', error_message='interrupted_by_restart', completed_at=CURRENT_TIMESTAMP WHERE organization_id=$1 AND status IN ('pending','processing')`, [scope.organizationId])
        await client.query(`UPDATE audit_batches SET status='failed', phase='interrupted', error_message='interrupted_by_restart', completed_count=(SELECT COUNT(*) FROM audit_items i WHERE i.batch_id=audit_batches.id AND i.organization_id=$1 AND i.status='completed'), failed_count=(SELECT COUNT(*) FROM audit_items i WHERE i.batch_id=audit_batches.id AND i.organization_id=$1 AND i.status='failed'), completed_at=CURRENT_TIMESTAMP WHERE organization_id=$1 AND status IN ('pending','processing')`, [scope.organizationId])
        await client.query('COMMIT')
      } catch (error) {
        await rollbackQuietly(client)
        throw error
      } finally {
        client.release()
      }
    },
    async getImageKey(itemId, scope) {
      const values: unknown[] = [itemId, scope.organizationId]
      const result = await pool.query<{ storage_key: string }>(`SELECT storage_key FROM audit_items WHERE id=$1 AND organization_id=$2${ownerCondition(scope, values)}`, values)
      return result.rows[0]?.storage_key ?? null
    },
    async getImageKeys(itemId, scope) {
      const values: unknown[] = [itemId, scope.organizationId]
      const result = await pool.query<{ storage_key: string; thumbnail_storage_key: string | null }>(`SELECT storage_key, thumbnail_storage_key FROM audit_items WHERE id=$1 AND organization_id=$2${ownerCondition(scope, values)}`, values)
      const row = result.rows[0]; return row ? { storageKey: row.storage_key, thumbnailStorageKey: row.thumbnail_storage_key } : null
    },
    async failTaskAndRemainingItems(batchId, itemId, error, scope) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query(`UPDATE audit_items SET status='failed', error_message=$1, completed_at=CURRENT_TIMESTAMP WHERE id=$2 AND batch_id=$3 AND organization_id=$4`, [error, itemId, batchId, scope.organizationId])
        await client.query(`UPDATE audit_items SET status='failed', error_message='task_aborted', completed_at=CURRENT_TIMESTAMP WHERE batch_id=$1 AND organization_id=$2 AND status IN ('pending','processing')`, [batchId, scope.organizationId])
        await client.query(`UPDATE audit_batches SET status='failed', phase='failed', error_message=$1, completed_count=(SELECT COUNT(*) FROM audit_items WHERE batch_id=$2 AND organization_id=$3 AND status='completed'), failed_count=(SELECT COUNT(*) FROM audit_items WHERE batch_id=$2 AND organization_id=$3 AND status='failed'), completed_at=CURRENT_TIMESTAMP WHERE id=$2 AND organization_id=$3`, [error, batchId, scope.organizationId])
        await client.query('COMMIT')
      } catch (error) { await rollbackQuietly(client); throw error } finally { client.release() }
    },

    async list({ page, pageSize, search, status = 'all' }, scope) {
      const offset = (page - 1) * pageSize
      const where: string[] = ['organization_id = $1']
      const filterValues: unknown[] = [scope.organizationId]

      if (search) {
        filterValues.push(search)
        where.push(`strpos(LOWER(original_filename), LOWER($${filterValues.length})) > 0`)
      }
      if (status !== 'all') {
        filterValues.push(status)
        where.push(`status = $${filterValues.length}`)
      }

      const whereClause = where.join(' AND ') + ownerCondition(scope, filterValues)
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

    async get(id, scope) {
      const values: unknown[] = [id, scope.organizationId]
      const result = await pool.query(
        `SELECT id, batch_id, original_filename, media_type, file_size, status, result, error_message, created_at
         FROM audit_items
         WHERE id = $1 AND organization_id = $2${ownerCondition(scope, values)}`,
        values,
      )
      const row = result.rows[0]
      return row ? mapItem(row) : null
    },
  }
}
