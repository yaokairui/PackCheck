import Fastify, { type FastifyInstance } from 'fastify'

export interface AppDependencies {
  checkDatabase: () => Promise<boolean>
  closeDatabase?: () => Promise<void>
}

export async function createApp(deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify()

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

  if (deps.closeDatabase) {
    app.addHook('onClose', async () => {
      await deps.closeDatabase?.()
    })
  }

  return app
}
