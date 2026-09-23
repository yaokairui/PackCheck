import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { AUDIT_REQUEST_TIMEOUT_MS, CONNECTION_TEST_TIMEOUT_MS, MAX_PROVIDER_IMAGE_BYTES, createOpenAiAuditService, type AiConfig, type AuditReviewInput } from '../src/auditService.ts'

const config: AiConfig = {
  baseUrl: 'https://provider.example/v1',
  model: 'vision-model',
  apiKey: 'server-secret',
  customInstructions: '额外检查过敏原。',
}

const reviewInput: AuditReviewInput = {
  auditMode: 'document', salesChannel: 'unspecified',
  extractions: [{ source: 'front.png', role: 'reference', fields: { productName: { status: 'not_found' }, specification: { status: 'not_found' }, shelfLife: { status: 'not_found' }, batchCode: { status: 'not_found' }, barcodeText: { status: 'not_found' } }, fullText: '', unreadableAreas: [] }],
}

function stageBService(result: unknown, log: (event: string, details: Record<string, unknown>) => void = () => {}) {
  return createOpenAiAuditService(config, async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify(result) } }],
  }), { status: 200 }), undefined, undefined, log)
}

test('accepts a complete structured Stage B review', async () => {
  const service = stageBService({
    coreChecksComplete: true,
    checks: [{ category: 'wording_suggestion', severity: 'suggestion', verificationStatus: 'confirmed', issue: '文案可进一步优化', suggestion: '使用更准确的描述' }],
    summary: '核心检查完成',
  })
  const result = await service.reviewAuditExtractions(reviewInput)
  strictEqual(result.overallStatus, 'passed')
  strictEqual(result.checks?.[0]?.issue, '文案可进一步优化')
})

test('rejects invalid Stage B fields and reports safe field-path diagnostics', async () => {
  const cases = [
    { name: 'missing field', check: { category: 'unreadable', verificationStatus: 'needs_review', issue: 'private audit text' }, expected: { path: 'checks[0].severity', code: 'missing_required_field' } },
    { name: 'wrong type', check: { category: 'unreadable', severity: 42, verificationStatus: 'needs_review', issue: 'private audit text' }, expected: { path: 'checks[0].severity', code: 'invalid_type', expectedType: 'string', actualType: 'number' } },
    { name: 'invalid enum', check: { category: 'unreadable', severity: 'review', verificationStatus: 'uncertain', issue: 'private audit text' }, expected: { path: 'checks[0].verificationStatus', code: 'invalid_enum', allowedValues: ['confirmed', 'needs_review'], actualEnum: 'uncertain' } },
    { name: 'unknown field', check: { category: 'unreadable', severity: 'review', verificationStatus: 'needs_review', issue: 'private audit text', unexpectedField: 'passed' }, expected: { path: 'checks[0].unexpectedField', code: 'unknown_field' } },
  ]
  for (const item of cases) {
    const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
    const service = stageBService({ coreChecksComplete: true, checks: [item.check] }, (event, details) => diagnostics.push({ event, details }))
    await rejects(service.reviewAuditExtractions(reviewInput), /audit_result_parse_error/)
    const failure = diagnostics.find(entry => entry.event === 'audit_review_parse_failure')
    const validationErrors = failure?.details.validationErrors as Array<Record<string, unknown>> | undefined
    deepStrictEqual(validationErrors?.[0], item.expected, item.name)
    strictEqual(JSON.stringify(diagnostics).includes('private audit text'), false)
  }
})

test('rejects an unknown check category and logs only its safe enum token', async () => {
  const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
  const service = stageBService({ coreChecksComplete: true, checks: [{ category: 'product_comparison', severity: 'blocking', verificationStatus: 'confirmed', issue: 'private audit text' }] }, (event, details) => diagnostics.push({ event, details }))
  await rejects(service.reviewAuditExtractions(reviewInput), /audit_result_parse_error/)
  const failure = diagnostics.find(entry => entry.event === 'audit_review_parse_failure')
  const validationErrors = failure?.details.validationErrors as Array<Record<string, unknown>> | undefined
  deepStrictEqual(validationErrors?.[0], {
    path: 'checks[0].category',
    code: 'invalid_enum',
    allowedValues: ['field_mismatch', 'compliance_risk', 'missing_information', 'unreadable', 'wording_suggestion'],
    actualEnum: 'product_comparison',
  })
  strictEqual(JSON.stringify(diagnostics).includes('private audit text'), false)
})

test('Stage B prompt includes a complete JSON contract and forbids markdown or extra prose', async () => {
  let prompt = ''
  const service = createOpenAiAuditService(config, async (_input, init) => {
    const body = JSON.parse(String(init?.body))
    prompt = body.messages[0].content
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ coreChecksComplete: true, checks: [] }) } }] }), { status: 200 })
  })
  await service.reviewAuditExtractions(reviewInput)
  for (const required of ['"coreChecksComplete": true', '"checks": []', '"category"', '"severity"', '"verificationStatus"', '"issue"', 'field_mismatch', 'compliance_risk', 'missing_information', 'unreadable', 'wording_suggestion', 'blocking', 'review', 'suggestion', 'confirmed', 'needs_review', 'category 必须逐字使用上述 5 个英文枚举值之一', '严禁自行创造、翻译、复数化或替换 category', 'field_mismatch=审核依据与包装之间', 'compliance_risk=包装内容存在合规风险', 'missing_information=包装确实缺少应有信息', 'unreadable=图片中疑似有相关内容但无法可靠读取', 'wording_suggestion=不阻断的文案优化', '禁止 Markdown', '禁止输出额外解释文本']) {
    strictEqual(prompt.includes(required), true, `prompt must include ${required}`)
  }
})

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

  const response = await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' })

  strictEqual(response.success, true)
  strictEqual((response.data as { violations: unknown[] }).violations.length, 1)
  strictEqual((response.data as { suggestions: unknown[] }).suggestions.length, 0)
  strictEqual(requestUrl, 'https://provider.example/v1/chat/completions')
  strictEqual(requestInit?.headers && (requestInit.headers as Record<string, string>).Authorization, 'Bearer server-secret')
  const body = JSON.parse(String(requestInit?.body))
  strictEqual(body.model, 'vision-model')
  strictEqual(body.max_tokens, 16_000)
  strictEqual(body.messages[0].content[0].text.includes('额外检查过敏原。'), true)
  strictEqual(body.messages[0].content[1].image_url.url, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC')
})

test('ignores a provider-supplied score and scores an incomplete empty result on the server', async () => {
  const service = createOpenAiAuditService(config, async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ score: 100, checks: [], coreChecksComplete: false, summary: '检查未完成' }) } }],
  }), { status: 200 }))
  const result = await service.reviewAuditExtractions({
    auditMode: 'document', salesChannel: 'unspecified',
    extractions: [{ source: 'front.png', role: 'reference', fields: { productName: { status: 'not_found' }, specification: { status: 'not_found' }, shelfLife: { status: 'not_found' }, batchCode: { status: 'not_found' }, barcodeText: { status: 'not_found' } }, fullText: '', unreadableAreas: [] }],
  })
  strictEqual(result.overallStatus, 'needs_review')
  strictEqual(result.coreChecksComplete, false)
  strictEqual(result.score?.score, 79)
  strictEqual(result.score?.rawScore, 100)
})

test('logs only image size metadata before sending a small image to the provider', async () => {
  const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
  const service = createOpenAiAuditService(config, async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ violations: [], suggestions: [] }) } }],
  }), { status: 200 }), undefined, 30_000, (event, details) => diagnostics.push({ event, details }))

  const response = await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' })

  strictEqual(response.success, true)
  deepStrictEqual(diagnostics.filter(item => item.event === 'audit_image_payload'), [{
    event: 'audit_image_payload',
    details: {
      category: 'image_payload',
      estimatedBytes: 93,
      base64Length: 124,
      mimeType: 'image/png',
    },
  }])
})

test('allows images at or below 30 MiB and rejects larger images before provider invocation', async () => {
  const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
  let providerCalls = 0
  const service = createOpenAiAuditService(config, async () => {
    providerCalls += 1
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ violations: [], suggestions: [] }) } }] }), { status: 200 })
  }, undefined, 30_000, (event, details) => diagnostics.push({ event, details }), undefined, async (base64, mimeType) => ({
    base64,
    mimeType: mimeType as 'image/png',
    originalWidth: 1,
    originalHeight: 1,
    width: 1,
    height: 1,
    originalBytes: 1,
    normalizedBytes: 1,
    resized: false,
  }))

  const atLimit = 'A'.repeat(Math.ceil(MAX_PROVIDER_IMAGE_BYTES / 3) * 4)
  const belowLimit = atLimit.slice(0, -4)
  strictEqual((await service.audit({ imageBase64: belowLimit, mimeType: 'image/jpeg' })).success, true)
  strictEqual((await service.audit({ imageBase64: atLimit, mimeType: 'image/jpeg' })).success, true)
  deepStrictEqual(await service.audit({ imageBase64: `${atLimit}AAAA`, mimeType: 'image/jpeg' }), { success: false, error: 'image_payload_too_large' })
  strictEqual(providerCalls, 2)
  strictEqual(JSON.stringify(diagnostics).includes('data:image'), false)
  strictEqual(JSON.stringify(diagnostics).includes('A'.repeat(128)), false)
})

test('sends normalized image data to the provider when resizing is required', async () => {
  let requestBody: Record<string, any> | undefined
  const service = createOpenAiAuditService(config, async (_input, init) => {
    requestBody = JSON.parse(String(init?.body))
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ violations: [], suggestions: [] }) } }] }), { status: 200 })
  }, undefined, 30_000, undefined, undefined, async () => ({
    base64: 'bmV3LWltYWdl',
    mimeType: 'image/png',
    originalWidth: 11_418,
    originalHeight: 6_399,
    width: 7_680,
    height: 4_303,
    originalBytes: 9,
    normalizedBytes: 8,
    resized: true,
  }))

  strictEqual((await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' })).success, true)
  strictEqual(requestBody?.messages[0].content[1].image_url.url, 'data:image/png;base64,bmV3LWltYWdl')
})

test('returns a safe error when the provider rejects the request', async () => {
  const service = createOpenAiAuditService(config, async () => (
    new Response('provider body containing server-secret', { status: 503 })
  ))

  const response = await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' })

  deepStrictEqual(response, { success: false, error: 'AI provider request failed (503)' })
})

test('logs a bounded redacted diagnostic when a provider rejects an image request', async () => {
  const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
  const service = createOpenAiAuditService(config, async () => (
    new Response(JSON.stringify({ error: { message: 'Authorization: Bearer sk_provider-secret server-secret data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC' } }), { status: 400 })
  ), undefined, 30_000, (event, details) => diagnostics.push({ event, details }))

  const response = await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' })

  deepStrictEqual(response, { success: false, error: 'AI provider request failed (400)' })
  deepStrictEqual(diagnostics.filter(item => item.event === 'provider_failure'), [{
    event: 'provider_failure',
    details: {
      status: 400,
      category: 'request_error',
      responsePreview: '{"error":{"message":"Authorization: Bearer [redacted] [redacted] [redacted data URL]"}}',
    },
  }])
})

test('logs classified diagnostics for authentication and quota provider responses', async () => {
  const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
  const logger = (event: string, details: Record<string, unknown>) => diagnostics.push({ event, details })
  const unauthorized = createOpenAiAuditService(config, async () => new Response('invalid key', { status: 401 }), undefined, 30_000, logger)
  const forbidden = createOpenAiAuditService(config, async () => new Response('forbidden', { status: 403 }), undefined, 30_000, logger)
  const limited = createOpenAiAuditService(config, async () => new Response('rate limit', { status: 429 }), undefined, 30_000, logger)

  deepStrictEqual(await unauthorized.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' }), { success: false, error: 'authentication_error' })
  deepStrictEqual(await forbidden.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' }), { success: false, error: 'authentication_error' })
  deepStrictEqual(await limited.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' }), { success: false, error: 'quota_error' })
  const providerDiagnostics = diagnostics.filter(item => item.event === 'provider_failure')
  deepStrictEqual(providerDiagnostics.map(item => item.details.category), ['authentication_error', 'authentication_error', 'quota_error'])
  deepStrictEqual(providerDiagnostics.map(item => item.details.status), [401, 403, 429])
})

test('bounds a provider error preview to a short diagnostic', async () => {
  const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
  const service = createOpenAiAuditService(config, async () => new Response('x'.repeat(1_000), { status: 503 }), undefined, 30_000, (event, details) => diagnostics.push({ event, details }))

  await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' })

  const preview = diagnostics.find(item => item.event === 'provider_failure')?.details.responsePreview
  if (typeof preview !== 'string') throw new Error('Expected a provider error preview')
  strictEqual(preview.length <= 500, true)
})

test('returns a safe error when the provider response is malformed', async () => {
  const service = createOpenAiAuditService(config, async () => (
    new Response(JSON.stringify({ choices: [] }), { status: 200 })
  ))

  const response = await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' })

  deepStrictEqual(response, { success: false, error: 'AI provider response was malformed' })
})

test('classifies invalid provider JSON as a parse error', async () => {
  const service = createOpenAiAuditService(config, async () => new Response('not-json', { status: 200 }))

  deepStrictEqual(await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' }), { success: false, error: 'parse_error' })
})

test('logs safe metadata when a successful provider response is not JSON', async () => {
  const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
  const unsafeBody = 'reasoning_content: private-thought data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC Authorization: Bearer sk-provider-secret server-secret'
  const service = createOpenAiAuditService(config, async () => new Response(unsafeBody, {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'content-length': String(unsafeBody.length),
      'x-request-id': 'provider-request-1',
    },
  }), undefined, 30_000, (event, details) => diagnostics.push({ event, details }))

  deepStrictEqual(await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' }), { success: false, error: 'parse_error' })

  const diagnostic = diagnostics.find(item => item.event === 'audit_result_parse_failure')
  deepStrictEqual(diagnostic?.details.status, 200)
  deepStrictEqual(diagnostic?.details.responseContentType, 'text/plain; charset=utf-8')
  deepStrictEqual(diagnostic?.details.responseContentLength, String(unsafeBody.length))
  deepStrictEqual(diagnostic?.details.providerRequestId, 'provider-request-1')
  deepStrictEqual(diagnostic?.details.parseStage, 'provider_response_json')
  strictEqual(typeof diagnostic?.details.errorName, 'string')
  const serialized = JSON.stringify(diagnostic)
  strictEqual(serialized.includes('private-thought'), false)
  strictEqual(serialized.includes('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC'), false)
  strictEqual(serialized.includes('sk-provider-secret'), false)
  strictEqual(serialized.includes('server-secret'), false)
})

test('preserves readable non-JSON provider content for the UI', async () => {
  const service = createOpenAiAuditService(config, async () => (
    new Response(JSON.stringify({
      choices: [{ message: { content: '建议补充适用人群说明。' } }],
    }), { status: 200 })
  ))

  const response = await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' })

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

  const response = await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' })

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
    await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' }),
    { success: false, error: 'output_truncated' },
  )
})

test('does not expose reasoning content when a successful provider response has no final content', async () => {
  const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
  const service = createOpenAiAuditService(config, async () => (
    new Response(JSON.stringify({
      choices: [{ message: { content: '', reasoning_content: 'private chain of thought' }, finish_reason: 'stop' }],
    }), { status: 200 })
  ), undefined, 30_000, (event, details) => diagnostics.push({ event, details }))

  deepStrictEqual(
    await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' }),
    { success: false, error: 'AI provider response was malformed' },
  )
  deepStrictEqual(diagnostics.filter(item => item.event === 'abnormal_provider_content'), [{
    event: 'abnormal_provider_content',
    details: {
      status: 200,
      choicesLength: 1,
      contentType: 'string',
      contentLength: 0,
      finishReason: 'stop',
      hasReasoningContent: true,
    },
  }])
})

test('emits bounded safe diagnostics for abnormal provider content', async () => {
  const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
  const service = createOpenAiAuditService(config, async () => (
    new Response(JSON.stringify({
      choices: [{ message: { content: [{ type: 'image_url', image_url: { url: 'omitted' } }] }, finish_reason: 'stop' }],
      padding: 'x'.repeat(10_000),
    }), { status: 200 })
  ), undefined, 30_000, (event, details) => diagnostics.push({ event, details }))

  await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' })

  const serialized = JSON.stringify(diagnostics)
  strictEqual(diagnostics.some(item => item.details.status === 200), true)
  strictEqual(diagnostics.some(item => item.details.choicesLength === 1), true)
  strictEqual(diagnostics.some(item => item.details.contentType === 'array'), true)
  strictEqual(diagnostics.some(item => item.details.finishReason === 'stop'), true)
  strictEqual(serialized.includes('server-secret'), false)
  strictEqual(serialized.includes('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC'), false)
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

  const response = await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' })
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

  const response = await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' })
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

  deepStrictEqual(await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' }), { success: false, error: 'vision_model_required' })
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
  const service = createOpenAiAuditService(config, waitForAbort, async () => [], 5, undefined, 5)

  deepStrictEqual(await service.testConnection(), { success: false, error: 'timeout_error' })
  deepStrictEqual(await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' }), { success: false, error: 'timeout_error' })
})

test('uses a longer timeout for audits than connection tests', () => {
  strictEqual(CONNECTION_TEST_TIMEOUT_MS, 30_000)
  strictEqual(AUDIT_REQUEST_TIMEOUT_MS, 120_000)
})

test('classifies an abort while reading a successful audit response as a timeout', async () => {
  const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
  const service = createOpenAiAuditService(config, async (_input, init) => {
    const response = new Response('{}', { status: 200 })
    Object.defineProperty(response, 'json', {
      value: () => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('body read timed out', 'AbortError')), { once: true })
      }),
    })
    return response
  }, async () => [], 30_000, (event, details) => diagnostics.push({ event, details }), 5)

  deepStrictEqual(await service.audit({ imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwUE8CAK6yX6E3ZoDjAAAAAElFTkSuQmCC', mimeType: 'image/png' }), { success: false, error: 'timeout_error' })
  deepStrictEqual(diagnostics.find(item => item.event === 'audit_result_parse_failure')?.details.category, 'timeout_error')
})
