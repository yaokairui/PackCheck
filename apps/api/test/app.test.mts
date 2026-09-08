import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createApp } from '../src/app.ts'

test('reports database health through the HTTP route', async () => {
  const app = await createApp({ checkDatabase: async () => true })

  try {
    const response = await app.inject({ method: 'GET', url: '/api/health' })

    strictEqual(response.statusCode, 200)
    deepStrictEqual(response.json(), { status: 'ok', database: 'ok' })
  } finally {
    await app.close()
  }
})

test('reports a degraded database through the HTTP route', async () => {
  const app = await createApp({ checkDatabase: async () => false })

  try {
    const response = await app.inject({ method: 'GET', url: '/api/health' })

    strictEqual(response.statusCode, 503)
    deepStrictEqual(response.json(), { status: 'degraded', database: 'error' })
  } finally {
    await app.close()
  }
})

test('reports a degraded database when the health check fails', async () => {
  const app = await createApp({ checkDatabase: async () => {
    throw new Error('database unavailable')
  } })

  try {
    const response = await app.inject({ method: 'GET', url: '/api/health' })

    strictEqual(response.statusCode, 503)
    deepStrictEqual(response.json(), { status: 'degraded', database: 'error' })
  } finally {
    await app.close()
  }
})
