import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import { createOpenAiAuditService } from '../src/auditService.ts'
import type { AuditExtraction } from '../src/auditExtraction.ts'

const extraction = (role: 'reference' | 'package' = 'reference'): AuditExtraction => ({ source: `${role}.png`, role, fields: { productName: { status: 'found', value: '冷敷贴' }, specification: { status: 'found', value: 'x' }, shelfLife: { status: 'found', value: 'x' }, batchCode: { status: 'found', value: 'x' }, barcodeText: { status: 'found', value: 'x' } }, fullText: '冷敷贴', unreadableAreas: [] })
function service(body: unknown, rules = [{ id: 'on', name: 'enabled', instruction: 'check', severity: 'required' as const, enabled: true, builtin: true }, { id: 'off', name: 'disabled', instruction: 'ignore', severity: 'required' as const, enabled: false, builtin: true }]) {
  return createOpenAiAuditService({ baseUrl: 'https://provider.test', model: 'vision', apiKey: 'key', customInstructions: '' }, async (_url, init) => { const text = String(init?.body); strictEqual(text.includes('enabled'), true); strictEqual(text.includes('ignore'), false); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(body) } }] })) }, async () => rules)
}
const input = { auditMode: 'comparison' as const, salesChannel: 'online' as const, extractions: [extraction('reference'), extraction('package')] }

test('Stage B clean result is passed and rules are filtered', async () => { const result = await service({ coreChecksComplete: true, checks: [], summary: '内容一致' }).reviewAuditExtractions(input); strictEqual(result.overallStatus, 'passed') })
test('Stage B recomputes blocking and incomplete statuses', async () => { const blocking = await service({ overallStatus: 'passed', coreChecksComplete: true, checks: [{ category: 'field_mismatch', field: 'productName', severity: 'blocking', verificationStatus: 'confirmed', issue: '不同' }] }).reviewAuditExtractions(input); strictEqual(blocking.overallStatus, 'blocked'); const incomplete = await service({ coreChecksComplete: false, checks: [] }).reviewAuditExtractions(input); strictEqual(incomplete.overallStatus, 'needs_review') })
test('Stage B strictly rejects missing protocol fields', async () => { await rejects(service({ checks: [] }).reviewAuditExtractions(input), /audit_result_parse_error/); await rejects(service({ coreChecksComplete: true }).reviewAuditExtractions(input), /audit_result_parse_error/) })
test('Stage B adds unreadable checks without duplicates', async () => { const extractionWithUnreadable: AuditExtraction = { ...extraction('reference'), fields: { ...extraction('reference').fields, shelfLife: { status: 'unreadable' } } }; const result = await service({ coreChecksComplete: true, checks: [{ category: 'unreadable', field: 'shelfLife', source: 'reference.png', severity: 'review', verificationStatus: 'needs_review', issue: '人工确认', unreadable: true }] }).reviewAuditExtractions({ ...input, extractions: [extractionWithUnreadable, extraction('package')] }); strictEqual(result.checks?.filter(check => check.category === 'unreadable').length, 1); strictEqual(result.overallStatus, 'needs_review') })

test('Stage B sends configured thinking only and parses message content apart from reasoning', async () => {
  const bodies: Array<Record<string, unknown>> = []
  const review = (thinkingMode?: 'disabled' | 'enabled') => createOpenAiAuditService({ baseUrl: 'https://provider.test', model: 'vision', apiKey: 'key', customInstructions: '', thinkingMode }, async (_url, init) => {
    bodies.push(JSON.parse(String(init?.body)))
    return new Response(JSON.stringify({ choices: [{ message: { reasoning_content: 'private reasoning', content: JSON.stringify({ coreChecksComplete: true, checks: [], summary: '一致' }) }, finish_reason: 'stop' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
  }).reviewAuditExtractions(input)

  strictEqual((await review()).summary, '一致')
  await review('disabled'); await review('enabled')
  deepStrictEqual(bodies.map(body => body.thinking), [undefined, { type: 'disabled' }, { type: 'enabled' }])
})

test('Stage B fails closed with distinct truncated and empty response errors', async () => {
  const review = (content: string, finishReason: string) => createOpenAiAuditService({ baseUrl: 'https://provider.test', model: 'vision', apiKey: 'key', customInstructions: '' }, async () => new Response(JSON.stringify({ choices: [{ message: { content, reasoning_content: 'not audit JSON' }, finish_reason: finishReason }] }), { status: 200, headers: { 'content-type': 'application/json' } })).reviewAuditExtractions(input)
  await rejects(review('{"checks": [', 'length'), /provider_output_truncated/)
  await rejects(review('', 'stop'), /empty_content/)
})
