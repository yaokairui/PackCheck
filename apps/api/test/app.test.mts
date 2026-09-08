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

test('allows the configured development origin to preflight the audit route', async () => {
  const app = await createApp({ checkDatabase: async () => true })

  try {
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/api/audits',
      headers: { origin: 'http://localhost:5173' },
    })

    strictEqual(response.statusCode, 204)
    strictEqual(response.headers['access-control-allow-origin'], 'http://localhost:5173')
    strictEqual(response.headers['access-control-allow-methods'], 'POST, OPTIONS')
    strictEqual(response.headers['access-control-allow-headers'], 'Content-Type')
  } finally {
    await app.close()
  }
})

test('rejects preflight from an unconfigured origin without wildcard CORS', async () => {
  const app = await createApp({ checkDatabase: async () => true })

  try {
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/api/audits',
      headers: { origin: 'https://unexpected.example' },
    })

    strictEqual(response.statusCode, 403)
    strictEqual(response.headers['access-control-allow-origin'], undefined)
  } finally {
    await app.close()
  }
})

test('rejects invalid MIME types, malformed base64, and oversized image payloads', async () => {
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
    const invalidMime = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: 'aGVsbG8=', mimeType: 'text/plain' },
    })
    const invalidBase64 = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: 'not-base64!', mimeType: 'image/png' },
    })
    const oversized = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: 'A'.repeat(10 * 1024 * 1024 + 4), mimeType: 'image/png' },
    })
    const oversizedBody = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: 'A'.repeat(12 * 1024 * 1024), mimeType: 'image/png' },
    })

    strictEqual(invalidMime.statusCode, 400)
    strictEqual(invalidBase64.statusCode, 400)
    strictEqual(oversized.statusCode, 400)
    strictEqual(oversizedBody.statusCode, 413)
    strictEqual(called, false)
  } finally {
    await app.close()
  }
})
