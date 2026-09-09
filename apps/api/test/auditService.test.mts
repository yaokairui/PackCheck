import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createOpenAiAuditService, type AiConfig } from '../src/auditService.ts'

const config: AiConfig = {
  baseUrl: 'https://provider.example/v1',
  model: 'vision-model',
  apiKey: 'server-secret',
  customInstructions: '额外检查过敏原。',
}

test('sends the server-only AI configuration and parses structured content', async () => {
  let requestUrl = ''
  let requestInit: RequestInit | undefined
  const service = createOpenAiAuditService(config, async (input, init) => {
    requestUrl = String(input)
    requestInit = init
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        violations: [{ type: '必查', text: '最优', issue: '绝对化', suggestion: '更优' }],
        suggestions: [],
      }) } }],
    }), { status: 200 })
  })

  const response = await service.audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' })

  strictEqual(response.success, true)
  strictEqual((response.data as { violations: unknown[] }).violations.length, 1)
  strictEqual((response.data as { suggestions: unknown[] }).suggestions.length, 0)
  strictEqual(requestUrl, 'https://provider.example/v1/chat/completions')
  strictEqual(requestInit?.headers && (requestInit.headers as Record<string, string>).Authorization, 'Bearer server-secret')
  const body = JSON.parse(String(requestInit?.body))
  strictEqual(body.model, 'vision-model')
  strictEqual(body.messages[0].content[0].text.includes('额外检查过敏原。'), true)
  strictEqual(body.messages[0].content[1].image_url.url, 'data:image/png;base64,aGVsbG8=')
})

test('returns a safe error when the provider rejects the request', async () => {
  const service = createOpenAiAuditService(config, async () => (
    new Response('provider body containing server-secret', { status: 503 })
  ))

  const response = await service.audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' })

  deepStrictEqual(response, { success: false, error: 'AI provider request failed (503)' })
})

test('returns a safe error when the provider response is malformed', async () => {
  const service = createOpenAiAuditService(config, async () => (
    new Response(JSON.stringify({ choices: [] }), { status: 200 })
  ))

  const response = await service.audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' })

  deepStrictEqual(response, { success: false, error: 'AI provider response was malformed' })
})

test('classifies invalid provider JSON as a parse error', async () => {
  const service = createOpenAiAuditService(config, async () => new Response('not-json', { status: 200 }))

  deepStrictEqual(await service.audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' }), { success: false, error: 'parse_error' })
})

test('preserves readable non-JSON provider content for the UI', async () => {
  const service = createOpenAiAuditService(config, async () => (
    new Response(JSON.stringify({
      choices: [{ message: { content: '建议补充适用人群说明。' } }],
    }), { status: 200 })
  ))

  const response = await service.audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' })

  strictEqual(response.success, true)
  strictEqual((response.data as { fallbackText?: string }).fallbackText, '建议补充适用人群说明。')
})

test('joins text parts when a vision provider returns array content', async () => {
  const service = createOpenAiAuditService(config, async () => (
    new Response(JSON.stringify({
      choices: [{
        message: {
          content: [
            { type: 'text', text: '审核摘要' },
            { type: 'text', text: '建议补充净含量。' },
          ],
        },
        finish_reason: 'stop',
      }],
    }), { status: 200 })
  ))

  const response = await service.audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' })

  strictEqual(response.success, true)
  strictEqual((response.data as { fallbackText?: string }).fallbackText, '审核摘要\n\n建议补充净含量。')
})

test('reports truncated provider output instead of treating it as an empty result', async () => {
  const service = createOpenAiAuditService(config, async () => (
    new Response(JSON.stringify({
      choices: [{ message: { content: '' }, finish_reason: 'length' }],
    }), { status: 200 })
  ))

  deepStrictEqual(
    await service.audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' }),
    { success: false, error: 'output_truncated' },
  )
})

test('emits bounded safe diagnostics for abnormal provider content', async () => {
  const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
  const service = createOpenAiAuditService(config, async () => (
    new Response(JSON.stringify({
      choices: [{ message: { content: [{ type: 'image_url', image_url: { url: 'omitted' } }] }, finish_reason: 'stop' }],
      padding: 'x'.repeat(10_000),
    }), { status: 200 })
  ), undefined, 30_000, (event, details) => diagnostics.push({ event, details }))

  await service.audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' })

  const serialized = JSON.stringify(diagnostics)
  strictEqual(diagnostics.some(item => item.details.status === 200), true)
  strictEqual(diagnostics.some(item => item.details.choicesLength === 1), true)
  strictEqual(diagnostics.some(item => item.details.contentType === 'array'), true)
  strictEqual(diagnostics.some(item => item.details.finishReason === 'stop'), true)
  strictEqual(serialized.includes('server-secret'), false)
  strictEqual(serialized.includes('aGVsbG8='), false)
  strictEqual(serialized.length < 9_000, true)
})

test('builds the server prompt from the shared enabled rules', async () => {
  let prompt = ''
  const service = createOpenAiAuditService(config, async (_input, init) => {
    const body = JSON.parse(String(init?.body))
    prompt = body.messages[0].content[0].text
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ violations: [], suggestions: [] }) } }] }), { status: 200 })
  }, async () => [
    { id: 'enabled', name: '启用规则', severity: 'required', instruction: '必须出现', enabled: true, builtin: false },
    { id: 'disabled', name: '停用规则', severity: 'required', instruction: '绝不能出现', enabled: false, builtin: false },
  ])

  const response = await service.audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' })
  strictEqual(response.success, true)
  strictEqual(prompt.includes('必须出现'), true)
  strictEqual(prompt.includes('绝不能出现'), false)
})

test('does not call the AI provider when shared rules cannot be loaded', async () => {
  let called = false
  const service = createOpenAiAuditService(config, async () => {
    called = true
    return new Response('{}', { status: 200 })
  }, async () => { throw new Error('database unavailable') })

  const response = await service.audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' })
  deepStrictEqual(response, { success: false, error: 'Shared rules are unavailable' })
  strictEqual(called, false)
})

test('tests provider connectivity without sending an image or loading audit rules', async () => {
  let body: Record<string, unknown> = {}
  let rulesLoaded = false
  const service = createOpenAiAuditService(config, async (_input, init) => {
    body = JSON.parse(String(init?.body))
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), { status: 200 })
  }, async () => {
    rulesLoaded = true
    return []
  })

  const response = await service.testConnection()

  deepStrictEqual(response, { success: true, data: { apiKeyValid: true, providerReachable: true } })
  strictEqual(rulesLoaded, false)
  strictEqual(JSON.stringify(body).includes('image_url'), false)
  strictEqual(body.max_tokens, 10)
})

test('accepts a connection response with choices but empty content', async () => {
  const service = createOpenAiAuditService(config, async () => (
    new Response(JSON.stringify({ choices: [{ message: { content: '' } }] }), { status: 200 })
  ))

  deepStrictEqual(await service.testConnection(), { success: true, data: { apiKeyValid: true, providerReachable: true } })
})

test('reports when the configured model does not support image_url', async () => {
  const service = createOpenAiAuditService(config, async () => (
    new Response(JSON.stringify({ error: { message: 'This model does not support image' } }), { status: 400 })
  ))

  deepStrictEqual(await service.audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' }), { success: false, error: 'vision_model_required' })
})

test('classifies invalid credentials and quota failures during connection tests', async () => {
  const unauthorized = createOpenAiAuditService(config, async () => new Response('', { status: 401 }))
  const quota = createOpenAiAuditService(config, async () => new Response('', { status: 429 }))

  deepStrictEqual(await unauthorized.testConnection(), { success: false, error: 'authentication_error' })
  deepStrictEqual(await quota.testConnection(), { success: false, error: 'quota_error' })
})

test('classifies malformed provider JSON during connection tests', async () => {
  const service = createOpenAiAuditService(config, async () => new Response('not-json', { status: 200 }))

  deepStrictEqual(await service.testConnection(), { success: false, error: 'parse_error' })
})

test('times out connection tests and audits through AbortController', async () => {
  const waitForAbort = (_input: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('timed out', 'AbortError')), { once: true })
  })
  const service = createOpenAiAuditService(config, waitForAbort, async () => [], 5)

  deepStrictEqual(await service.testConnection(), { success: false, error: 'timeout_error' })
  deepStrictEqual(await service.audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' }), { success: false, error: 'timeout_error' })
})
