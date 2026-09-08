import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp } from './app.ts'
import { loadAiConfig, loadApiConfig, loadCorsOrigin } from './config.ts'
import { createOpenAiAuditService } from './auditService.ts'
import { createDbPool } from './db.ts'
import { runMigrationsWithRetry } from './startup.ts'

export function isMainModule(metaUrl: string, argvPath: string | undefined): boolean {
  return argvPath !== undefined && fileURLToPath(metaUrl) === resolve(argvPath)
}

export async function startServer(): Promise<void> {
  const config = loadApiConfig(process.env)
  const aiConfig = loadAiConfig(process.env)
  const database = createDbPool(config)

  try {
    await runMigrationsWithRetry(database.pool)
  } catch (error) {
    await database.close()
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(message)
  }

  const app = await createApp({
    checkDatabase: database.checkDatabase,
    closeDatabase: database.close,
    audit: createOpenAiAuditService(aiConfig),
    corsOrigin: loadCorsOrigin(process.env),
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

if (isMainModule(import.meta.url, process.argv[1])) {
  startServer().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`API server failed to start: ${message}`)
    process.exitCode = 1
  })
}
