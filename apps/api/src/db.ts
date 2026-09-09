import { Pool } from 'pg'

import type { ApiConfig } from './config.ts'

const CONNECTION_TIMEOUT_MS = 5_000
const QUERY_TIMEOUT_MS = 10_000
const STATEMENT_TIMEOUT_MS = 10_000

function handlePoolError(error: Error): void {
  console.error('Unexpected PostgreSQL pool error', error)
}

export interface ApiDatabase {
  pool: Pool
  checkDatabase: () => Promise<boolean>
  close: () => Promise<void>
}

export function createDbPool(config: ApiConfig): ApiDatabase {
  const pool = new Pool({
    connectionString: config.databaseUrl,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
    statement_timeout: STATEMENT_TIMEOUT_MS,
  })
  pool.on('error', handlePoolError)
  let closePromise: Promise<void> | undefined

  return {
    pool,
    async checkDatabase() {
      try {
        await pool.query('SELECT 1')
        return true
      } catch {
        return false
      }
    },
    async close() {
      closePromise ??= pool.end().finally(() => {
        pool.removeListener('error', handlePoolError)
      })
      await closePromise
    },
  }
}
