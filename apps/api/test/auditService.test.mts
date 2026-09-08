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
