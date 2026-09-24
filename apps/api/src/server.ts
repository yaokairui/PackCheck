import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp } from './app.ts'
import { DEFAULT_INTERNAL_ORGANIZATION_ID, DEFAULT_INTERNAL_USER_ID, DEFAULT_SESSION_TTL_DAYS, loadAiConfig, loadApiConfig, loadCorsOrigin } from './config.ts'
import { createOpenAiAuditService } from './auditService.ts'
import { createPgAuditHistoryStore } from './auditHistory.ts'
import { createPgAuditFeedbackStore } from './auditFeedback.ts'
import { createPgRuleStore } from './rules.ts'
import { createDbPool } from './db.ts'
import { runMigrationsWithRetry } from './startup.ts'
import { prepareAuditStorage } from './auditImageStorage.ts'
import { createPgAccountStore } from './accounts.ts'
import { createPgInviteCodeStore } from './inviteCodes.ts'
import { createPgSessionStore } from './sessions.ts'
import { ensureSeedAdminPassword } from './bootstrap.ts'
import { checkPasswordPolicy, hashPassword, verifyPassword, verifyPasswordWithDummy } from './passwords.ts'
import { createRateLimiter } from './rateLimit.ts'
import type { PasswordHasher } from './auth.ts'
import type { AuditScope } from './auditScope.ts'

export function isMainModule(metaUrl: string, argvPath: string | undefined): boolean {
  return argvPath !== undefined && fileURLToPath(metaUrl) === resolve(argvPath)
}

const DAY_MS = 24 * 60 * 60 * 1000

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

  const organizationId = config.internalOrganizationId ?? DEFAULT_INTERNAL_ORGANIZATION_ID
  const seedAdminUserId = config.seedAdminUserId ?? DEFAULT_INTERNAL_USER_ID
  await ensureSeedAdminPassword(database.pool, seedAdminUserId, config.bootstrapAdmin)

  const rules = createPgRuleStore(database.pool)
  const history = createPgAuditHistoryStore(database.pool)
  // Restart cleanup has to span the whole organization: every account shares it, so a stuck task
  // belonging to another user must still be marked interrupted.
  const systemScope: AuditScope = { organizationId, userId: seedAdminUserId, privileged: true, mode: 'org' }
  await history.interruptTasks?.(systemScope)

  const ttlMs = (config.sessionTtlDays ?? DEFAULT_SESSION_TTL_DAYS) * DAY_MS
  const sessions = createPgSessionStore(database.pool, { ttlMs })
  await sessions.purgeExpired()

  const passwords: PasswordHasher = {
    hash: hashPassword,
    verify: verifyPassword,
    verifyWithDummy: verifyPasswordWithDummy,
    policy: checkPasswordPolicy,
  }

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
    feedback: createPgAuditFeedbackStore(database.pool),
    corsOrigin: loadCorsOrigin(process.env),
    auditStorageDir: config.auditStorageDir,
    auth: {
      sessions,
      cookieSecure: config.cookieSecure ?? true,
      accounts: createPgAccountStore(database.pool, { organizationId }),
      invites: createPgInviteCodeStore(database.pool),
      passwords,
      ttlMs,
    },
    loginLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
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
