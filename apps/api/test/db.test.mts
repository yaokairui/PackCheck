import { deepStrictEqual, doesNotThrow, ok, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createDbPool } from '../src/db.ts'

const config = {
  port: 4310,
  databaseUrl: 'postgres://local/test',
}

test('configures finite PostgreSQL connection, query, and statement timeouts', async () => {
  const database = createDbPool(config)

  try {
    const options = (database.pool as unknown as {
      options: {
        connectionTimeoutMillis?: number
        query_timeout?: number
        statement_timeout?: number
      }
    }).options

    const connectionTimeoutMillis = options.connectionTimeoutMillis
    const queryTimeout = options.query_timeout
    const statementTimeout = options.statement_timeout
    ok(connectionTimeoutMillis !== undefined && Number.isFinite(connectionTimeoutMillis) && connectionTimeoutMillis > 0)
    ok(queryTimeout !== undefined && Number.isFinite(queryTimeout) && queryTimeout > 0)
    ok(statementTimeout !== undefined && Number.isFinite(statementTimeout) && statementTimeout > 0)
  } finally {
    await database.close()
  }
})

test('handles idle pool errors and removes the listener after closing', async () => {
  const database = createDbPool(config)
  const error = new Error('idle client failed')
  const errors: unknown[][] = []
  const originalConsoleError = console.error
  console.error = (...args: unknown[]) => {
    errors.push(args)
  }

  try {
    doesNotThrow(() => database.pool.emit('error', error))
    strictEqual(errors.length, 1)
    strictEqual(database.pool.listenerCount('error'), 1)
  } finally {
    console.error = originalConsoleError
    await database.close()
  }

  strictEqual(database.pool.listenerCount('error'), 0)
})

test('close is safe to call more than once', async () => {
  const database = createDbPool(config)

  await Promise.all([database.close(), database.close()])
  strictEqual(database.pool.listenerCount('error'), 0)
})

test('uses the expected timeout values without opening a database connection', async () => {
  const database = createDbPool(config)

  try {
    const options = (database.pool as unknown as { options: Record<string, unknown> }).options
    deepStrictEqual(
      {
        connectionTimeoutMillis: options.connectionTimeoutMillis,
        query_timeout: options.query_timeout,
        statement_timeout: options.statement_timeout,
      },
      {
        connectionTimeoutMillis: 5_000,
        query_timeout: 10_000,
        statement_timeout: 10_000,
      },
    )
  } finally {
    await database.close()
  }
})
