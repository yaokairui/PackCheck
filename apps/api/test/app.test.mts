import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createApp } from '../src/app.ts'

const successfulAudit = {
  success: true,
  data: {
    violations: [],
    suggestions: [],
  },
}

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

test('accepts an audit request and returns the parsed provider result', async () => {
  const received: unknown[] = []
  const app = await createApp({
    checkDatabase: async () => true,
    audit: {
      audit: async input => {
        received.push(input)
        return successfulAudit
      },
    },
  })

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: 'aGVsbG8=', mimeType: 'image/png' },
    })

    strictEqual(response.statusCode, 200)
    deepStrictEqual(response.json(), successfulAudit)
    deepStrictEqual(received, [{ imageBase64: 'aGVsbG8=', mimeType: 'image/png' }])
  } finally {
    await app.close()
  }
})

test('rejects an audit request with missing image input', async () => {
  let called = false
  const app = await createApp({
    checkDatabase: async () => true,
    audit: {
      audit: async () => {
        called = true
        return successfulAudit
      },
    },
  })

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { mimeType: 'image/png' },
    })

    strictEqual(response.statusCode, 400)
    strictEqual(called, false)
  } finally {
    await app.close()
  }
})
