import { deepStrictEqual, strictEqual, throws } from 'node:assert/strict'
import { test } from 'node:test'
import { parseAuditExtraction } from '../src/auditExtraction.ts'

const base = (status = 'not_found') => ({ fields: Object.fromEntries(['productName','specification','shelfLife','batchCode','barcodeText'].map(name => [name, { status }])) as Record<string, { status: string; value?: string }>, fullText: '', unreadableAreas: [] as Array<{ location?: string; reason: string }> })

test('parses extraction states and injects trusted source and role', () => {
  const input = base(); input.fields.productName = { status: 'found', value: '冷敷贴' }; input.fields.shelfLife = { status: 'unreadable' }
  const result = parseAuditExtraction({ ...input, source: 'forged', role: 'reference' }, 'actual.png', 'package')
  strictEqual(result.source, 'actual.png'); strictEqual(result.role, 'package'); strictEqual(result.fields.productName.value, '冷敷贴'); strictEqual(result.fields.shelfLife.status, 'unreadable')
})

test('rejects contradictory or incomplete fields', () => {
  for (const value of [{ status: 'found' }, { status: 'found', value: ' ' }, { status: 'not_found', value: 'x' }, { status: 'unreadable', value: 'guess' }, { status: 'other' }]) {
    const input = base(); input.fields.productName = value; throws(() => parseAuditExtraction(input, 'x.png', 'reference'), /extraction_fields_error/)
  }
  for (const value of [null, 123, {}, []]) {
    const input = base(); input.fields.productName = { status: 'not_found', value: value as never }; throws(() => parseAuditExtraction(input, 'x.png', 'reference'), /extraction_fields_error/)
  }
  const missing = base(); delete missing.fields.barcodeText; throws(() => parseAuditExtraction(missing, 'x.png', 'reference'), /extraction_fields_error/)
})

test('rejects malformed shape and blank unreadable area values', () => {
  throws(() => parseAuditExtraction('{bad', 'x.png', 'reference'), /extraction_parse_error/)
  const input = base(); input.unreadableAreas = [{ reason: ' ' }]; throws(() => parseAuditExtraction(input, 'x.png', 'reference'), /extraction_area_error/)
  input.unreadableAreas = [{ location: ' ', reason: 'glare' }]; throws(() => parseAuditExtraction(input, 'x.png', 'reference'), /extraction_area_error/)
  deepStrictEqual(parseAuditExtraction('```json\n' + JSON.stringify(base()) + '\n```', 'x.png', 'reference').fields.productName, { status: 'not_found' })
})

test('normalizes scalar visible text and null fields without relaxing the object contract', () => {
  const input = base()
  input.fields.productName = '医用冷敷贴' as never
  input.fields.specification = null as never
  const result = parseAuditExtraction(input, 'x.png', 'reference')
  deepStrictEqual(result.fields.productName, { status: 'found', value: '医用冷敷贴' })
  deepStrictEqual(result.fields.specification, { status: 'not_found' })

  for (const value of [{ status: 'found' }, { status: 'maybe' }]) {
    const invalid = base(); invalid.fields.productName = value
    throws(() => parseAuditExtraction(invalid, 'x.png', 'reference'), /extraction_fields_error/)
  }
})

test('normalizes only explicit scalar status terms without treating them as visible text', () => {
  const cases: Array<[string, 'not_found' | 'unreadable']> = [
    ['not_found', 'not_found'], ['not found', 'not_found'], ['未发现', 'not_found'], ['无法识别', 'unreadable'], ['unreadable', 'unreadable'], ['看不清', 'unreadable'],
  ]
  for (const [value, status] of cases) {
    const input = base(); input.fields.productName = value as never
    deepStrictEqual(parseAuditExtraction(input, 'x.png', 'reference').fields.productName, { status })
  }
})
