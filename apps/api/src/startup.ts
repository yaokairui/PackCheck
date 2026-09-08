import type { MigrationPool } from './migrations.ts'
import { runMigrations } from './migrations.ts'

const DEFAULT_MAX_ATTEMPTS = 10
const DEFAULT_RETRY_DELAY_MS = 1_000

type MigrationRunner = (pool: MigrationPool) => Promise<void>
type Sleeper = (delayMs: number) => Promise<void>

export interface MigrationRetryOptions {
  maxAttempts?: number
  retryDelayMs?: number
  sleep?: Sleeper
  migrate?: MigrationRunner
}

export async function runMigrationsWithRetry(
  pool: MigrationPool,
  options: MigrationRetryOptions = {},
): Promise<void> {
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS

  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new Error('maxAttempts must be a positive integer')
  }
  if (!Number.isFinite(retryDelayMs) || retryDelayMs < 0) {
    throw new Error('retryDelayMs must be a non-negative number')
  }

  const sleep = options.sleep ?? ((delayMs: number) => new Promise<void>((resolve) => {
    setTimeout(resolve, delayMs)
  }))
  const migrate = options.migrate ?? runMigrations
  let lastError: unknown

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await migrate(pool)
      return
    } catch (error) {
      lastError = error
      if (attempt < maxAttempts) await sleep(retryDelayMs)
    }
  }

  const message = lastError instanceof Error ? lastError.message : String(lastError)
  throw new Error(`Database migration failed after ${maxAttempts} attempts: ${message}`)
}
