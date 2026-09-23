import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { resolveServerAssetUrl } from './serverAuditGateway.ts'

import {
  createServerAuditGateway,
  createServerRule,
  fetchServerHistory,
  saveServerAuditFeedback,
  fetchServerRules,
  rulesApiUrl,
  SharedRuleApiError,
  updateServerRule,
  fetchServerTaskHistory,
  fetchServerTaskHistoryItem,
} from './serverAuditGateway.ts'

test('loads task history with encoded filters and preserves task detail', async () => {
  const originalFetch = globalThis.fetch; const urls: string[] = []
  globalThis.fetch = async input => { urls.push(String(input)); return new Response(JSON.stringify({ success: true, data: String(input).includes('batch%2F1') ? { batchId: 'batch/1', status: 'completed', reviewStatus: 'blocked', salesChannel: 'online', fileCount: 1, createdAt: 'x', result: { checks: [] }, items: [{ id: 'item', batchId: 'batch/1', originalFilename: 'x.png', mediaType: 'image/png', fileSize: 1, status: 'completed', extraction: { fields: {} }, createdAt: 'x' }] } : { items: [], total: 0, page: 1, pageSize: 20 } })) }
  try { await fetchServerTaskHistory('https://packcheck.example', 1, 20, { search: '产品 A / 客户%', status: 'processing' }); const detail = await fetchServerTaskHistoryItem('batch/1', 'https://packcheck.example'); strictEqual(urls[0]?.includes('/api/audit-tasks?page=1&pageSize=20&search=%E4%BA%A7%E5%93%81+A+%2F+%E5%AE%A2%E6%88%B7%25&status=processing'), true); strictEqual(urls[1], 'https://packcheck.example/api/audit-tasks/batch%2F1'); strictEqual(detail.reviewStatus, 'blocked'); strictEqual(detail.items[0]?.extraction !== undefined, true) } finally { globalThis.fetch = originalFetch }
})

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

test('posts the complete task audit contract and preserves batch response fields', async () => {
  const originalFetch = globalThis.fetch; let requestInit: RequestInit | undefined
  globalThis.fetch = async (_input, init) => { requestInit = init; return new Response(JSON.stringify({ success: true, batchId: 'batch-1', historyId: 'batch-1', data: { overallStatus: 'passed', coreChecksComplete: true, checks: [] } })) }
  try { const response = await createServerAuditGateway('https://packcheck.example').auditTask!({ auditMode: 'comparison', productName: '产品', customerName: '客户', salesChannel: 'online', referenceFiles: [{ imageBase64: 'aA==', mimeType: 'image/png', originalFilename: 'reference.png' }], packageFiles: [{ imageBase64: 'Yg==', mimeType: 'image/png', originalFilename: 'package.png' }] }); const body = JSON.parse(String(requestInit?.body)); strictEqual(requestInit?.method, 'POST'); strictEqual(body.auditMode, 'comparison'); strictEqual(body.productName, '产品'); strictEqual(body.customerName, '客户'); strictEqual(body.salesChannel, 'online'); strictEqual(body.referenceFiles.length, 1); strictEqual(body.packageFiles.length, 1); strictEqual(response.batchId, 'batch-1'); strictEqual(response.historyId, 'batch-1'); strictEqual((response.data as { overallStatus: string }).overallStatus, 'passed') } finally { globalThis.fetch = originalFetch }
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
test('resolves server asset URLs for same-origin and absolute API deployments', () => {
  strictEqual(resolveServerAssetUrl('/api/audit-tasks/b/items/i/thumbnail', ''), '/api/audit-tasks/b/items/i/thumbnail')
  strictEqual(resolveServerAssetUrl('/api/audit-tasks/b/items/i/thumbnail', '/api'), '/api/audit-tasks/b/items/i/thumbnail')
  strictEqual(resolveServerAssetUrl('/api/audit-tasks/b/items/i/thumbnail', 'https://server.example.com'), 'https://server.example.com/api/audit-tasks/b/items/i/thumbnail')
  strictEqual(resolveServerAssetUrl('https://cdn.example.com/image.jpg', '/api'), 'https://cdn.example.com/image.jpg')
})
