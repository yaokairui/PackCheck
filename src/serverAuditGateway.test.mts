import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import {
  createServerAuditGateway,
  createServerRule,
  fetchServerHistory,
  saveServerAuditFeedback,
  fetchServerRules,
  rulesApiUrl,
  SharedRuleApiError,
  updateServerRule,
} from './serverAuditGateway.ts'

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

test('preserves the server audit history id for post-audit feedback', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: true, historyId: 'audit-1', data: { violations: [], suggestions: [] },
  }), { status: 200 })

  try {
    const response = await createServerAuditGateway('https://packcheck.example').audit({ imageBase64: 'aGVsbG8=', mimeType: 'image/png' })
    strictEqual(response.historyId, 'audit-1')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('saves feedback through the existing audit resource', async () => {
  const originalFetch = globalThis.fetch
  let requestUrl = ''
  let requestInit: RequestInit | undefined
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input)
    requestInit = init
    return new Response(JSON.stringify({
      success: true,
      data: { id: 'feedback-1', auditId: 'audit-1', isCorrect: true, errorType: null, comment: '', createdAt: 'x', updatedAt: 'x' },
    }), { status: 200 })
  }

  try {
    const feedback = await saveServerAuditFeedback('audit-1', { isCorrect: true, errorType: null, comment: '' }, 'https://packcheck.example')
    strictEqual(requestUrl, 'https://packcheck.example/api/audits/audit-1/feedback')
    strictEqual(requestInit?.method, 'PUT')
    deepStrictEqual(JSON.parse(String(requestInit?.body)), { isCorrect: true, errorType: null, comment: '' })
    strictEqual(feedback.isCorrect, true)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('encodes history search and status filters in the shared history request', async () => {
  const originalFetch = globalThis.fetch
  let requestUrl = ''
  globalThis.fetch = async input => {
    requestUrl = String(input)
    return new Response(JSON.stringify({
      success: true,
      data: { items: [], total: 0, page: 1, pageSize: 20 },
    }), { status: 200 })
  }

  try {
    await fetchServerHistory('https://packcheck.example', 1, 20, { search: "box %' name", status: 'failed' })
    strictEqual(
      requestUrl,
      'https://packcheck.example/api/audits?page=1&pageSize=20&search=box+%25%27+name&status=failed',
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('loads and mutates shared rules through the server API', async () => {
  const originalFetch = globalThis.fetch
  const requests: Array<{ url: string; method: string; body?: unknown }> = []
  globalThis.fetch = async (input, init) => {
    const request = { url: String(input), method: init?.method || 'GET' } as { url: string; method: string; body?: unknown }
    if (init?.body) request.body = JSON.parse(String(init.body))
    requests.push(request)
    const rule = {
      id: 'custom-rule', name: '过敏原', severity: 'required', instruction: '检查过敏原。',
      enabled: true, builtin: false, version: 2,
      createdAt: '2026-09-08T00:00:00.000Z', updatedAt: '2026-09-08T00:01:00.000Z',
    }
    if (String(input).endsWith('/rules')) {
      return new Response(JSON.stringify({ success: true, data: { items: [rule] } }), { status: 200 })
    }
    return new Response(JSON.stringify({ success: true, data: rule }), { status: 200 })
  }

  try {
    const baseUrl = 'https://packcheck.example'
    const rules = await fetchServerRules(baseUrl)
    await createServerRule({ name: '过敏原', instruction: '检查过敏原。', severity: 'required' }, baseUrl)
    await updateServerRule('custom-rule', { version: 1, enabled: false }, baseUrl)
    strictEqual(rulesApiUrl(baseUrl), 'https://packcheck.example/api/rules')
    deepStrictEqual(requests, [
      { url: 'https://packcheck.example/api/rules', method: 'GET' },
      {
        url: 'https://packcheck.example/api/rules', method: 'POST',
        body: { name: '过敏原', instruction: '检查过敏原。', severity: 'required' },
      },
      {
        url: 'https://packcheck.example/api/rules/custom-rule', method: 'PATCH',
        body: { version: 1, enabled: false },
      },
    ])
    strictEqual(rules[0]?.version, 2)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('surfaces shared-rule version conflicts without hiding the 409 status', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: false,
    error: 'Rule was changed by another user',
  }), { status: 409 })

  try {
    await updateServerRule('custom-rule', { version: 1, enabled: false })
  } catch (error) {
    strictEqual(error instanceof SharedRuleApiError, true)
    strictEqual((error as SharedRuleApiError).status, 409)
    strictEqual(error instanceof Error ? error.message : '', 'Rule was changed by another user')
    return
  } finally {
    globalThis.fetch = originalFetch
  }
  throw new Error('expected a 409 conflict')
})

test('does not contain API-key or localStorage plumbing', async () => {
  const source = await readFile(new URL('./serverAuditGateway.ts', import.meta.url), 'utf8')

  strictEqual(source.includes('apiKey'), false)
  strictEqual(source.includes('localStorage'), false)
  strictEqual(source.includes('Authorization'), false)
})
