import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import { createOpenAiAuditService } from '../src/auditService.ts'

const extraction = JSON.stringify({ fields: { productName: { status: 'found', value: '冷敷贴' }, specification: { status: 'not_found' }, shelfLife: { status: 'unreadable' }, batchCode: { status: 'not_found' }, barcodeText: { status: 'not_found' } }, fullText: '冷敷贴', unreadableAreas: [] })
const service = (content: unknown, status = 200, decoder = { decode: async () => [] as Array<{ text: string; format: string }> }) => createOpenAiAuditService({ baseUrl: 'https://provider.test', model: 'vision', apiKey: 'secret', customInstructions: '' }, async (_url, init) => { strictEqual((init?.headers as Record<string, string>).Authorization, 'Bearer secret'); const body = JSON.parse(String(init?.body)); strictEqual(body.max_tokens < 16000, true); strictEqual(body.messages[0].content[0].text.includes('每个 field 的值必须是 object'), true); return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status, headers: { 'content-type': 'application/json' } }) }, undefined, undefined, undefined, undefined, async (base64) => ({ base64, mimeType: 'image/png', originalBytes: 1, normalizedBytes: 1, originalWidth: 1, originalHeight: 1, width: 1, height: 1, resized: false }), decoder)

test('Stage A provider parses extraction and owns source/role', async () => {
  const result = await service(extraction).extractAuditImage({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'actual.png', role: 'package' })
  strictEqual(result.source, 'actual.png'); strictEqual(result.role, 'package'); strictEqual(result.fields.productName.value, '冷敷贴'); strictEqual(result.fields.shelfLife.status, 'unreadable')
})

test('Stage A provider rejects malformed extraction and provider failures safely', async () => {
  await rejects(service('{bad').extractAuditImage({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'x.png', role: 'reference' }), /extraction_parse_error/)
  await rejects(service('failure', 500).extractAuditImage({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'x.png', role: 'reference' }), /request_error/)
})

test('Stage A provider accepts fenced JSON and preserves not_found', async () => {
  const result = await service('```json\n' + extraction + '\n```').extractAuditImage({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'x.png', role: 'reference' })
  deepStrictEqual(result.fields.specification, { status: 'not_found' })
})

test('Stage A reference rejects a conflicting deterministic barcode', async () => {
  const vlm = JSON.stringify({ fields: { productName: { status: 'found', value: '冷敷贴' }, specification: { status: 'not_found' }, shelfLife: { status: 'not_found' }, batchCode: { status: 'not_found' }, barcodeText: { status: 'found', value: 'wrong' } }, fullText: '', unreadableAreas: [] })
  const result = await service(vlm, 200, { decode: async () => [{ text: '4006381333931', format: 'EAN_13' }] }).extractAuditImage({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'x.png', role: 'reference' })
  deepStrictEqual(result.fields.barcodeText, { status: 'unreadable' })
})

test('Stage A decoder failure fails closed without losing other fields', async () => {
  const vlm = JSON.stringify({ fields: { productName: { status: 'found', value: '冷敷贴' }, specification: { status: 'not_found' }, shelfLife: { status: 'not_found' }, batchCode: { status: 'not_found' }, barcodeText: { status: 'found', value: 'hallucinated' } }, fullText: '', unreadableAreas: [] })
  const result = await service(vlm, 200, { decode: async () => { throw new Error('wasm_failure') } }).extractAuditImage({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'x.png', role: 'reference' })
  deepStrictEqual(result.fields.barcodeText, { status: 'unreadable' })
  strictEqual(result.fields.productName.value, '冷敷贴')
})

test('Stage A decoder failure preserves a VLM not_found barcode', async () => {
  const result = await service(extraction, 200, { decode: async () => { throw new Error('wasm_failure') } }).extractAuditImage({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'x.png', role: 'reference' })
  deepStrictEqual(result.fields.barcodeText, { status: 'not_found' })
  strictEqual(result.fields.productName.value, '冷敷贴')
})

test('Stage A uses a reasoning-safe completion budget and parses only message content', async () => {
  const audit = createOpenAiAuditService({ baseUrl: 'https://provider.test', model: 'vision', apiKey: 'secret', customInstructions: '' }, async (_url, init) => {
    strictEqual(JSON.parse(String(init?.body)).max_tokens, 4096)
    return new Response(JSON.stringify({ choices: [{ message: { reasoning_content: 'internal reasoning', content: extraction }, finish_reason: 'stop' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
  }, undefined, undefined, undefined, undefined, async (base64) => ({ base64, mimeType: 'image/png', originalBytes: 1, normalizedBytes: 1, originalWidth: 1, originalHeight: 1, width: 1, height: 1, resized: false }))

  const result = await audit.extractAuditImage({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'x.png', role: 'reference' })
  strictEqual(result.fullText, '冷敷贴')
})

test('Stage A fails closed when provider output is truncated', async () => {
  const createTruncatedService = (content: string, reasoningContent?: string) => createOpenAiAuditService({ baseUrl: 'https://provider.test', model: 'vision', apiKey: 'secret', customInstructions: '' }, async () => new Response(JSON.stringify({ choices: [{ message: { content, ...(reasoningContent ? { reasoning_content: reasoningContent } : {}) }, finish_reason: 'length' }] }), { status: 200, headers: { 'content-type': 'application/json' } }), undefined, undefined, undefined, undefined, async (base64) => ({ base64, mimeType: 'image/png', originalBytes: 1, normalizedBytes: 1, originalWidth: 1, originalHeight: 1, width: 1, height: 1, resized: false }))

  await rejects(createTruncatedService('{"fields": {').extractAuditImage({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'x.png', role: 'reference' }), /provider_output_truncated/)
  await rejects(createTruncatedService('', 'internal reasoning only').extractAuditImage({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'x.png', role: 'reference' }), /provider_output_truncated/)
})

test('Stage A parse diagnostics report field shapes without field values', async () => {
  const diagnostics: Array<{ event: string; details: Record<string, unknown> }> = []
  const audit = createOpenAiAuditService({ baseUrl: 'https://provider.test', model: 'vision', apiKey: 'secret', customInstructions: '' }, async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ fields: { productName: { status: 'found' }, specification: 'private package text' }, fullText: '', unreadableAreas: [] }) }, finish_reason: 'stop' }] }), { status: 200, headers: { 'content-type': 'application/json' } }), undefined, undefined, (event, details) => diagnostics.push({ event, details }), undefined, async (base64) => ({ base64, mimeType: 'image/png', originalBytes: 1, normalizedBytes: 1, originalWidth: 1, originalHeight: 1, width: 1, height: 1, resized: false }))

  await rejects(audit.extractAuditImage({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'x.png', role: 'reference' }), /extraction_fields_error/)
  const diagnostic = diagnostics.find(item => item.event === 'audit_extraction_parse_failure')
  deepStrictEqual(diagnostic?.details.fieldTypes, { productName: 'object', specification: 'string', shelfLife: 'missing', batchCode: 'missing', barcodeText: 'missing' })
  strictEqual(JSON.stringify(diagnostic?.details).includes('private package text'), false)
})

test('Stage A sends thinking only when the server configuration explicitly enables it', async () => {
  const requestBodies: unknown[] = []
  const makeService = (thinkingMode?: 'disabled' | 'enabled') => createOpenAiAuditService({ baseUrl: 'https://provider.test', model: 'vision', apiKey: 'secret', customInstructions: '', thinkingMode }, async (_url, init) => {
    requestBodies.push(JSON.parse(String(init?.body)))
    return new Response(JSON.stringify({ choices: [{ message: { content: extraction }, finish_reason: 'stop' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
  }, undefined, undefined, undefined, undefined, async (base64) => ({ base64, mimeType: 'image/png', originalBytes: 1, normalizedBytes: 1, originalWidth: 1, originalHeight: 1, width: 1, height: 1, resized: false }))

  for (const thinkingMode of [undefined, 'disabled', 'enabled'] as const) await makeService(thinkingMode).extractAuditImage({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'x.png', role: 'reference' })
  deepStrictEqual(requestBodies.map(body => (body as { thinking?: unknown }).thinking), [undefined, { type: 'disabled' }, { type: 'enabled' }])
})
