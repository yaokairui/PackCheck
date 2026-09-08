import Fastify, { type FastifyInstance } from 'fastify'

import type { ServerAuditInput, ServerAuditResponse } from './auditService.ts'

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
  corsOrigin?: string
}

export async function createApp(deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: MAX_BODY_LENGTH })
  const corsOrigin = deps.corsOrigin?.trim() || DEFAULT_CORS_ORIGIN

  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin
    if (origin === corsOrigin) {
      reply.header('Access-Control-Allow-Origin', corsOrigin)
      reply.header('Access-Control-Allow-Methods', 'POST, OPTIONS')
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

    const result = deps.audit
      ? await deps.audit.audit({ imageBase64, mimeType })
      : { success: false, error: 'Audit service unavailable' }
    return reply.code(result.success ? 200 : 502).send(result)
  })

  if (deps.closeDatabase) {
    app.addHook('onClose', async () => {
      await deps.closeDatabase?.()
    })
  }

  return app
}
