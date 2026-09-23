import Fastify, { type FastifyInstance } from 'fastify'

import type { AiConnectionTestResponse, ServerAuditInput, ServerAuditResponse, AuditExtractionInput, AuditReviewInput } from './auditService.ts'
import type { AuditExtraction } from './auditExtraction.ts'
import type { AuditResult } from '../../../src/auditResult.ts'
import type { AuditTaskInput as StoredAuditTaskInput } from './auditHistory.ts'
import { AUDIT_FEEDBACK_ERROR_TYPES, type AuditFeedbackStore } from './auditFeedback.ts'
import type { AuditHistoryListOptions, AuditHistoryStatusFilter, AuditTaskHistoryListOptions, AuditTaskHistoryStatusFilter, AuditHistoryStore } from './auditHistory.ts'
import type { RuleInput, RulePatch, RuleStore } from './rules.ts'
import { readAuditImage, storeAuditImage } from './auditImageStorage.ts'

export const MAX_AUDIT_IMAGE_BYTES = 30 * 1024 * 1024
export const MAX_IMAGE_BASE64_LENGTH = Math.ceil(MAX_AUDIT_IMAGE_BYTES / 3) * 4
export const MAX_BODY_LENGTH = 48 * 1024 * 1024
export const MAX_AUDIT_TASK_FILES = 12
const DEFAULT_CORS_ORIGIN = 'http://localhost:5173'
const PACKAGED_ELECTRON_ORIGIN = 'null'

function detectedImageMimeType(imageBase64: string): string | undefined {
  const header = Buffer.from(imageBase64.slice(0, 24), 'base64')
  if (header.length >= 8 &&
    header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47 &&
    header[4] === 0x0d && header[5] === 0x0a && header[6] === 0x1a && header[7] === 0x0a) return 'image/png'
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return 'image/jpeg'
  if (header.length >= 6 &&
    header[0] === 0x47 && header[1] === 0x49 && header[2] === 0x46 &&
    ((header[3] === 0x38 && header[4] === 0x37 && header[5] === 0x61) ||
      (header[3] === 0x38 && header[4] === 0x39 && header[5] === 0x61))) return 'image/gif'
  if (header.length >= 12 &&
    header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46 &&
    header[8] === 0x57 && header[9] === 0x45 && header[10] === 0x42 && header[11] === 0x50) return 'image/webp'
  return undefined
}

function validateTaskFile(value: unknown): { imageBase64: string; mimeType: string; originalFilename: string; detectedMimeType: string; fileSize: number } | undefined {
  if (!value || typeof value !== 'object') return undefined
  const file = value as Record<string, unknown>
  const imageBase64 = typeof file.imageBase64 === 'string' ? file.imageBase64.trim() : ''
  const mimeType = typeof file.mimeType === 'string' ? file.mimeType.trim().toLowerCase() : ''
  if (!imageBase64 || imageBase64.length > MAX_IMAGE_BASE64_LENGTH || imageBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) return undefined
  if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(mimeType)) return undefined
  const detected = detectedImageMimeType(imageBase64)
  if (!detected) return undefined
  return { imageBase64, mimeType, detectedMimeType: detected, originalFilename: typeof file.originalFilename === 'string' && file.originalFilename.trim() ? file.originalFilename.trim().slice(0, 255) : '未命名文件', fileSize: Math.floor((imageBase64.length * 3) / 4) - (imageBase64.endsWith('==') ? 2 : imageBase64.endsWith('=') ? 1 : 0) }
}

export interface AuditService {
  audit(input: ServerAuditInput): Promise<ServerAuditResponse>
  extractAuditImage?: (input: AuditExtractionInput) => Promise<AuditExtraction>
  reviewAuditExtractions?: (input: AuditReviewInput) => Promise<AuditResult>
  testConnection?: () => Promise<AiConnectionTestResponse>
}

export interface AppDependencies {
  checkDatabase: () => Promise<boolean>
  closeDatabase?: () => Promise<void>
  audit?: AuditService
  history?: AuditHistoryStore
  feedback?: AuditFeedbackStore
  rules?: RuleStore
  corsOrigin?: string
  auditStorageDir?: string
}

export async function createApp(deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: MAX_BODY_LENGTH })
  const configuredOrigins = (deps.corsOrigin?.split(',') ?? [DEFAULT_CORS_ORIGIN])
    .map(origin => origin.trim())
    .filter(Boolean)
  const corsOrigins = new Set([...configuredOrigins, PACKAGED_ELECTRON_ORIGIN])

  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin
    if (origin && !corsOrigins.has(origin)) {
      return reply.code(403).send({ success: false, error: 'CORS origin denied' })
    }

    if (origin) {
      reply.header('Access-Control-Allow-Origin', origin)
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, OPTIONS')
      reply.header('Access-Control-Allow-Headers', 'Content-Type')
      reply.header('Vary', 'Origin')
    }

    if (request.method === 'OPTIONS' && request.url.startsWith('/api/')) {
      if (!origin) {
        return reply.code(403).send({ success: false, error: 'CORS origin denied' })
      }
      return reply.code(204).send()
    }
  })

  app.get('/api/health', async (_request, reply) => {
    try {
      const healthy = await deps.checkDatabase()
      if (healthy) {
        return reply.code(200).send({ status: 'ok', database: 'ok' })
      }
    } catch {
      // A failed database check is represented by the degraded response below.
    }

    return reply.code(503).send({ status: 'degraded', database: 'error' })
  })

  app.post('/api/ai/test', async (_request, reply) => {
    if (!deps.audit?.testConnection) return reply.code(503).send({ success: false, error: 'request_error' })
    const result = await deps.audit.testConnection()
    return reply.code(result.success ? 200 : 502).send(result)
  })

  app.get('/api/rules', async (_request, reply) => {
    if (!deps.rules) return reply.code(503).send({ success: false, error: 'Rule store unavailable' })
    return reply.code(200).send({ success: true, data: { items: await deps.rules.list() } })
  })

  app.post('/api/rules', async (request, reply) => {
    if (!deps.rules) return reply.code(503).send({ success: false, error: 'Rule store unavailable' })
    const body = request.body
    if (!body || typeof body !== 'object') return reply.code(400).send({ success: false, error: 'Invalid rule input' })
    const input = body as Partial<RuleInput>
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    const instruction = typeof input.instruction === 'string' ? input.instruction.trim() : ''
    if (!name || !instruction || (input.severity !== 'required' && input.severity !== 'suggestion')) {
      return reply.code(400).send({ success: false, error: 'Rule name, instruction and severity are required' })
    }
    const rule = await deps.rules.create({ name, instruction, severity: input.severity, enabled: input.enabled !== false, builtin: false })
    return reply.code(201).send({ success: true, data: rule })
  })

  app.patch('/api/rules/:id', async (request, reply) => {
    if (!deps.rules) return reply.code(503).send({ success: false, error: 'Rule store unavailable' })
    const { id } = request.params as { id?: string }
    if (!id || id.length > 200) return reply.code(400).send({ success: false, error: 'Invalid rule id' })
    const body = request.body
    if (!body || typeof body !== 'object') return reply.code(400).send({ success: false, error: 'Invalid rule input' })
    const input = body as Partial<RulePatch>
    if (!Number.isInteger(input.version) || Number(input.version) < 1) {
      return reply.code(400).send({ success: false, error: 'Rule version is required' })
    }
    const patch: RulePatch = { version: Number(input.version) }
    if (input.name !== undefined) {
      if (typeof input.name !== 'string' || !input.name.trim()) return reply.code(400).send({ success: false, error: 'Rule name cannot be empty' })
      patch.name = input.name.trim()
    }
    if (input.instruction !== undefined) {
      if (typeof input.instruction !== 'string' || !input.instruction.trim()) return reply.code(400).send({ success: false, error: 'Rule instruction cannot be empty' })
      patch.instruction = input.instruction.trim()
    }
    if (input.severity !== undefined) {
      if (input.severity !== 'required' && input.severity !== 'suggestion') return reply.code(400).send({ success: false, error: 'Invalid rule severity' })
      patch.severity = input.severity
    }
    if (input.enabled !== undefined) {
      if (typeof input.enabled !== 'boolean') return reply.code(400).send({ success: false, error: 'Rule enabled must be boolean' })
      patch.enabled = input.enabled
    }
    const updated = await deps.rules.update(id, patch)
    if (updated && 'conflict' in updated) return reply.code(409).send({ success: false, error: 'Rule was changed by another user' })
    if (!updated) return reply.code(404).send({ success: false, error: 'Rule not found' })
    return reply.code(200).send({ success: true, data: updated })
  })

  app.post('/api/audits', async (request, reply) => {
    const body = request.body
    if (!body || typeof body !== 'object') {
      return reply.code(400).send({ success: false, error: 'Invalid audit input' })
    }

    const input = body as Partial<ServerAuditInput>
    if ('auditMode' in body || 'referenceFiles' in body || 'packageFiles' in body) {
      const task = body as Partial<StoredAuditTaskInput> & { referenceFiles?: unknown; packageFiles?: unknown }
      const auditMode = task.auditMode
      const salesChannel = task.salesChannel ?? 'unspecified'
      if (auditMode !== 'document' && auditMode !== 'comparison') return reply.code(400).send({ success: false, error: 'Invalid audit mode' })
      if (salesChannel !== 'online' && salesChannel !== 'offline' && salesChannel !== 'unspecified') return reply.code(400).send({ success: false, error: 'Invalid sales channel' })
      const references = Array.isArray(task.referenceFiles) ? task.referenceFiles : []
      const packages = Array.isArray(task.packageFiles) ? task.packageFiles : []
      if (references.length < 1 || (auditMode === 'comparison' && packages.length < 1)) return reply.code(400).send({ success: false, error: auditMode === 'comparison' ? 'Comparison audits require reference and package files' : 'Document audits require a reference file' })
      if (references.length + packages.length > MAX_AUDIT_TASK_FILES) return reply.code(413).send({ success: false, error: 'Too many audit files' })
      if (typeof task.productName === 'string' && task.productName.trim().length > 200) return reply.code(400).send({ success: false, error: 'Product name is too long' })
      if (typeof task.customerName === 'string' && task.customerName.trim().length > 200) return reply.code(400).send({ success: false, error: 'Customer name is too long' })
      const validated = [...references.map(file => ({ file, inputRole: 'reference' as const })), ...packages.map(file => ({ file, inputRole: 'package' as const }))].map(item => ({ ...item, validated: validateTaskFile(item.file) }))
      if (validated.some(item => !item.validated)) return reply.code(400).send({ success: false, error: 'Invalid audit file' })
      const files = validated.map(item => ({ originalFilename: item.validated!.originalFilename, mediaType: item.validated!.detectedMimeType, fileSize: item.validated!.fileSize, inputRole: item.inputRole }))
      const productName = typeof task.productName === 'string' ? task.productName.trim() || undefined : undefined
      const customerName = typeof task.customerName === 'string' ? task.customerName.trim() || undefined : undefined
      if (!deps.audit?.extractAuditImage || !deps.audit.reviewAuditExtractions || !deps.history?.recordTask || !deps.history.markTaskProcessing || !deps.history.markItemProcessing || !deps.history.saveItemExtraction || !deps.history.completeTask || !deps.history.failTask || !deps.history.failTaskAndRemainingItems) return reply.code(503).send({ success: false, error: 'Audit task processing unavailable' })
      const auditService = deps.audit!
      const historyStore = deps.history!
      const extractAuditImage = auditService.extractAuditImage!
      const reviewAuditExtractions = auditService.reviewAuditExtractions!
      const recordTask = historyStore.recordTask!
      const markTaskProcessing = historyStore.markTaskProcessing!
      const markItemProcessing = historyStore.markItemProcessing!
      const saveItemExtraction = historyStore.saveItemExtraction!
      const completeTask = historyStore.completeTask!
      const failTask = historyStore.failTask!
      const failTaskAndRemainingItems = historyStore.failTaskAndRemainingItems!
      let history: Awaited<ReturnType<NonNullable<typeof deps.history.recordTask>>>
      try {
        const storedFiles = deps.auditStorageDir ? await Promise.all(validated.map(async (item, index) => ({ ...files[index], ...(await storeAuditImage(deps.auditStorageDir!, Buffer.from(item.validated!.imageBase64, 'base64'))) }))) : files
        history = await recordTask({ auditMode, productName, customerName, salesChannel, files: storedFiles, response: { success: true, data: {} } })
      } catch { return reply.code(500).send({ success: false, error: 'Audit task persistence failed' }) }
      void (async () => {
        try {
        await markTaskProcessing(history.batchId)
        const extractions: AuditExtraction[] = []
        for (const identity of history.items) {
          const item = validated[identity.inputIndex]
          if (!item || item.inputRole !== identity.inputRole) throw new Error('task_input_mapping_error')
          await markItemProcessing(identity.id)
          try {
            const extraction = await extractAuditImage({ imageBase64: item.validated!.imageBase64, mimeType: item.validated!.detectedMimeType, originalFilename: item.validated!.originalFilename, role: identity.inputRole })
            await saveItemExtraction(identity.id, extraction)
            extractions.push(extraction)
          } catch (error) {
            const safeError = error instanceof Error ? error.message : 'request_error'
            await failTaskAndRemainingItems(history.batchId, identity.id, safeError)
            return
          }
        }
        try {
          await historyStore.setTaskReview?.(history.batchId)
          const result = await reviewAuditExtractions({ auditMode, productName, customerName, salesChannel, extractions })
          if (result.overallStatus !== 'passed' && result.overallStatus !== 'needs_review' && result.overallStatus !== 'blocked') throw new Error('audit_result_parse_error')
          await completeTask(history.batchId, result, result.overallStatus)
          return
        } catch (error) {
          await failTask(history.batchId, error instanceof Error ? error.message : 'audit_result_parse_error')
          return
        }
      } catch (error) {
        try { await failTask(history.batchId, 'internal_error') } catch { /* Preserve the safe HTTP response. */ }
        return
      }
      })()
      return reply.code(202).send({ success: true, batchId: history.batchId, status: 'pending', fileCount: files.length })
    }
    const imageBase64 = typeof input.imageBase64 === 'string' ? input.imageBase64.trim() : ''
    const mimeType = typeof input.mimeType === 'string' ? input.mimeType.trim().toLowerCase() : ''
    const validBase64 = imageBase64.length > 0 && imageBase64.length <= MAX_IMAGE_BASE64_LENGTH &&
      imageBase64.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)
    const validMimeType = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(mimeType)

    if (!validBase64 || !validMimeType) {
      return reply.code(400).send({ success: false, error: 'Invalid audit input' })
    }
    const detectedMimeType = detectedImageMimeType(imageBase64)
    if (!detectedMimeType) {
      return reply.code(400).send({ success: false, error: 'Invalid audit input' })
    }

    const originalFilename = typeof input.originalFilename === 'string' && input.originalFilename.trim()
      ? input.originalFilename.trim().slice(0, 255)
      : '未命名文件'
    const auditInput: ServerAuditInput = {
      imageBase64,
      mimeType: detectedMimeType,
      ...(typeof input.originalFilename === 'string' && input.originalFilename.trim() ? { originalFilename } : {}),
    }
    const result = deps.audit
      ? await deps.audit.audit(auditInput)
      : { success: false, error: 'Audit service unavailable' }

    if (deps.history) {
      try {
        const history = await deps.history.record({
          originalFilename,
          mediaType: detectedMimeType,
          fileSize: Math.floor((imageBase64.length * 3) / 4) - (imageBase64.endsWith('==') ? 2 : imageBase64.endsWith('=') ? 1 : 0),
          response: result,
        })
        return reply.code(result.success ? 200 : 502).send({ ...result, historyId: history.id })
      } catch {
        return reply.code(500).send({ success: false, error: 'Audit history persistence failed' })
      }
    }

    return reply.code(result.success ? 200 : 502).send(result)
  })

  app.get('/api/audit-tasks', async (request, reply) => {
    if (!deps.history?.listTasks) return reply.code(503).send({ success: false, error: 'Audit task history unavailable' })
    const query = request.query as Record<string, unknown>
    const page = Number(query.page ?? '1'); const pageSize = Number(query.pageSize ?? '20')
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) return reply.code(400).send({ success: false, error: 'Invalid pagination' })
    const search = typeof query.search === 'string' ? query.search.trim() : undefined
    if (search && search.length > 100) return reply.code(400).send({ success: false, error: 'Invalid history filters' })
    const status = (typeof query.status === 'string' ? query.status : 'all') as AuditTaskHistoryStatusFilter
    if (!['all', 'pending', 'processing', 'completed', 'failed'].includes(status)) return reply.code(400).send({ success: false, error: 'Invalid history filters' })
    const taskOptions: AuditTaskHistoryListOptions = { page, pageSize, ...(search ? { search } : {}), status }
    return reply.code(200).send({ success: true, data: await deps.history.listTasks(taskOptions) })
  })

  app.get('/api/audit-tasks/:id', async (request, reply) => {
    if (!deps.history?.getTask) return reply.code(503).send({ success: false, error: 'Audit task history unavailable' })
    const { id } = request.params as { id?: string }
    if (!id || id.length > 100) return reply.code(400).send({ success: false, error: 'Invalid audit task id' })
    const task = await deps.history.getTask(id)
    return task ? reply.code(200).send({ success: true, data: task }) : reply.code(404).send({ success: false, error: 'Audit task not found' })
  })

  app.patch('/api/audit-tasks/:id', async (request, reply) => {
    if (!deps.history?.patchTaskDisplayName) return reply.code(503).send({ success: false, error: 'Audit task history unavailable' })
    const { id } = request.params as { id?: string }; const body = request.body
    if (!id || id.length > 100 || !body || typeof body !== 'object') return reply.code(400).send({ success: false, error: 'Invalid audit task input' })
    const input = body as Record<string, unknown>
    if (Object.keys(input).some(key => key !== 'productName')) return reply.code(400).send({ success: false, error: 'Only product name can be edited' })
    if (input.productName !== null && typeof input.productName !== 'string') return reply.code(400).send({ success: false, error: 'Invalid product name' })
    const value = typeof input.productName === 'string' ? input.productName.trim() : null
    if (value && value.length > 200) return reply.code(400).send({ success: false, error: 'Product name is too long' })
    const task = await deps.history.patchTaskDisplayName(id, value || null)
    return task ? reply.code(200).send({ success: true, data: task }) : reply.code(404).send({ success: false, error: 'Audit task not found' })
  })

  app.get('/api/audit-tasks/:batchId/items/:itemId/:kind', async (request, reply) => {
    if (!deps.history?.getTask || !deps.auditStorageDir) return reply.code(503).send({ success: false, error: 'Audit image storage unavailable' })
    const { batchId, itemId, kind } = request.params as { batchId?: string; itemId?: string; kind?: string }
    if (kind !== 'image' && kind !== 'thumbnail') return reply.code(404).send({ success: false, error: 'Image not found' })
    const task = await deps.history.getTask(batchId ?? ''); const item = task?.items.find(value => value.id === itemId)
    if (!item || !item.imageAvailable) return reply.code(404).send({ success: false, error: 'Image not found' })
    const keys = await deps.history.getImageKeys?.(itemId!)
    const key = kind === 'thumbnail' ? keys?.thumbnailStorageKey : keys?.storageKey
    if (!key) return reply.code(404).send({ success: false, error: 'Image not found' })
    const bytes = await readAuditImage(deps.auditStorageDir, key)
    return bytes ? reply.type(kind === 'thumbnail' ? 'image/jpeg' : item.mediaType).header('Cache-Control', 'private, max-age=3600').send(bytes) : reply.code(404).send({ success: false, error: 'Image not found' })
  })

  app.get('/api/audits', async (request, reply) => {
    if (!deps.history) return reply.code(503).send({ success: false, error: 'Audit history unavailable' })
    const query = request.query as Record<string, unknown>
    const page = Number(query.page ?? '1')
    const pageSize = Number(query.pageSize ?? '20')
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return reply.code(400).send({ success: false, error: 'Invalid pagination' })
    }
    if (query.search !== undefined && typeof query.search !== 'string') {
      return reply.code(400).send({ success: false, error: 'Invalid history filters' })
    }
    if (query.status !== undefined && typeof query.status !== 'string') {
      return reply.code(400).send({ success: false, error: 'Invalid history filters' })
    }
    const search = typeof query.search === 'string' ? query.search.trim() : ''
    const status = (typeof query.status === 'string' ? query.status : 'all') as AuditHistoryStatusFilter
    if (search.length > 100 || !['all', 'completed', 'failed'].includes(status)) {
      return reply.code(400).send({ success: false, error: 'Invalid history filters' })
    }
    const options: AuditHistoryListOptions = { page, pageSize, status }
    if (search) options.search = search
    return reply.code(200).send({ success: true, data: await deps.history.list(options) })
  })

  app.get('/api/audits/:id', async (request, reply) => {
    if (!deps.history) return reply.code(503).send({ success: false, error: 'Audit history unavailable' })
    const { id } = request.params as { id?: string }
    if (!id || id.length > 100) return reply.code(400).send({ success: false, error: 'Invalid audit id' })
    const item = await deps.history.get(id)
    if (!item) return reply.code(404).send({ success: false, error: 'Audit history item not found' })
    const feedback = deps.feedback ? await deps.feedback.get(id) : null
    return reply.code(200).send({ success: true, data: { ...item, feedback } })
  })

  app.put('/api/audits/:id/feedback', async (request, reply) => {
    if (!deps.feedback) return reply.code(503).send({ success: false, error: 'Audit feedback unavailable' })
    const { id } = request.params as { id?: string }
    if (!id || id.length > 100) return reply.code(400).send({ success: false, error: 'Invalid audit id' })
    const body = request.body
    if (!body || typeof body !== 'object') return reply.code(400).send({ success: false, error: 'Invalid feedback input' })
    const input = body as Record<string, unknown>
    if (typeof input.isCorrect !== 'boolean') return reply.code(400).send({ success: false, error: 'Feedback correctness is required' })
    const errorType = input.errorType === null || input.errorType === undefined ? null : input.errorType
    const validErrorType = typeof errorType === 'string' && AUDIT_FEEDBACK_ERROR_TYPES.includes(errorType as never)
    if ((input.isCorrect && errorType !== null) || (!input.isCorrect && !validErrorType)) {
      return reply.code(400).send({ success: false, error: 'Feedback error type is invalid' })
    }
    const comment = input.comment === undefined ? '' : input.comment
    if (typeof comment !== 'string' || comment.length > 2000) {
      return reply.code(400).send({ success: false, error: 'Feedback comment is invalid' })
    }
    const feedback = await deps.feedback.upsert(id, {
      isCorrect: input.isCorrect,
      errorType: errorType as typeof AUDIT_FEEDBACK_ERROR_TYPES[number] | null,
      comment: comment.trim(),
    })
    if (!feedback) return reply.code(404).send({ success: false, error: 'Completed audit not found' })
    return reply.code(200).send({ success: true, data: feedback })
  })

  if (deps.closeDatabase) {
    app.addHook('onClose', async () => {
      await deps.closeDatabase?.()
    })
  }

  return app
}
