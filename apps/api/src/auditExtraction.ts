export type ExtractionFieldStatus = 'found' | 'not_found' | 'unreadable'
export interface ExtractedField { value?: string; status: ExtractionFieldStatus }
export interface AuditExtraction {
  source: string
  role: 'reference' | 'package'
  fields: { productName: ExtractedField; specification: ExtractedField; shelfLife: ExtractedField; batchCode: ExtractedField; barcodeText: ExtractedField }
  fullText: string
  unreadableAreas: Array<{ location?: string; reason: string }>
}

const fieldNames = ['productName', 'specification', 'shelfLife', 'batchCode', 'barcodeText'] as const
const notFoundScalars = new Set(['not_found', 'not found', '未找到', '未发现'])
const unreadableScalars = new Set(['unreadable', '无法识别', '看不清'])

function field(value: unknown): ExtractedField | undefined {
  if (value === null) return { status: 'not_found' }
  if (typeof value === 'string') {
    const text = value.trim()
    if (!text) return undefined
    const normalized = text.toLowerCase()
    if (notFoundScalars.has(normalized)) return { status: 'not_found' }
    if (unreadableScalars.has(normalized)) return { status: 'unreadable' }
    return { status: 'found', value: text }
  }
  if (!value || typeof value !== 'object') return undefined
  const item = value as Record<string, unknown>
  if (item.status !== 'found' && item.status !== 'not_found' && item.status !== 'unreadable') return undefined
  const hasValueProperty = Object.prototype.hasOwnProperty.call(item, 'value')
  const hasValue = typeof item.value === 'string' && item.value.trim().length > 0
  if (item.status === 'found' && !hasValue) return undefined
  if ((item.status === 'not_found' || item.status === 'unreadable') && hasValueProperty) return undefined
  return { status: item.status, ...(item.status === 'found' ? { value: (item.value as string).trim() } : {}) }
}

export function parseAuditExtraction(raw: unknown, source: string, role: 'reference' | 'package'): AuditExtraction {
  const text = typeof raw === 'string' ? raw.trim() : JSON.stringify(raw)
  let value: unknown
  try { value = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim()) } catch { throw new Error('extraction_parse_error') }
  if (!value || typeof value !== 'object') throw new Error('extraction_shape_error')
  const input = value as Record<string, unknown>
  const fields = Object.fromEntries(fieldNames.map(name => [name, field(input.fields && typeof input.fields === 'object' ? (input.fields as Record<string, unknown>)[name] : undefined)]))
  if (fieldNames.some(name => !fields[name])) throw new Error('extraction_fields_error')
  if (typeof input.fullText !== 'string' || !Array.isArray(input.unreadableAreas)) throw new Error('extraction_shape_error')
  const unreadableAreas = input.unreadableAreas.map(item => {
    if (!item || typeof item !== 'object' || typeof (item as { reason?: unknown }).reason !== 'string' || !(item as { reason: string }).reason.trim()) throw new Error('extraction_area_error')
    const location = (item as { location?: unknown }).location
    if (location !== undefined && (typeof location !== 'string' || !location.trim())) throw new Error('extraction_area_error')
    return { ...(typeof location === 'string' ? { location: location.trim() } : {}), reason: (item as { reason: string }).reason.trim() }
  })
  return { source, role, fields: fields as AuditExtraction['fields'], fullText: input.fullText, unreadableAreas }
}
