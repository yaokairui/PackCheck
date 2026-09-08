import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import { createServerAuditGateway } from './serverAuditGateway.ts'

test('posts only the audit image input to the PackCheck API', async () => {
  const originalFetch = globalThis.fetch
  let requestUrl = ''
  let requestInit: RequestInit | undefined
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input)
    requestInit = init
    return new Response(JSON.stringify({ success: true, data: { violations: [], suggestions: [] } }), { status: 200 })
  }

  try {
    const response = await createServerAuditGateway('https://packcheck.example').audit({
      imageBase64: 'aGVsbG8=',
      mimeType: 'image/png',
    })

    strictEqual(response.success, true)
    strictEqual(requestUrl, 'https://packcheck.example/api/audits')
    deepStrictEqual(requestInit?.headers, { 'Content-Type': 'application/json' })
    deepStrictEqual(JSON.parse(String(requestInit?.body)), {
      imageBase64: 'aGVsbG8=',
      mimeType: 'image/png',
    })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('preserves a server fallback result for the application parser', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: true,
    data: { violations: [], suggestions: [], fallbackText: '建议补充适用人群说明。' },
  }), { status: 200 })

  try {
    const response = await createServerAuditGateway('https://packcheck.example').audit({
      imageBase64: 'aGVsbG8=',
      mimeType: 'image/png',
    })

    strictEqual(response.success, true)
    strictEqual((response.data as { fallbackText?: string }).fallbackText, '建议补充适用人群说明。')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('does not contain API-key or localStorage plumbing', async () => {
  const source = await readFile(new URL('./serverAuditGateway.ts', import.meta.url), 'utf8')

  strictEqual(source.includes('apiKey'), false)
  strictEqual(source.includes('localStorage'), false)
  strictEqual(source.includes('Authorization'), false)
})
