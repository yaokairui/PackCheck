import { Pool } from 'pg'

import type { ApiConfig } from './config.ts'

export interface ApiDatabase {
  pool: Pool
  checkDatabase: () => Promise<boolean>
  close: () => Promise<void>
}

export function createDbPool(config: ApiConfig): ApiDatabase {
  const pool = new Pool({ connectionString: config.databaseUrl })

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
      await pool.end()
    },
  }
}
