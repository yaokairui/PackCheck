import { readFile, readdir } from 'node:fs/promises'

const migrationsDirectory = new URL('../migrations/', import.meta.url)

interface QueryResult {
  rows: Array<Record<string, unknown>>
}

type MigrationClientErrorListener = (error: Error) => void

export interface MigrationClient {
  query: (sql: string, values?: readonly unknown[]) => Promise<QueryResult>
  release: () => void
  on?: (event: 'error', listener: MigrationClientErrorListener) => MigrationClient
  removeListener?: (event: 'error', listener: MigrationClientErrorListener) => MigrationClient
}

export interface MigrationPool {
  connect: () => Promise<MigrationClient>
}

export async function runMigrations(pool: MigrationPool): Promise<void> {
  const client = await pool.connect()
  let clientError: Error | undefined
  const handleClientError: MigrationClientErrorListener = (error) => {
    clientError = error
  }
  const canTrackClientErrors = Boolean(client.on && client.removeListener)
  let clientErrorListenerAttached = false

  const query = async (sql: string, values?: readonly unknown[]): Promise<QueryResult> => {
    if (clientError) throw clientError
    const result = await client.query(sql, values)
    if (clientError) throw clientError
    return result
  }

  try {
    if (canTrackClientErrors) {
      client.on?.('error', handleClientError)
      clientErrorListenerAttached = true
    }

    await query('BEGIN')
    await query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `)

    const appliedResult = await query('SELECT filename FROM schema_migrations')
    const applied = new Set(appliedResult.rows.map((row) => String(row.filename)))
    const filenames = (await readdir(migrationsDirectory))
      .filter((filename) => /^\d+.*\.sql$/i.test(filename))
      .sort()

    for (const filename of filenames) {
      if (applied.has(filename)) continue

      const sql = await readFile(new URL(filename, migrationsDirectory), 'utf8')
      await query(sql)
      await query(
        'INSERT INTO schema_migrations (filename) VALUES ($1)',
        [filename],
      )
    }

    await query('COMMIT')
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      // Preserve the original migration error if rollback also fails.
    }
    throw error
  } finally {
    try {
      if (clientErrorListenerAttached) {
        client.removeListener?.('error', handleClientError)
      }
    } finally {
      client.release()
    }
  }
}
