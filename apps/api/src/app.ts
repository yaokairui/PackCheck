import Fastify, { type FastifyInstance } from 'fastify'

import type { ServerAuditInput, ServerAuditResponse } from './auditService.ts'
import type { AuditHistoryListOptions, AuditHistoryStatusFilter, AuditHistoryStore } from './auditHistory.ts'

const MAX_IMAGE_BASE64_LENGTH = 10 * 1024 * 1024
const MAX_BODY_LENGTH = 12 * 1024 * 1024
const DEFAULT_CORS_ORIGIN = 'http://localhost:5173'

export interface AuditService {
  audit(input: ServerAuditInput): Promise<ServerAuditResponse>
}

export interface AppDependencies {
  checkDatabase: () => Promise<boolean>
  closeDatabase?: () => Promise<void>
  audit?: AuditService
  history?: AuditHistoryStore
  corsOrigin?: string
}

export async function createApp(deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: MAX_BODY_LENGTH })
  const corsOrigin = deps.corsOrigin?.trim() || DEFAULT_CORS_ORIGIN

  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin
    if (origin === corsOrigin) {
      reply.header('Access-Control-Allow-Origin', corsOrigin)
      reply.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      reply.header('Access-Control-Allow-Headers', 'Content-Type')
      reply.header('Vary', 'Origin')
    }

    if (request.method === 'OPTIONS' && request.url.startsWith('/api/')) {
      if (origin !== corsOrigin) {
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

    const originalFilename = typeof input.originalFilename === 'string' && input.originalFilename.trim()
      ? input.originalFilename.trim().slice(0, 255)
      : '未命名文件'
    const auditInput: ServerAuditInput = {
      imageBase64,
      mimeType,
      ...(typeof input.originalFilename === 'string' && input.originalFilename.trim() ? { originalFilename } : {}),
    }
    const result = deps.audit
      ? await deps.audit.audit(auditInput)
      : { success: false, error: 'Audit service unavailable' }

    if (deps.history) {
      try {
        const history = await deps.history.record({
          originalFilename,
          mediaType: mimeType,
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
    return reply.code(200).send({ success: true, data: item })
  })

  if (deps.closeDatabase) {
    app.addHook('onClose', async () => {
      await deps.closeDatabase?.()
    })
  }

  return app
}
