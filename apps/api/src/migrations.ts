import { readFile, readdir } from 'node:fs/promises'

const migrationsDirectory = new URL('../migrations/', import.meta.url)

interface QueryResult {
  rows: Array<Record<string, unknown>>
}

export interface MigrationClient {
  query: (sql: string, values?: readonly unknown[]) => Promise<QueryResult>
  release: () => void
}

export interface MigrationPool {
  connect: () => Promise<MigrationClient>
}

export async function runMigrations(pool: MigrationPool): Promise<void> {
  const client = await pool.connect()

  try {
    await client.query('BEGIN')
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `)

    const appliedResult = await client.query('SELECT filename FROM schema_migrations')
    const applied = new Set(appliedResult.rows.map((row) => String(row.filename)))
    const filenames = (await readdir(migrationsDirectory))
      .filter((filename) => /^\d+.*\.sql$/i.test(filename))
      .sort()

    for (const filename of filenames) {
      if (applied.has(filename)) continue

      const sql = await readFile(new URL(filename, migrationsDirectory), 'utf8')
      await client.query(sql)
      await client.query(
        'INSERT INTO schema_migrations (filename) VALUES ($1)',
        [filename],
      )
    }

    await client.query('COMMIT')
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      // Preserve the original migration error if rollback also fails.
    }
    throw error
  } finally {
    client.release()
  }
}
