import { readFile } from 'node:fs/promises'
import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'

import type { MigrationPool } from '../src/migrations.ts'
import { isMainModule } from '../src/server.ts'
import { runMigrationsWithRetry } from '../src/startup.ts'

const packageJsonPath = new URL('../package.json', import.meta.url)

test('API dev script loads the repository root env file with Node', async () => {
  const packageJson = JSON.parse(await readFile(packageJsonPath, 'utf8')) as {
    scripts?: { dev?: string }
  }

  strictEqual(packageJson.scripts?.dev, 'node --env-file=../../.env src/server.ts')
})

test('retries database migrations until PostgreSQL becomes ready', async () => {
  let attempts = 0
  const delays: number[] = []

  await runMigrationsWithRetry({} as MigrationPool, {
    maxAttempts: 3,
    retryDelayMs: 250,
    sleep: async (delayMs) => {
      delays.push(delayMs)
    },
    migrate: async () => {
      attempts += 1
      if (attempts < 3) throw new Error('database system is starting up')
    },
  })

  strictEqual(attempts, 3)
  deepStrictEqual(delays, [250, 250])
})

test('fails after the bounded database migration retry budget is exhausted', async () => {
  let attempts = 0
  const delays: number[] = []

  const error = await runMigrationsWithRetry({} as MigrationPool, {
    maxAttempts: 3,
    retryDelayMs: 250,
    sleep: async (delayMs) => {
      delays.push(delayMs)
    },
    migrate: async () => {
      attempts += 1
      throw new Error('connection refused')
    },
  }).catch((reason: unknown) => reason)

  strictEqual(attempts, 3)
  deepStrictEqual(delays, [250, 250])
  strictEqual((error as Error).message, 'Database migration failed after 3 attempts: connection refused')
})

test('detects the server entrypoint using URL/path comparison when paths contain spaces', () => {
  const scriptPath = '/tmp/PackCheck API/server.ts'
  const moduleUrl = pathToFileURL(scriptPath).href

  strictEqual(isMainModule(moduleUrl, scriptPath), true)
  strictEqual(isMainModule(moduleUrl, '/tmp/PackCheck API/other.ts'), false)
})
