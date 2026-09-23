import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp } from './app.ts'
import { DEFAULT_INTERNAL_ORGANIZATION_ID, DEFAULT_INTERNAL_USER_ID, loadAiConfig, loadApiConfig, loadCorsOrigin } from './config.ts'
import { createOpenAiAuditService } from './auditService.ts'
import { createPgAuditHistoryStore } from './auditHistory.ts'
import { createPgAuditFeedbackStore } from './auditFeedback.ts'
import { createPgRuleStore } from './rules.ts'
import { createDbPool } from './db.ts'
import { runMigrationsWithRetry } from './startup.ts'
import { prepareAuditStorage } from './auditImageStorage.ts'

export function isMainModule(metaUrl: string, argvPath: string | undefined): boolean {
  return argvPath !== undefined && fileURLToPath(metaUrl) === resolve(argvPath)
}

export async function startServer(): Promise<void> {
  const config = loadApiConfig(process.env)
  const aiConfig = loadAiConfig(process.env)
  const database = createDbPool(config)
  await prepareAuditStorage(config.auditStorageDir!)

  try {
    await runMigrationsWithRetry(database.pool)
  } catch (error) {
    await database.close()
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(message)
  }

  const rules = createPgRuleStore(database.pool)
  const internalContext = {
    organizationId: config.internalOrganizationId ?? DEFAULT_INTERNAL_ORGANIZATION_ID,
    userId: config.internalUserId ?? DEFAULT_INTERNAL_USER_ID,
  }
  const history = createPgAuditHistoryStore(database.pool, internalContext)
  await history.interruptTasks?.()
  const app = await createApp({
    checkDatabase: database.checkDatabase,
    closeDatabase: database.close,
    audit: createOpenAiAuditService(aiConfig, fetch, () => rules.list().then(items => items.map(rule => ({
      id: rule.id,
      name: rule.name,
      severity: rule.severity,
      instruction: rule.instruction,
      enabled: rule.enabled,
      builtin: rule.builtin,
    })))),
    rules,
    history,
    feedback: createPgAuditFeedbackStore(database.pool, internalContext),
    corsOrigin: loadCorsOrigin(process.env),
    auditStorageDir: config.auditStorageDir,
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
