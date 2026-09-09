import { createRequire } from 'node:module'
import { deepStrictEqual } from 'node:assert/strict'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const { createAiProviderClient } = require('../electron/aiProvider.js') as {
  createAiProviderClient: (
    fetchImpl: (input: string, init?: RequestInit) => Promise<Response>,
    timeoutMs: number,
  ) => {
    testConnection(config: { baseUrl: string; apiKey: string; model: string }): Promise<unknown>
    performAudit(image: string, config: { baseUrl: string; apiKey: string; model: string; prompt: string }, mimeType: string): Promise<unknown>
  }
}

test('Electron AI connection and audit requests return timeout_error after aborting', async () => {
  const waitForAbort = (_input: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('timed out', 'AbortError')), { once: true })
  })
  const client = createAiProviderClient(waitForAbort, 5)
  const config = { baseUrl: 'https://provider.example/v1', apiKey: 'secret', model: 'vision-model' }

  deepStrictEqual(await client.testConnection(config), { success: false, error: 'timeout_error' })
  const auditError = await client.performAudit('aGVsbG8=', { ...config, prompt: 'Audit this image.' }, 'image/png')
    .catch((error: Error) => error.message)
  deepStrictEqual(auditError, 'timeout_error')
})

test('Electron connection accepts choices without text and reports non-vision models', async () => {
  let request = 0
  const client = createAiProviderClient(async () => {
    request += 1
    if (request === 1) return new Response(JSON.stringify({ choices: [{}] }), { status: 200 })
    return new Response(JSON.stringify({ error: { message: 'This model does not support image' } }), { status: 400 })
  }, 100)
  const config = { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'secret', model: 'deepseek-chat' }

  deepStrictEqual(await client.testConnection(config), { success: true, apiKeyValid: true, providerReachable: true })
  const auditError = await client.performAudit('aGVsbG8=', { ...config, prompt: 'Audit.' }, 'image/png')
    .catch((error: Error) => error.message)
  deepStrictEqual(auditError, 'vision_model_required')
})
