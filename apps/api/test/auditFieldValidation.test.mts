import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import { validateAuditFieldChecks } from '../src/auditFieldValidation.ts'
import type { AuditExtraction } from '../src/auditExtraction.ts'

function extraction(role: 'reference' | 'package', values: { productName?: string; specification?: string; shelfLife?: string }): AuditExtraction {
  return {
    source: `${role}.png`, role,
    fields: {
      productName: values.productName ? { status: 'found', value: values.productName } : { status: 'not_found' },
      specification: values.specification ? { status: 'found', value: values.specification } : { status: 'not_found' },
      shelfLife: values.shelfLife ? { status: 'found', value: values.shelfLife } : { status: 'not_found' },
      batchCode: { status: 'not_found' }, barcodeText: { status: 'not_found' },
    }, fullText: '', unreadableAreas: [],
  }
}

const blocking = (field: string) => ({ category: 'field_mismatch' as const, field, severity: 'blocking' as const, verificationStatus: 'confirmed' as const, expected: 'model expected', actual: 'model actual', issue: '模型判定字段不一致' })
const validate = (field: string, referenceValue: string, packageValue: string) => validateAuditFieldChecks([
  extraction('reference', { [field]: referenceValue }), extraction('package', { [field]: packageValue }),
], [blocking(field)])

test('同名产品的 blocking 字段差异被移除', () => {
  deepStrictEqual(validate('productName', '轩慧轻湿茶', '轩慧轻湿茶'), [])
})

test('商品名忽略首尾空格和换行', () => {
  deepStrictEqual(validate('productName', '轩慧轻湿茶', '轩慧轻湿茶 \n'), [])
})

test('商品名统一常见中英文标点形式', () => {
  deepStrictEqual(validate('productName', '轩慧，轻湿茶', '轩慧,轻湿茶'), [])
})

test('单次 OCR 商品名真实文本差异转人工复核', () => {
  const [check] = validate('productName', '轩慧轻湿茶', '轩慧轻湿茶饮')
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
})

test('标准化后相同的保质期不再 blocking', () => {
  deepStrictEqual(validate('shelfLife', '12个月', '12 月'), [])
})

test('单次 OCR 保质期差异转人工复核', () => {
  const [check] = validate('shelfLife', '12个月', '24个月')
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
})

test('规格核心净含量相同但包装说明不同，降级为人工确认', () => {
  const [check] = validate('specification', '48克（内含6袋）', '48克')
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
})

test('单次 OCR 明确不同的净含量转人工复核', () => {
  const [check] = validate('specification', '48克', '60克')
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
})

test('总贴数相同但规格表达不同，不产生 blocking', () => {
  const [check] = validate('specification', '7cm×7cm/贴×2贴/3袋/盒', '6贴/盒；内袋：2贴/袋')
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
})

test('净含量单位写作克或 g 时视为相同', () => {
  deepStrictEqual(validate('specification', '48克', '48 g'), [])
})

test('kg 与 g 的等值净含量不会产生差异', () => {
  deepStrictEqual(validate('specification', '48克', '0.048kg'), [])
})

test('L 与 ml 的等值容量不会产生差异', () => {
  deepStrictEqual(validate('specification', '500ml', '0.5 L'), [])
})

test('单纯数量乘法可确认每盒数量相同', () => {
  deepStrictEqual(validate('specification', '6贴/盒', '2贴/袋×3袋'), [])
})

test('服务端从结构化识别补出 AI 漏报的净含量差异', () => {
  const checks = validateAuditFieldChecks([
    extraction('reference', { specification: '60克' }), extraction('package', { specification: '48克' }),
  ], [])
  strictEqual(checks.length, 1)
  strictEqual(checks[0].severity, 'review')
  strictEqual(checks[0].verificationStatus, 'needs_review')
  strictEqual(checks[0].expected, '60克')
  strictEqual(checks[0].actual, '48克')
})

test('依据中有字段而包装识别为未发现时至少要求人工确认', () => {
  const checks = validateAuditFieldChecks([
    extraction('reference', { shelfLife: '12个月' }), extraction('package', {}),
  ], [])
  strictEqual(checks.length, 1)
  strictEqual(checks[0].severity, 'review')
  strictEqual(checks[0].verificationStatus, 'needs_review')
})

test('AI 不能把未识别到的字段直接标成已确认 blocking', () => {
  const check = { ...blocking('shelfLife'), category: 'missing_information' as const }
  const [result] = validateAuditFieldChecks([
    extraction('reference', { shelfLife: '12个月' }), extraction('package', {}),
  ], [check])
  strictEqual(result.severity, 'review')
  strictEqual(result.verificationStatus, 'needs_review')
})

test('单次 OCR 包装数量差异转人工复核', () => {
  const [check] = validate('specification', '2贴/袋×3袋', '2贴/袋×2袋')
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
})

test('核心字段即使被 AI 标成其他 category 也必须根据结构化值复核', () => {
  const mismatch = { ...blocking('productName'), category: 'compliance_risk' as const }
  const [check] = validateAuditFieldChecks([
    extraction('reference', { productName: '轩慧轻湿茶' }), extraction('package', { productName: '轩慧轻湿茶饮' }),
  ], [mismatch])
  strictEqual(check.category, 'field_mismatch')
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
  strictEqual(check.actual, '轩慧轻湿茶饮')
})

test('同一字段有多张图片的不同识别值时要求人工复核', () => {
  const [check] = validateAuditFieldChecks([
    extraction('reference', { specification: '48克' }),
    extraction('package', { specification: '48克' }),
    { ...extraction('package', { specification: '60克' }), source: 'package-detail.png' },
  ], [blocking('specification')])
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
  strictEqual(check.expected, '48克')
  strictEqual(check.actual, '48克 / 60克')
})

test('多张图片对保质期形成一致证据后允许确认差异', () => {
  const [check] = validateAuditFieldChecks([
    extraction('reference', { shelfLife: '12个月' }),
    { ...extraction('reference', { shelfLife: '12 月' }), source: 'reference-detail.png' },
    extraction('package', { shelfLife: '24个月' }),
    { ...extraction('package', { shelfLife: '24个月' }), source: 'package-detail.png' },
  ], [])
  strictEqual(check.severity, 'blocking')
  strictEqual(check.verificationStatus, 'confirmed')
})

test('将保质期英文 month 形式归一为月份', () => {
  deepStrictEqual(validate('shelfLife', '12个月', '12month'), [])
})

test('将12个月与1年识别为等价保质期', () => {
  deepStrictEqual(validate('shelfLife', '12个月', '1年'), [])
})

test('多图净含量等价表达融合后视为一致', () => {
  deepStrictEqual(validateAuditFieldChecks([
    extraction('reference', { specification: '500g' }),
    extraction('package', { specification: '500g' }),
    { ...extraction('package', { specification: '500克' }), source: 'package-side.png' },
    { ...extraction('package', { specification: '0.5kg' }), source: 'package-back.png' },
  ], []), [])
})

test('多图等价表达 corroborated 后支持明确规格差异阻断', () => {
  const [check] = validateAuditFieldChecks([
    extraction('reference', { specification: '600g' }),
    { ...extraction('reference', { specification: '600克' }), source: 'reference-back.png' },
    extraction('package', { specification: '500g' }),
    { ...extraction('package', { specification: '500克' }), source: 'package-back.png' },
  ], [])
  strictEqual(check.severity, 'blocking')
  strictEqual(check.verificationStatus, 'confirmed')
})

test('多图规格表达按净数量归一后视为一致', () => {
  deepStrictEqual(validateAuditFieldChecks([
    extraction('reference', { specification: '6贴/盒' }),
    extraction('package', { specification: '6贴/盒' }),
    { ...extraction('package', { specification: '2贴/袋×3袋' }), source: 'package-back.png' },
  ], []), [])
})

test('多图商品名冲突必须人工复核', () => {
  const [check] = validateAuditFieldChecks([
    extraction('reference', { productName: '轩慧轻湿茶' }),
    extraction('package', { productName: '轩慧轻湿茶' }),
    { ...extraction('package', { productName: '轩慧轻湿茶饮' }), source: 'package-back.png' },
  ], [])
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
})

test('双方都有独立图片且规格等价表达时可形成 corroborated mismatch', () => {
  const [check] = validateAuditFieldChecks([
    extraction('reference', { specification: '600g' }),
    { ...extraction('reference', { specification: '600克' }), source: 'reference-back.png' },
    extraction('package', { specification: '500g' }),
    extraction('package', { specification: '500克' }),
  ], [])
  strictEqual(check.severity, 'blocking')
})

test('多图一致但另有一张字段不可读时要求人工复核', () => {
  const [check] = validateAuditFieldChecks([
    extraction('reference', { specification: '600g' }),
    extraction('package', { specification: '500g' }),
    { ...extraction('package', { specification: '500克' }), source: 'package-back.png' },
    { ...extraction('package', {}), source: 'package-side.png', fields: { ...extraction('package', {}).fields, specification: { status: 'unreadable' } } },
  ], [])
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
})

test('包装字段存在但审核依据未识别时不静默通过', () => {
  const [check] = validateAuditFieldChecks([
    extraction('reference', {}), extraction('package', { productName: '轩慧轻湿茶' }),
  ], [])
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
})

test('额外包装说明不能因重复识别而升级成确定性规格差异', () => {
  const [check] = validateAuditFieldChecks([
    extraction('reference', { specification: '500g' }),
    extraction('package', { specification: '500克（内含6袋）' }),
    { ...extraction('package', { specification: '500克（内含6袋）' }), source: 'package-back.png' },
  ], [])
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
})

test('复合质量数量表达不能截取首个数字后直接阻断', () => {
  const [check] = validateAuditFieldChecks([
    extraction('reference', { specification: '600g' }),
    extraction('package', { specification: '500g×2袋/盒' }),
    { ...extraction('package', { specification: '500g×2袋/盒' }), source: 'package-back.png' },
  ], [])
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
})

test('规格包装说明中的相同贴数不应吞掉额外数量', () => {
  const [check] = validateAuditFieldChecks([
    extraction('reference', { specification: '6贴/盒' }), extraction('package', { specification: '6贴/盒另附2贴' }),
  ], [])
  strictEqual(check.severity, 'review')
  strictEqual(check.verificationStatus, 'needs_review')
})
