import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import { createOpenAiAuditService } from '../src/auditService.ts'
import { setExtractionContentFingerprint } from '../src/auditFieldValidation.ts'
import type { AuditExtraction } from '../src/auditExtraction.ts'

const extraction = (role: 'reference' | 'package' = 'reference'): AuditExtraction => ({ source: `${role}.png`, role, fields: { productName: { status: 'found', value: '冷敷贴' }, specification: { status: 'found', value: 'x' }, shelfLife: { status: 'found', value: 'x' }, batchCode: { status: 'found', value: 'x' }, barcodeText: { status: 'found', value: 'x' } }, fullText: '冷敷贴', unreadableAreas: [] })
const fieldImage = (role: 'reference' | 'package', field: string, value: string, source: string): AuditExtraction => ({ ...extraction(role), source, fields: { ...extraction(role).fields, [field]: { status: 'found', value } } })
function service(body: unknown, rules = [{ id: 'on', name: 'enabled', instruction: 'check', severity: 'required' as const, enabled: true, builtin: true }, { id: 'off', name: 'disabled', instruction: 'ignore', severity: 'required' as const, enabled: false, builtin: true }]) {
  return createOpenAiAuditService({ baseUrl: 'https://provider.test', model: 'vision', apiKey: 'key', customInstructions: '' }, async (_url, init) => { const text = String(init?.body); strictEqual(text.includes('enabled'), true); strictEqual(text.includes('ignore'), false); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(body) } }] })) }, async () => rules)
}
const input = { auditMode: 'comparison' as const, salesChannel: 'online' as const, extractions: [extraction('reference'), extraction('package')] }

test('Stage B clean result is passed and rules are filtered', async () => { const result = await service({ coreChecksComplete: true, checks: [], summary: '内容一致' }).reviewAuditExtractions(input); strictEqual(result.overallStatus, 'passed') })
test('Stage B downgrades a single OCR core-field mismatch and preserves incomplete review', async () => { const blocking = await service({ overallStatus: 'passed', coreChecksComplete: true, checks: [{ category: 'field_mismatch', field: 'productName', severity: 'blocking', verificationStatus: 'confirmed', issue: '不同' }] }).reviewAuditExtractions({ ...input, extractions: [{ ...extraction('reference'), fields: { ...extraction('reference').fields, productName: { status: 'found', value: '冷敷贴' } } }, { ...extraction('package'), fields: { ...extraction('package').fields, productName: { status: 'found', value: '冷敷帖' } } }] }); strictEqual(blocking.overallStatus, 'needs_review'); strictEqual(blocking.checks?.some(check => check.field === 'productName' && check.severity === 'review'), true); const incomplete = await service({ coreChecksComplete: false, checks: [] }).reviewAuditExtractions(input); strictEqual(incomplete.overallStatus, 'needs_review') })
test('Stage B removes an AI blocking mismatch contradicted by matching extracted core fields', async () => {
  const result = await service({ coreChecksComplete: true, checks: [{ category: 'field_mismatch', field: 'shelfLife', severity: 'blocking', verificationStatus: 'confirmed', expected: '12个月', actual: '12个月', issue: '保质期不一致' }] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, shelfLife: { status: 'found', value: '12个月' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, shelfLife: { status: 'found', value: '12 月' } } },
  ] })
  strictEqual(result.checks?.some(check => check.field === 'shelfLife'), false)
  strictEqual(result.overallStatus, 'passed')
})
test('Stage B never lets unconfirmed or unreadable AI findings block', async () => {
  const result = await service({ coreChecksComplete: true, checks: [
    { category: 'field_mismatch', field: 'specification', severity: 'blocking', verificationStatus: 'needs_review', issue: '无法确认' },
    { category: 'unreadable', field: 'shelfLife', severity: 'blocking', verificationStatus: 'confirmed', issue: '图片模糊', unreadable: true },
    { category: 'field_mismatch', field: 'specification', severity: 'blocking', verificationStatus: 'confirmed', issue: '字段无法读取' },
  ] }).reviewAuditExtractions({ ...input, extractions: [extraction('reference'), { ...extraction('package'), fields: { ...extraction('package').fields, specification: { status: 'unreadable' } } }] })
  strictEqual(result.checks?.every(check => check.severity !== 'blocking'), true)
  strictEqual(result.overallStatus, 'needs_review')
})
test('Stage B sends a single OCR net content mismatch to manual review even if AI reports no issue', async () => {
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, specification: { status: 'found', value: '60克' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, specification: { status: 'found', value: '48克' } } },
  ] })
  strictEqual(result.checks?.some(check => check.field === 'specification' && check.severity === 'review'), true)
  strictEqual(result.overallStatus, 'needs_review')
})

test('V2 corroborated equivalent mass values pass', async () => {
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, specification: { status: 'found', value: '500g' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, specification: { status: 'found', value: '500g' } } },
    { ...extraction('package'), source: 'package-side.png', fields: { ...extraction('package').fields, specification: { status: 'found', value: '500克' } } },
    { ...extraction('package'), source: 'package-back.png', fields: { ...extraction('package').fields, specification: { status: 'found', value: '0.5kg' } } },
  ] })
  strictEqual(result.overallStatus, 'passed')
})

test('V2 corroborated specification mismatch blocks even when AI omits it', async () => {
  const reference = { ...extraction('reference'), fields: { ...extraction('reference').fields, specification: { status: 'found' as const, value: '600g' } } }
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [
    reference,
    { ...reference, source: 'reference-back.png', fields: { ...reference.fields, specification: { status: 'found', value: '600克' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, specification: { status: 'found', value: '500g' } } },
    { ...extraction('package'), source: 'package-back.png', fields: { ...extraction('package').fields, specification: { status: 'found', value: '500克' } } },
  ] })
  strictEqual(result.overallStatus, 'blocked')
  strictEqual(result.checks?.some(check => check.field === 'specification' && check.severity === 'blocking' && check.verificationStatus === 'confirmed'), true)
  strictEqual(result.score?.overallStatus, 'blocked')
  strictEqual(result.score?.deductions.blocking, 40)
})

test('V2 conflicting package values require review', async () => {
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, specification: { status: 'found', value: '500g' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, specification: { status: 'found', value: '500g' } } },
    { ...extraction('package'), source: 'package-back.png', fields: { ...extraction('package').fields, specification: { status: 'found', value: '600g' } } },
  ] })
  strictEqual(result.overallStatus, 'needs_review')
  strictEqual(result.score?.overallStatus, 'needs_review')
  strictEqual(result.score?.deductions.blocking, 0)
})

test('V2 equivalent count notation corroborates a blocking quantity mismatch', async () => {
  const reference = { ...extraction('reference'), fields: { ...extraction('reference').fields, specification: { status: 'found' as const, value: '2贴/袋×2袋' } } }
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [
    reference,
    { ...reference, source: 'reference-back.png', fields: { ...reference.fields, specification: { status: 'found', value: '2贴/袋×2袋' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, specification: { status: 'found', value: '2贴/袋×3袋' } } },
    { ...extraction('package'), source: 'package-back.png', fields: { ...extraction('package').fields, specification: { status: 'found', value: '6贴/盒' } } },
  ] })
  strictEqual(result.overallStatus, 'blocked')
})

test('V2 product-name image conflict requires review', async () => {
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, productName: { status: 'found', value: '轩慧轻湿茶' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, productName: { status: 'found', value: '轩慧轻湿茶' } } },
    { ...extraction('package'), source: 'package-back.png', fields: { ...extraction('package').fields, productName: { status: 'found', value: '轩慧轻湿茶饮' } } },
  ] })
  strictEqual(result.overallStatus, 'needs_review')
})

test('V2 AI blocking is removed when corroborated specification agrees', async () => {
  const result = await service({ coreChecksComplete: true, checks: [
    { category: 'compliance_risk', field: 'specification', severity: 'blocking', verificationStatus: 'confirmed', issue: '误报' },
  ] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, specification: { status: 'found', value: '500g' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, specification: { status: 'found', value: '500克' } } },
    { ...extraction('package'), source: 'package-back.png', fields: { ...extraction('package').fields, specification: { status: 'found', value: '0.5kg' } } },
  ] })
  strictEqual(result.overallStatus, 'passed')
  strictEqual(result.checks?.some(check => check.severity === 'blocking'), false)
})

test('V2 AI-only compliance blocking without deterministic evidence becomes review', async () => {
  const result = await service({ coreChecksComplete: true, checks: [
    { category: 'compliance_risk', field: 'marketingClaim', severity: 'blocking', verificationStatus: 'confirmed', issue: '宣称不合规' },
  ] }).reviewAuditExtractions(input)
  strictEqual(result.overallStatus, 'needs_review')
  strictEqual(result.score?.overallStatus, 'needs_review')
  strictEqual(result.score?.deductions.blocking, 0)
  strictEqual(result.checks?.some(check => check.severity === 'blocking'), false)
  strictEqual(result.checks?.some(check => check.category === 'compliance_risk' && check.severity === 'review'), true)
})

test('V2 normalizes corroborating product-name and shelf-life images', async () => {
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, productName: { status: 'found', value: '轩慧轻湿茶' }, shelfLife: { status: 'found', value: '12个月' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, productName: { status: 'found', value: '轩慧轻湿茶' }, shelfLife: { status: 'found', value: '12个月' } } },
    { ...extraction('package'), source: 'package-back.png', fields: { ...extraction('package').fields, productName: { status: 'found', value: '轩慧轻湿茶 ' }, shelfLife: { status: 'found', value: '12 月' } } },
  ] })
  strictEqual(result.overallStatus, 'passed')
})

test('V2 aggregates barcodes across package images and reviews conflicts', async () => {
  const reference = { ...extraction('reference'), fields: { ...extraction('reference').fields, barcodeText: { status: 'found' as const, value: '694229363260' } } }
  const referenceB = { ...reference, source: 'reference-back.png' }
  const packageA = { ...extraction('package'), fields: { ...extraction('package').fields, barcodeText: { status: 'found' as const, value: '6942293632602' } } }
  const packageB = { ...packageA, source: 'package-back.png' }
  const corroborated = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [reference, referenceB, packageA, packageB] })
  strictEqual(corroborated.overallStatus, 'blocked')
  const conflict = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [reference, referenceB, packageA, { ...packageB, fields: { ...packageB.fields, barcodeText: { status: 'found', value: '6972333513050' } } }] })
  strictEqual(conflict.overallStatus, 'needs_review')
})

test('V2 unreadable barcode evidence prevents an otherwise corroborated mismatch from blocking', async () => {
  const reference = { ...extraction('reference'), fields: { ...extraction('reference').fields, barcodeText: { status: 'found' as const, value: '694229363260' } } }
  const referenceB = { ...reference, source: 'reference-back.png' }
  const packageA = { ...extraction('package'), fields: { ...extraction('package').fields, barcodeText: { status: 'found' as const, value: '6942293632602' } } }
  const packageB = { ...packageA, source: 'package-back.png' }
  const packageUnreadable = { ...extraction('package'), source: 'package-side.png', fields: { ...extraction('package').fields, barcodeText: { status: 'unreadable' as const } } }
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [reference, referenceB, packageA, packageB, packageUnreadable] })
  strictEqual(result.overallStatus, 'needs_review')
})
test('Stage B strictly rejects missing protocol fields', async () => { await rejects(service({ checks: [] }).reviewAuditExtractions(input), /audit_result_parse_error/); await rejects(service({ coreChecksComplete: true }).reviewAuditExtractions(input), /audit_result_parse_error/) })
test('Stage B adds unreadable checks without duplicates', async () => { const extractionWithUnreadable: AuditExtraction = { ...extraction('reference'), fields: { ...extraction('reference').fields, shelfLife: { status: 'unreadable' } } }; const result = await service({ coreChecksComplete: true, checks: [{ category: 'unreadable', field: 'shelfLife', source: 'reference.png', severity: 'review', verificationStatus: 'needs_review', issue: '人工确认', unreadable: true }] }).reviewAuditExtractions({ ...input, extractions: [extractionWithUnreadable, extraction('package')] }); strictEqual(result.checks?.filter(check => check.category === 'unreadable').length, 1); strictEqual(result.overallStatus, 'needs_review') })

test('Stage B sends a single-image barcode mismatch to manual review', async () => {
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, barcodeText: { status: 'found', value: '694229363260' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, barcodeText: { status: 'found', value: '6942293632602' } } },
  ] })
  const mismatch = result.checks?.find(check => check.category === 'field_mismatch' && check.field === 'barcodeText')
  deepStrictEqual(mismatch, { category: 'field_mismatch', field: 'barcodeText', severity: 'review', verificationStatus: 'needs_review', expected: '694229363260', actual: '6942293632602', issue: '审核依据或包装侧缺少多张独立图片的一致条码证据，请人工核对' })
})

test('V2.1 does not accept a barcode mismatch when reference-side OCR is missing', async () => {
  const result = await service({ coreChecksComplete: true, checks: [{ category: 'field_mismatch', field: 'barcodeText', severity: 'blocking', verificationStatus: 'confirmed', expected: '694229363260', actual: '6942293632602', issue: '不同' }] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, barcodeText: { status: 'not_found' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, barcodeText: { status: 'found', value: '6942293632602' } } },
  ] })
  strictEqual(result.overallStatus, 'needs_review')
  strictEqual(result.checks?.some(check => check.field === 'barcodeText' && check.severity === 'blocking'), false)
})

test('V2.1 never confirms a mismatch unless reference and package evidence are independently corroborated', async () => {
  const reference = { ...extraction('reference'), fields: { ...extraction('reference').fields, specification: { status: 'found' as const, value: '600g' } } }
  const packages = ['500g', '500克'].map((value, index) => ({ ...extraction('package'), source: `package-${index}.png`, fields: { ...extraction('package').fields, specification: { status: 'found' as const, value } } }))
  const unilateral = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [reference, ...packages] })
  strictEqual(unilateral.overallStatus, 'needs_review')
  const bilateral = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [reference, { ...reference, source: 'reference-back.png', fields: { ...reference.fields, specification: { status: 'found', value: '600克' } } }, ...packages] })
  strictEqual(bilateral.overallStatus, 'blocked')
})

test('V2.1 applies symmetric corroboration to shelf life mismatches', async () => {
  const reference = { ...extraction('reference'), fields: { ...extraction('reference').fields, shelfLife: { status: 'found' as const, value: '12个月' } } }
  const packageA = { ...extraction('package'), fields: { ...extraction('package').fields, shelfLife: { status: 'found' as const, value: '24个月' } } }
  const packageB = { ...packageA, source: 'package-back.png', fields: { ...packageA.fields, shelfLife: { status: 'found' as const, value: '24 月' } } }
  const unilateral = await service({ coreChecksComplete: true, checks: [{ category: 'field_mismatch', field: 'shelfLife', severity: 'blocking', verificationStatus: 'confirmed', issue: '差异' }] }).reviewAuditExtractions({ ...input, extractions: [reference, packageA, packageB] })
  strictEqual(unilateral.overallStatus, 'needs_review')
  const bilateral = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [reference, { ...reference, source: 'reference-back.png', fields: { ...reference.fields, shelfLife: { status: 'found', value: '12 月' } } }, packageA, packageB] })
  strictEqual(bilateral.overallStatus, 'blocked')
})

test('V2.1 duplicate image content cannot count as independent barcode evidence', async () => {
  const referenceA = { ...extraction('reference'), fields: { ...extraction('reference').fields, barcodeText: { status: 'found' as const, value: '694229363260' } } }
  const referenceB = { ...referenceA, source: 'reference-renamed.png' }
  const packageA = { ...extraction('package'), fields: { ...extraction('package').fields, barcodeText: { status: 'found' as const, value: '6942293632602' } } }
  const packageB = { ...packageA, source: 'package-renamed.png' }
  setExtractionContentFingerprint(referenceA, 'same-reference-bytes')
  setExtractionContentFingerprint(referenceB, 'same-reference-bytes')
  setExtractionContentFingerprint(packageA, 'same-package-bytes')
  setExtractionContentFingerprint(packageB, 'same-package-bytes')
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [referenceA, referenceB, packageA, packageB] })
  strictEqual(result.overallStatus, 'needs_review')
})

test('V2.1 release candidate accepts normalized matching core fields through final review and scoring', async () => {
  const cases: Array<{ name: string; images: AuditExtraction[] }> = [
    { name: 'same mass', images: [fieldImage('reference', 'specification', '500g', 'r.png'), fieldImage('package', 'specification', '500g', 'p.png')] },
    { name: 'grams spelling', images: [fieldImage('reference', 'specification', '500g', 'r.png'), fieldImage('package', 'specification', '500克', 'p.png')] },
    { name: 'kg conversion', images: [fieldImage('reference', 'specification', '0.5kg', 'r.png'), fieldImage('package', 'specification', '500g', 'p.png')] },
    { name: 'volume conversion', images: [fieldImage('reference', 'specification', '1L', 'r.png'), fieldImage('package', 'specification', '1000ml', 'p.png')] },
    { name: 'shelf life spacing', images: [fieldImage('reference', 'shelfLife', '12个月', 'r.png'), fieldImage('package', 'shelfLife', '12 月', 'p.png')] },
    { name: 'same product name', images: [fieldImage('reference', 'productName', '轩慧轻湿茶', 'r.png'), fieldImage('package', 'productName', '轩慧轻湿茶', 'p.png')] },
    { name: 'equivalent count notation', images: [fieldImage('reference', 'specification', '6贴/盒', 'r.png'), fieldImage('package', 'specification', '2贴/袋×3袋', 'p.png')] },
    { name: 'corroborated equivalent mass', images: [fieldImage('reference', 'specification', '500g', 'r1.png'), fieldImage('reference', 'specification', '500克', 'r2.png'), fieldImage('package', 'specification', '0.5kg', 'p1.png'), fieldImage('package', 'specification', '500g', 'p2.png')] },
  ]
  for (const scenario of cases) {
    const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: scenario.images })
    strictEqual(result.overallStatus, 'passed', scenario.name)
    strictEqual(result.score?.overallStatus, 'passed', `${scenario.name}: score`)
  }
})

test('V2.1 release candidate blocks only independently corroborated, unambiguous differences', async () => {
  const cases: Array<{ name: string; images: AuditExtraction[] }> = [
    { name: 'mass mismatch', images: [fieldImage('reference', 'specification', '500g', 'r1.png'), fieldImage('reference', 'specification', '500克', 'r2.png'), fieldImage('package', 'specification', '600g', 'p1.png'), fieldImage('package', 'specification', '0.6kg', 'p2.png')] },
    { name: 'shelf life mismatch', images: [fieldImage('reference', 'shelfLife', '12个月', 'r1.png'), fieldImage('reference', 'shelfLife', '12 月', 'r2.png'), fieldImage('package', 'shelfLife', '24个月', 'p1.png'), fieldImage('package', 'shelfLife', '24 月', 'p2.png')] },
    { name: 'count mismatch', images: [fieldImage('reference', 'specification', '2贴/袋×3袋', 'r1.png'), fieldImage('reference', 'specification', '6贴/盒', 'r2.png'), fieldImage('package', 'specification', '2贴/袋×2袋', 'p1.png'), fieldImage('package', 'specification', '4贴/盒', 'p2.png')] },
    { name: 'product name mismatch', images: [fieldImage('reference', 'productName', '轩慧轻湿茶', 'r1.png'), fieldImage('reference', 'productName', '轩慧轻湿茶', 'r2.png'), fieldImage('package', 'productName', '轩慧轻湿茶饮', 'p1.png'), fieldImage('package', 'productName', '轩慧轻湿茶饮', 'p2.png')] },
  ]
  for (const scenario of cases) {
    const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: scenario.images })
    strictEqual(result.overallStatus, 'blocked', scenario.name)
    strictEqual(result.score?.overallStatus, 'blocked', `${scenario.name}: score`)
  }
})

test('V2.1 release candidate keeps unilateral, conflicting, and unparsed evidence in review', async () => {
  const cases: Array<{ name: string; images: AuditExtraction[] }> = [
    { name: 'reference single', images: [fieldImage('reference', 'specification', '500g', 'r1.png'), fieldImage('package', 'specification', '600g', 'p1.png'), fieldImage('package', 'specification', '600g', 'p2.png')] },
    { name: 'package single', images: [fieldImage('reference', 'specification', '500g', 'r1.png'), fieldImage('reference', 'specification', '500克', 'r2.png'), fieldImage('package', 'specification', '600g', 'p1.png')] },
    { name: 'reference conflict', images: [fieldImage('reference', 'specification', '500g', 'r1.png'), fieldImage('reference', 'specification', '600g', 'r2.png'), fieldImage('package', 'specification', '500g', 'p1.png'), fieldImage('package', 'specification', '500克', 'p2.png')] },
    { name: 'ambiguous packaging note', images: [fieldImage('reference', 'specification', '48克（内含6袋）', 'r.png'), fieldImage('package', 'specification', '48克', 'p.png')] },
    { name: 'unparsed complex specification', images: [fieldImage('reference', 'specification', '7cm×7cm/贴×2贴/3袋/盒', 'r.png'), fieldImage('package', 'specification', '6贴/盒；内袋：2贴/袋', 'p.png')] },
  ]
  for (const scenario of cases) {
    const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: scenario.images })
    strictEqual(result.overallStatus, 'needs_review', scenario.name)
    strictEqual(result.score?.overallStatus, 'needs_review', `${scenario.name}: score`)
    strictEqual(result.score?.deductions.blocking, 0, `${scenario.name}: no blocking score`)
  }
})

test('V2.1 repeated identical images on both roles do not fake corroboration for core mismatches', async () => {
  const referenceA = fieldImage('reference', 'specification', '600g', 'reference-a.png')
  const referenceB = fieldImage('reference', 'specification', '600g', 'reference-renamed.png')
  const packageA = fieldImage('package', 'specification', '500g', 'package-a.png')
  const packageB = fieldImage('package', 'specification', '500g', 'package-renamed.png')
  setExtractionContentFingerprint(referenceA, 'reference-identical-bytes')
  setExtractionContentFingerprint(referenceB, 'reference-identical-bytes')
  setExtractionContentFingerprint(packageA, 'package-identical-bytes')
  setExtractionContentFingerprint(packageB, 'package-identical-bytes')
  const result = await service({ coreChecksComplete: true, checks: [] }).reviewAuditExtractions({ ...input, extractions: [referenceA, referenceB, packageA, packageB] })
  strictEqual(result.overallStatus, 'needs_review')
  strictEqual(result.score?.deductions.blocking, 0)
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

test('Stage B replaces provider barcode mismatch with structured values and keeps single-image mismatch in review', async () => {
  const guessed = { category: 'field_mismatch' as const, field: 'barcodeText' as const, severity: 'blocking' as const, verificationStatus: 'confirmed' as const, expected: 'wrong', actual: '6972333513050', issue: '不同' }
  const result = await service({ coreChecksComplete: true, checks: [guessed] }).reviewAuditExtractions({ ...input, extractions: [
    { ...extraction('reference'), fields: { ...extraction('reference').fields, barcodeText: { status: 'found', value: '694229363260' } } },
    { ...extraction('package'), fields: { ...extraction('package').fields, barcodeText: { status: 'found', value: '6942293632602' } } },
  ] })
  const mismatches = result.checks?.filter(check => check.category === 'field_mismatch' && check.field === 'barcodeText')
  deepStrictEqual(mismatches, [{ category: 'field_mismatch', field: 'barcodeText', severity: 'review', verificationStatus: 'needs_review', expected: '694229363260', actual: '6942293632602', issue: '审核依据或包装侧缺少多张独立图片的一致条码证据，请人工核对' }])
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
