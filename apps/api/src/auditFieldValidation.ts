import type { AuditCheckResult } from '../../../src/auditResult.ts'
import type { AuditExtraction, ExtractedField } from './auditExtraction.ts'

const comparableFields = new Set(['productName', 'specification', 'shelfLife'])
const extractionFingerprints = new WeakMap<AuditExtraction, string>()

/** Keep upload identity outside the extraction DTO so stored/API data stays unchanged. */
export function setExtractionContentFingerprint(extraction: AuditExtraction, fingerprint: string): void {
  extractionFingerprints.set(extraction, fingerprint)
}

export function evidenceSourceKey(extraction: AuditExtraction, fallback: number): string {
  return extractionFingerprints.get(extraction) ?? `extraction:${fallback}`
}

function compact(value: string): string {
  return value.normalize('NFKC').replace(/[\s\u3000]+/g, '')
}

function normalizeProductName(value: string): string {
  return compact(value).replace(/[，、]/g, ',').replace(/[。．]/g, '.').replace(/[；]/g, ';').replace(/[：]/g, ':').replace(/[！]/g, '!').replace(/[？]/g, '?').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[【]/g, '[').replace(/[】]/g, ']').replace(/[《]/g, '<').replace(/[》]/g, '>').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
}

function normalizeShelfLife(value: string): string | undefined {
  const normalized = compact(value)
  const match = normalized.match(/^(\d+(?:\.\d+)?)\s*(个月|月|年|天|日|months?|years?|days?)$/i)
  if (!match) return undefined
  const unitToken = match[2].toLowerCase()
  const amount = Number(match[1])
  const unit = ['月', '个月', 'month', 'months'].includes(unitToken)
    ? 'months'
    : ['年', 'year', 'years'].includes(unitToken) ? 'months' : 'days'
  return `${unit === 'months' && ['年', 'year', 'years'].includes(unitToken) ? amount * 12 : amount}_${unit}`
}

function massInGrams(value: string): number | undefined {
  const match = compact(value).match(/(?<![\d.,])(\d+(?:\.\d+)?)\s*(千克|公斤|kg|克|g)(?:$|[^a-z])/i)
  if (!match) return undefined
  return Number(match[1]) * (/^(千克|公斤|kg)$/i.test(match[2]) ? 1000 : 1)
}

function volumeInMillilitres(value: string): number | undefined {
  const match = compact(value).match(/(?<![\d.,])(\d+(?:\.\d+)?)\s*(ml|毫升|l|升)(?:$|[^a-z])/i)
  if (!match) return undefined
  return Number(match[1]) * (/^(l|升)$/i.test(match[2]) ? 1000 : 1)
}

function patchesPerBox(value: string): number | undefined {
  const text = compact(value)
  const direct = text.match(/^(\d+(?:\.\d+)?)贴\/盒$/)
  if (direct) return Number(direct[1])
  const explicitLayers = text.match(/^(\d+(?:\.\d+)?)贴\/袋[×x*](\d+(?:\.\d+)?)袋(?:\/盒)?$/i)
  if (explicitLayers) return Number(explicitLayers[1]) * Number(explicitLayers[2])
  const slashLayers = text.match(/^(\d+(?:\.\d+)?)贴\/(\d+(?:\.\d+)?)袋\/盒$/)
  if (slashLayers) return Number(slashLayers[1]) * Number(slashLayers[2])
  return undefined
}

type Comparison = 'equal' | 'different' | 'uncertain'

function compareSpecification(reference: string, actual: string): Comparison {
  const left = compact(reference)
  const right = compact(actual)
  if (left === right) return 'equal'

  const leftMass = massInGrams(reference)
  const rightMass = massInGrams(actual)
  if (leftMass !== undefined && rightMass !== undefined) {
    const simpleMass = (value: string) => /^\d+(?:\.\d+)?(?:千克|公斤|kg|克|g)$/i.test(compact(value))
    if (simpleMass(reference) && simpleMass(actual)) return leftMass === rightMass ? 'equal' : 'different'
    return 'uncertain'
  }

  const leftVolume = volumeInMillilitres(reference)
  const rightVolume = volumeInMillilitres(actual)
  if (leftVolume !== undefined && rightVolume !== undefined) {
    const simpleVolume = (value: string) => /^\d+(?:\.\d+)?(?:ml|毫升|l|升)$/i.test(compact(value))
    if (simpleVolume(reference) && simpleVolume(actual)) return leftVolume === rightVolume ? 'equal' : 'different'
    return 'uncertain'
  }

  const leftPatches = patchesPerBox(reference)
  const rightPatches = patchesPerBox(actual)
  if (leftPatches !== undefined && rightPatches !== undefined) {
    if (leftPatches !== rightPatches) return 'different'
    if (/\d+(?:\.\d+)?\s*(?:cm|mm|厘米|毫米)/i.test(`${reference}${actual}`)) return 'uncertain'
    return 'equal'
  }
  return 'uncertain'
}

function fieldValues(extractions: AuditExtraction[], role: AuditExtraction['role'], field: string): ExtractedField[] {
  return extractions.filter(item => item.role === role).map(item => (item.fields as unknown as Record<string, ExtractedField>)[field])
}

type EvidenceLevel = 'single' | 'corroborated' | 'conflicting' | 'none'
interface FieldEvidence {
  canonicalValues: string[]
  sourceCount: number
  agreementCount: number
  conflict: boolean
  evidenceLevel: EvidenceLevel
  values: Array<{ source: string; sourceId: string; value: string }>
}

function canonicalValue(field: string, value: string): string | undefined {
  if (field === 'productName') return `name:${normalizeProductName(value)}`
  if (field === 'shelfLife') return normalizeShelfLife(value)
    ? `shelf:${normalizeShelfLife(value)}`
    : undefined
  const mass = compact(value).match(/^(\d+(?:\.\d+)?)(千克|公斤|kg|克|g)$/i)
  if (mass) return `mass:${Number(mass[1]) * (/^(千克|公斤|kg)$/i.test(mass[2]) ? 1000 : 1)}`
  const volume = compact(value).match(/^(\d+(?:\.\d+)?)(ml|毫升|l|升)$/i)
  if (volume) return `volume:${Number(volume[1]) * (/^(l|升)$/i.test(volume[2]) ? 1000 : 1)}`
  if (/\d+(?:\.\d+)?\s*(?:cm|mm|厘米|毫米)/i.test(value)) return undefined
  const patches = patchesPerBox(value)
  if (patches !== undefined) return `patches:${patches}`
  const normalized = compact(value)
  return normalized ? `literal:${normalized}` : undefined
}

function valuesEquivalent(field: string, left: string, right: string): boolean {
  if (field === 'productName') return normalizeProductName(left) === normalizeProductName(right)
  if (field === 'shelfLife') {
    const a = normalizeShelfLife(left)
    const b = normalizeShelfLife(right)
    return a && b ? a === b : compact(left) === compact(right)
  }
  return compareSpecification(left, right) === 'equal'
}

function fuseEvidence(field: string, entries: Array<{ source: string; sourceId: string; value: string }>): FieldEvidence {
  const bySource = new Map<string, Set<string>>()
  for (const entry of entries) {
    const values = bySource.get(entry.sourceId) ?? new Set<string>()
    values.add(entry.value)
    bySource.set(entry.sourceId, values)
  }
  const sourceValues = [...bySource.entries()].flatMap(([sourceId, values]) => [...values].map(value => ({ sourceId, source: entries.find(entry => entry.sourceId === sourceId)?.source ?? sourceId, value })))
  const canonicalValues = [...new Set(sourceValues.map(entry => canonicalValue(field, entry.value)).filter((value): value is string => Boolean(value)))]
  if (!sourceValues.length) return { canonicalValues, sourceCount: 0, agreementCount: 0, conflict: false, evidenceLevel: 'none', values: [] }
  const first = sourceValues[0].value
  const agrees = sourceValues.every(entry => valuesEquivalent(field, first, entry.value))
  const sourceCount = bySource.size
  const agreementCount = new Set(sourceValues.filter(entry => valuesEquivalent(field, first, entry.value)).map(entry => entry.sourceId)).size
  const conflict = !agrees || [...bySource.values()].some(values => values.size > 1)
  return {
    canonicalValues,
    sourceCount,
    agreementCount,
    conflict,
    evidenceLevel: conflict ? 'conflicting' : sourceCount > 1 ? 'corroborated' : 'single',
    values: sourceValues,
  }
}

function downgrade(check: Partial<AuditCheckResult>, field: string, expected: string, actual: string, explanation: string): AuditCheckResult {
  return {
    ...check,
    category: check.category === 'unreadable' ? 'unreadable' : 'field_mismatch',
    field,
    severity: 'review',
    verificationStatus: 'needs_review',
    expected,
    actual,
    issue: `${check.issue ?? '核心字段待复核'}；${explanation}`,
  }
}

/** Reconcile every model finding on a core field against all structured OCR observations. */
export function validateAuditFieldChecks(extractions: AuditExtraction[], checks: AuditCheckResult[]): AuditCheckResult[] {
  const validated: AuditCheckResult[] = checks
    .filter(check => !check.field || !comparableFields.has(check.field))
    .map(check => check.severity === 'blocking' ? {
      ...check,
      severity: 'review',
      verificationStatus: 'needs_review',
      issue: `${check.issue}；该问题缺少服务端确定性证据，已转人工确认`,
    } : check)
  const coreChecks = new Map<string, AuditCheckResult[]>()
  for (const check of checks) {
    if (check.field && comparableFields.has(check.field)) {
      const fieldChecks = coreChecks.get(check.field) ?? []
      fieldChecks.push(check)
      coreChecks.set(check.field, fieldChecks)
    }
  }
  const compare = (field: string, expected: string, actual: string): Comparison => {
    if (field === 'productName') return normalizeProductName(expected) === normalizeProductName(actual) ? 'equal' : 'different'
    if (field === 'shelfLife') {
      const normalizedExpected = normalizeShelfLife(expected)
      const normalizedActual = normalizeShelfLife(actual)
      return normalizedExpected && normalizedActual
        ? normalizedExpected === normalizedActual ? 'equal' : 'different'
        : compact(expected) === compact(actual) ? 'equal' : 'uncertain'
    }
    return compareSpecification(expected, actual)
  }
  for (const field of comparableFields) {
    const referenceFields = fieldValues(extractions, 'reference', field)
    const packageFields = fieldValues(extractions, 'package', field)
    const referenceEntries = extractions.flatMap((item, index) => {
      if (item.role !== 'reference') return []
      const value = (item.fields as unknown as Record<string, ExtractedField>)[field]
      return value?.status === 'found' && value.value ? [{ source: item.source, sourceId: evidenceSourceKey(item, index), value: value.value }] : []
    })
    const packageEntries = extractions.flatMap((item, index) => {
      if (item.role !== 'package') return []
      const value = (item.fields as unknown as Record<string, ExtractedField>)[field]
      return value?.status === 'found' && value.value ? [{ source: item.source, sourceId: evidenceSourceKey(item, index), value: value.value }] : []
    })
    const referenceEvidence = fuseEvidence(field, referenceEntries)
    const packageEvidence = fuseEvidence(field, packageEntries)
    const referenceUnreadable = referenceFields.some(value => value?.status === 'unreadable')
    const packageUnreadable = packageFields.some(value => value?.status === 'unreadable')
    const referenceFound = referenceEvidence.values
    const packageFound = packageEvidence.values
    const existing = coreChecks.get(field) ?? []

    if (referenceEvidence.conflict || packageEvidence.conflict || referenceUnreadable || packageUnreadable) {
      const expected = referenceFound.map(value => value.value).join(' / ') || existing[0]?.expected || ''
      const actual = packageFound.map(value => value.value).join(' / ') || existing[0]?.actual || ''
      const reason = referenceUnreadable || packageUnreadable ? '至少一张图片中的字段不可读，请人工确认' : '多张图片识别结果冲突，请人工确认'
      validated.push(downgrade(existing[0] ?? {}, field, expected, actual, reason))
      continue
    }

    const reference = referenceFound[0]
    const actual = packageFound[0]
    if (!reference || !actual) {
      const hasBothRoles = extractions.some(item => item.role === 'reference') && extractions.some(item => item.role === 'package')
      if (existing.length || (hasBothRoles && (referenceFound.length > 0 || packageFound.length > 0))) {
        const expected = reference?.value ?? existing[0]?.expected ?? ''
        const actualValue = actual?.value ?? existing[0]?.actual ?? '字段未能可靠识别'
        validated.push(downgrade(existing[0] ?? {}, field, expected, actualValue, '结构化识别证据不足，请人工确认'))
      }
      continue
    }

    const comparison = compare(field, reference.value!, actual.value!)
    if (comparison === 'equal') {
      for (const finding of existing.filter(check => check.category === 'unreadable')) {
        validated.push({ ...finding, severity: 'review', verificationStatus: 'needs_review' })
      }
      continue
    }
    const seed = existing[0] ?? {}
    if (comparison === 'different' && referenceEvidence.evidenceLevel === 'corroborated' && referenceEvidence.agreementCount >= 2 && packageEvidence.evidenceLevel === 'corroborated' && packageEvidence.agreementCount >= 2) {
      validated.push({
        ...seed,
        category: 'field_mismatch', field, expected: reference.value, actual: actual.value,
        severity: 'blocking', verificationStatus: 'confirmed',
        issue: seed.issue ?? '多张图片一致确认字段与审核依据不一致',
        suggestion: seed.suggestion ?? '请核对审核依据与实际包装并修正明确差异',
      })
    } else {
      const reason = comparison === 'uncertain'
        ? '字段规格无法可靠解析，请人工确认'
        : '字段差异尚无多张独立图片的一致证据，请人工复核'
      validated.push(downgrade(seed, field, reference.value!, actual.value!, reason))
    }
  }
  return validated
}

/** A blocking label is only valid when the model marks the finding confirmed. */
export function validateBlockingConfidence(checks: AuditCheckResult[], extractions: AuditExtraction[] = []): AuditCheckResult[] {
  return checks.map(check => {
    if (check.severity !== 'blocking') return check
    const fieldUnreadable = Boolean(check.field && extractions.some(extraction => {
      const value = (extraction.fields as unknown as Record<string, ExtractedField>)[check.field!]
      return value?.status === 'unreadable'
    }))
    if (check.category === 'unreadable' || check.unreadable || check.verificationStatus !== 'confirmed' || fieldUnreadable) {
      return downgrade(check, check.field ?? '', check.expected ?? '', check.actual ?? '', '未确认的问题不能直接阻断审核，已转人工确认')
    }
    return check
  })
}
