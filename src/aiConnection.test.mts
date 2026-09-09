import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { testAiConnection } from './aiConnection.ts'

const config = {
  baseUrl: 'https://provider.example/v1',
  apiKey: 'custom-provider-key-1234567890',
  model: 'vision-model',
}

test('tests a legacy provider with a minimal text-only request', async () => {
  let body: Record<string, unknown> = {}
  const result = await testAiConnection(config, async (_input, init) => {
    body = JSON.parse(String(init?.body))
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), { status: 200 })
  })

  deepStrictEqual(result, { success: true, apiKeyValid: true, providerReachable: true })
  strictEqual(body.max_tokens, 10)
  strictEqual(JSON.stringify(body).includes('image_url'), false)
})

test('accepts a successful connection response when choices exists without text', async () => {
  const result = await testAiConnection(config, async () => (
    new Response(JSON.stringify({ choices: [{ message: { content: '' } }] }), { status: 200 })
  ))

  deepStrictEqual(result, { success: true, apiKeyValid: true, providerReachable: true })
})

test('classifies credential, quota, timeout, and empty connection responses', async () => {
  deepStrictEqual(await testAiConnection(config, async () => new Response('', { status: 401 })), { success: false, error: 'authentication_error' })
  deepStrictEqual(await testAiConnection(config, async () => new Response('', { status: 429 })), { success: false, error: 'quota_error' })
  deepStrictEqual(await testAiConnection(config, async () => { throw new DOMException('timed out', 'AbortError') }), { success: false, error: 'timeout_error' })
  deepStrictEqual(await testAiConnection(config, async () => new Response(JSON.stringify({}), { status: 200 })), { success: false, error: 'empty_response' })
})
