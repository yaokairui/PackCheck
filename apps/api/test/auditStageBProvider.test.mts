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

test('Stage B deterministically adds a confirmed blocking barcode mismatch', async () => {
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, barcodeText: { status: 'found', value: '694229363260' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, barcodeText: { status: 'found', value: '6942293632602' } } },
  ] })
  const mismatch = result.checks?.find(check => check.category === 'field_mismatch' && check.field === 'barcodeText')
  deepStrictEqual(mismatch, { category: 'field_mismatch', field: 'barcodeText', severity: 'blocking', verificationStatus: 'confirmed', expected: '694229363260', actual: '6942293632602', issue: '包装条码与审核依据不一致', suggestion: '请核对并修改，使包装条码与审核依据一致' })
})

test('Stage B does not duplicate an equivalent provider barcode mismatch', async () => {
  const mismatch = { category: 'field_mismatch' as const, field: 'barcodeText' as const, severity: 'blocking' as const, verificationStatus: 'confirmed' as const, expected: '694229363260', actual: '6942293632602', issue: '包装条码与审核依据不一致' }
  const result = await service({ coreChecksComplete: true, checks: [mismatch] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, barcodeText: { status: 'found', value: '694229363260' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, barcodeText: { status: 'found', value: '6942293632602' } } },
  ] })
  strictEqual(result.checks?.filter(check => check.category === 'field_mismatch' && check.field === 'barcodeText').length, 1)
})

test('Stage B removes provider-guessed barcode mismatch when package barcode is unreadable', async () => {
  const guessed = { category: 'field_mismatch' as const, field: 'barcodeText' as const, severity: 'blocking' as const, verificationStatus: 'confirmed' as const, expected: '694229363260', actual: '6972333513050', issue: '不同' }
  const result = await service({ coreChecksComplete: true, checks: [guessed] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, barcodeText: { status: 'found', value: '694229363260' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, barcodeText: { status: 'unreadable' } } },
  ] })
  strictEqual(result.checks?.some(check => check.field === 'barcodeText' && JSON.stringify(check).includes('6972333513050')), false)
  strictEqual(result.checks?.some(check => check.category === 'unreadable' && check.field === 'barcodeText'), true)
})

test('Stage B replaces provider barcode mismatch with structured barcode values', async () => {
  const guessed = { category: 'field_mismatch' as const, field: 'barcodeText' as const, severity: 'blocking' as const, verificationStatus: 'confirmed' as const, expected: 'wrong', actual: '6972333513050', issue: '不同' }
  const result = await service({ coreChecksComplete: true, checks: [guessed] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, barcodeText: { status: 'found', value: '694229363260' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, barcodeText: { status: 'found', value: '6942293632602' } } },
  ] })
  const mismatches = result.checks?.filter(check => check.category === 'field_mismatch' && check.field === 'barcodeText')
  deepStrictEqual(mismatches, [{ category: 'field_mismatch', field: 'barcodeText', severity: 'blocking', verificationStatus: 'confirmed', expected: '694229363260', actual: '6942293632602', issue: '包装条码与审核依据不一致', suggestion: '请核对并修改，使包装条码与审核依据一致' }])
})

for (const status of ['not_found', 'unreadable'] as const) test(`Stage B does not silently accept package barcode ${status}`, async () => {
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, barcodeText: { status: 'found', value: '694229363260' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, barcodeText: { status } } },
  ] })
  const checks = result.checks?.filter(check => check.category === 'unreadable' && check.field === 'barcodeText')
  deepStrictEqual(checks, [{ category: 'unreadable', field: 'barcodeText', severity: 'review', verificationStatus: 'needs_review', expected: '694229363260', issue: '实际包装条码未能可靠确认，请人工核对', unreadable: true }])
})

test('Stage B does not duplicate the structured package barcode unreadable check', async () => {
  const check = { category: 'unreadable' as const, field: 'barcodeText' as const, severity: 'review' as const, verificationStatus: 'needs_review' as const, expected: '694229363260', issue: '实际包装条码未能可靠确认，请人工核对', unreadable: true }
  const result = await service({ coreChecksComplete: true, checks: [check] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, barcodeText: { status: 'found', value: '694229363260' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, barcodeText: { status: 'unreadable' } } },
  ] })
  strictEqual(result.checks?.filter(item => item.category === 'unreadable' && item.field === 'barcodeText').length, 1)
})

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
