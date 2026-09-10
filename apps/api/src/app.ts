import Fastify, { type FastifyInstance } from 'fastify'

import type { AiConnectionTestResponse, ServerAuditInput, ServerAuditResponse } from './auditService.ts'
import { AUDIT_FEEDBACK_ERROR_TYPES, type AuditFeedbackStore } from './auditFeedback.ts'
import type { AuditHistoryListOptions, AuditHistoryStatusFilter, AuditHistoryStore } from './auditHistory.ts'
import type { RuleInput, RulePatch, RuleStore } from './rules.ts'

export const MAX_AUDIT_IMAGE_BYTES = 30 * 1024 * 1024
export const MAX_IMAGE_BASE64_LENGTH = Math.ceil(MAX_AUDIT_IMAGE_BYTES / 3) * 4
export const MAX_BODY_LENGTH = 48 * 1024 * 1024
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

export interface AuditService {
  audit(input: ServerAuditInput): Promise<ServerAuditResponse>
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
