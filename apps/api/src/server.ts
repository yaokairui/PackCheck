import { createApp } from './app.ts'
import { loadApiConfig } from './config.ts'
import { createDbPool } from './db.ts'

export async function startServer(): Promise<void> {
  const config = loadApiConfig(process.env)
  const database = createDbPool(config)
  const app = await createApp({
    checkDatabase: database.checkDatabase,
    closeDatabase: database.close,
  })

  const shutdown = async () => {
    await app.close()
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)

  try {
    await app.listen({ host: '0.0.0.0', port: config.port })
  } catch (error) {
    await app.close()
    throw error
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startServer().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`API server failed to start: ${message}`)
    process.exitCode = 1
  })
}
