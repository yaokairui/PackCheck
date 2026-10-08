import { buildAuditPrompt, DEFAULT_RULES, type AuditRule } from '../../../src/auditRules.ts'
import { normalizeProviderImage } from './imageNormalization.ts'
import { parseAuditExtraction, type AuditExtraction } from './auditExtraction.ts'
import type { AuditMode, SalesChannel } from '../../../src/auditContract.ts'
import { calculateOverallStatus, parseAuditResult, type AuditResult, type AuditCheckResult } from '../../../src/auditResult.ts'
import { reconcileBarcode, zxingBarcodeDecoder, type BarcodeDecoder } from './barcodeDecoder.ts'
import { calculateAuditScore } from '../../../src/auditScore.ts'
import { evidenceSourceKey, validateAuditFieldChecks, validateBlockingConfidence } from './auditFieldValidation.ts'

export interface AiConfig {
  baseUrl: string
  model: string
  apiKey: string
  customInstructions: string
  thinkingMode?: 'disabled' | 'enabled'
}

export interface ServerAuditInput {
  imageBase64: string
  mimeType: string
  originalFilename?: string
}

export interface ServerAuditResponse {
  success: boolean
  data?: unknown
  error?: string
}

export interface AuditExtractionInput {
  imageBase64: string
  mimeType: string
  originalFilename: string
  role: 'reference' | 'package'
}
export interface AuditReviewInput { auditMode: AuditMode; productName?: string; customerName?: string; salesChannel: SalesChannel; extractions: AuditExtraction[] }

export interface AiConnectionTestResponse {
  success: boolean
  data?: { apiKeyValid: true; providerReachable: true }
  error?: string
}

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>
type RulesProvider = () => Promise<AuditRule[]>
type AuditDebugLogger = (event: string, details: Record<string, unknown>) => void
type ImageNormalizer = typeof normalizeProviderImage

const DIAGNOSTIC_PREVIEW_LIMIT = 500
export const MAX_PROVIDER_IMAGE_BYTES = 30 * 1024 * 1024
export const CONNECTION_TEST_TIMEOUT_MS = 30_000
export const AUDIT_REQUEST_TIMEOUT_MS = 120_000
export const EXTRACTION_REQUEST_TIMEOUT_MS = 60_000
export const REVIEW_REQUEST_TIMEOUT_MS = 60_000

const EXTRACTION_PROMPT = `你是包装图片文字结构化识别器。只提取图片中实际可见的信息。不得审核是否合规、提出修改意见、根据常识补全文字、自动修正错别字或猜测无法看清的内容。

只输出一个 JSON object，不输出 Markdown、解释或额外文字。必须严格使用以下完整模板：
{
  "fields": {
    "productName": { "status": "found", "value": "图片中可靠读取的示例" },
    "specification": { "status": "not_found" },
    "shelfLife": { "status": "unreadable" },
    "batchCode": { "status": "not_found" },
    "barcodeText": { "status": "not_found" }
  },
  "fullText": "图片中可可靠读取的全部文字",
  "unreadableAreas": []
}

每个 field 的值必须是 object，绝不能直接写字符串、null 或状态词。每个字段 status 只能是 found、not_found、unreadable。found 必须带非空 value；not_found 和 unreadable 不得带 value。not_found 表示图片中没有看到，unreadable 表示疑似存在但无法可靠读取。`

function reviewPrompt(input: AuditReviewInput, rules: AuditRule[]): string {
  return `你是包装审核器。请严格遵循以下输出协议：

只输出一个完整、合法的 JSON object。禁止 Markdown、代码围栏、注释、禁止输出额外解释文本、前后缀、推理过程及 correctedText。JSON 必须使用双引号包围键和字符串，不能输出尾随逗号。顶层只允许 coreChecksComplete、checks、summary 三个字段；summary 可省略，若提供必须是 string。

输出结构示例（没有需要报告的问题时）：
{
  "coreChecksComplete": true,
  "checks": [],
  "summary": "核心检查已完成"
}

单条 check 示例：
{
  "category": "wording_suggestion",
  "severity": "suggestion",
  "verificationStatus": "confirmed",
  "issue": "该处文案可以更准确",
  "suggestion": "使用更准确的描述"
}

coreChecksComplete 必须是 JSON boolean；checks 必须是 array。每条 check 必须是 object，并且必须包含非空 string 类型的 category、severity、verificationStatus、issue。category 必须逐字使用上述 5 个英文枚举值之一，只能是 field_mismatch、compliance_risk、missing_information、unreadable、wording_suggestion；严禁自行创造、翻译、复数化或替换 category。按问题本质选择：field_mismatch=审核依据与包装之间可明确比较的字段/文案不一致；compliance_risk=包装内容存在合规风险或承诺风险；missing_information=包装确实缺少应有信息；unreadable=图片中疑似有相关内容但无法可靠读取；wording_suggestion=不阻断的文案优化。不要使用任何其他分类名称（例如 product_comparison、claim、other）；无法匹配时仍须从这五项中选择最贴近的一项，不能新增值。severity 只能是 blocking、review、suggestion；verificationStatus 只能是 confirmed、needs_review。可选字段仅限 field、expected、actual、source、location、suggestion（均为 string）和 unreadable（boolean）；不适用时省略，不得输出 null、其他类型或未列出的字段。不得输出 overallStatus 或 score，由服务端确定。

checks 只允许包含需要处理、需要人工确认或建议优化的 actionable 项目。“未发现问题”“未发现绝对化用语”“未发现医疗承诺”“符合要求”“已包含必要信息”等正常完成结论不得生成 check，更不得生成 review。缺失或不确定的结构不要猜测，也不要将正常完成结果转成 review。

审核模式：${input.auditMode}；产品：${input.productName ?? ''}；客户：${input.customerName ?? ''}；销售渠道：${input.salesChannel}。reference 是审核依据，package 是最终包装。比较核心字段和完整文案，明确差异使用 field_mismatch、expected、actual、severity=blocking、verificationStatus=confirmed。barcodeText 只能使用 fields.barcodeText.status=found 的结构化值，不得从 fullText 推断条码。仅 document 模式不要制造 expected/actual。启用规则：${JSON.stringify(rules)}。输入识别结果：${JSON.stringify(input.extractions)}。`
}

interface ReviewValidationIssue {
  path: string
  code: 'invalid_json' | 'invalid_type' | 'invalid_enum' | 'missing_required_field' | 'invalid_value' | 'unknown_field'
  expectedType?: string
  actualType?: string
  allowedValues?: string[]
}

class AuditReviewValidationError extends Error {
  readonly issues: ReviewValidationIssue[]

  constructor(issues: ReviewValidationIssue[]) {
    super('audit_result_parse_error')
    this.name = 'AuditReviewValidationError'
    this.issues = issues
  }
}

function valueType(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function parseStrictReview(raw: string): AuditResult {
  let value: unknown
  try { value = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim()) } catch { throw new AuditReviewValidationError([{ path: '$', code: 'invalid_json' }]) }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AuditReviewValidationError([{ path: '$', code: 'invalid_type', expectedType: 'object', actualType: valueType(value) }])
  const data = value as Record<string, unknown>
  const issues: ReviewValidationIssue[] = []
  const topLevelFields = new Set(['coreChecksComplete', 'checks', 'summary', 'score', 'overallStatus'])
  const pathSegment = (key: string) => /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key) ? key : '<unknown>'
  for (const key of Object.keys(data)) if (!topLevelFields.has(key)) issues.push({ path: `$.${pathSegment(key)}`, code: 'unknown_field' })

  if (!Object.hasOwn(data, 'checks')) issues.push({ path: 'checks', code: 'missing_required_field' })
  else if (!Array.isArray(data.checks)) issues.push({ path: 'checks', code: 'invalid_type', expectedType: 'array', actualType: valueType(data.checks) })
  if (!Object.hasOwn(data, 'coreChecksComplete')) issues.push({ path: 'coreChecksComplete', code: 'missing_required_field' })
  else if (typeof data.coreChecksComplete !== 'boolean') issues.push({ path: 'coreChecksComplete', code: 'invalid_type', expectedType: 'boolean', actualType: valueType(data.coreChecksComplete) })
  if (Object.hasOwn(data, 'summary') && typeof data.summary !== 'string') issues.push({ path: 'summary', code: 'invalid_type', expectedType: 'string', actualType: valueType(data.summary) })

  const enums: Record<string, string[]> = {
    category: ['field_mismatch', 'compliance_risk', 'missing_information', 'unreadable', 'wording_suggestion'],
    severity: ['blocking', 'review', 'suggestion'],
    verificationStatus: ['confirmed', 'needs_review'],
  }
  const requiredFields = ['category', 'severity', 'verificationStatus', 'issue']
  const optionalStringFields = ['field', 'expected', 'actual', 'source', 'location', 'suggestion']
  const allowedCheckFields = new Set([...requiredFields, ...optionalStringFields, 'unreadable'])
  if (Array.isArray(data.checks)) {
    for (const [index, check] of data.checks.entries()) {
      const path = `checks[${index}]`
      if (!check || typeof check !== 'object' || Array.isArray(check)) {
        issues.push({ path, code: 'invalid_type', expectedType: 'object', actualType: valueType(check) })
        continue
      }
      const item = check as Record<string, unknown>
      for (const key of Object.keys(item)) if (!allowedCheckFields.has(key)) issues.push({ path: `${path}.${pathSegment(key)}`, code: 'unknown_field' })
      for (const field of requiredFields) {
        const fieldPath = `${path}.${field}`
        if (!Object.hasOwn(item, field)) {
          issues.push({ path: fieldPath, code: 'missing_required_field' })
          continue
        }
        const fieldValue = item[field]
        if (typeof fieldValue !== 'string') {
          issues.push({ path: fieldPath, code: 'invalid_type', expectedType: 'string', actualType: valueType(fieldValue) })
        } else if (enums[field] && !enums[field].includes(fieldValue)) {
          const safeEnumToken = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(fieldValue) ? fieldValue : undefined
          issues.push({ path: fieldPath, code: 'invalid_enum', allowedValues: enums[field], ...(safeEnumToken ? { actualEnum: safeEnumToken } : {}) })
        } else if (field === 'issue' && !fieldValue.trim()) {
          issues.push({ path: fieldPath, code: 'invalid_value', expectedType: 'non-empty string', actualType: 'string' })
        }
      }
      for (const field of optionalStringFields) {
        if (Object.hasOwn(item, field) && typeof item[field] !== 'string') issues.push({ path: `${path}.${field}`, code: 'invalid_type', expectedType: 'string', actualType: valueType(item[field]) })
      }
      if (Object.hasOwn(item, 'unreadable') && typeof item.unreadable !== 'boolean') issues.push({ path: `${path}.unreadable`, code: 'invalid_type', expectedType: 'boolean', actualType: valueType(item.unreadable) })
    }
  }
  if (issues.length) throw new AuditReviewValidationError(issues)
  return parseAuditResult(raw)
}

function unreadableChecks(extractions: AuditExtraction[]): AuditCheckResult[] {
  const checks: AuditCheckResult[] = []
  for (const extraction of extractions) {
    for (const [field, value] of Object.entries(extraction.fields)) if (value.status === 'unreadable') checks.push({ category: 'unreadable', field, source: extraction.source, severity: 'review', verificationStatus: 'needs_review', issue: '该字段无法可靠读取，需要人工确认', unreadable: true })
    for (const area of extraction.unreadableAreas) checks.push({ category: 'unreadable', source: extraction.source, location: area.location, severity: 'review', verificationStatus: 'needs_review', issue: area.reason, unreadable: true })
  }
  return checks
}

function deterministicBarcodeMismatch(input: AuditReviewInput, checks: AuditCheckResult[]): AuditCheckResult[] {
  const barcodeUnreadable = checks.filter(check => check.field === 'barcodeText' && check.category === 'unreadable')
  const withoutProviderBarcodeChecks = checks.filter(check => check.field !== 'barcodeText')
  if (input.auditMode !== 'comparison') return [...withoutProviderBarcodeChecks, ...barcodeUnreadable]
  const collect = (role: AuditExtraction['role']) => input.extractions.flatMap((item, index) => {
    if (item.role !== role) return []
    const value = item.fields.barcodeText
    return value.status === 'found' && value.value ? [{ source: evidenceSourceKey(item, index), value: value.value.trim() }] : []
  })
  const referenceValues = collect('reference')
  const packageValues = collect('package')
  const summarize = (values: typeof referenceValues) => {
    const bySource = new Map<string, Set<string>>()
    for (const item of values) {
      const sourceValues = bySource.get(item.source) ?? new Set<string>()
      sourceValues.add(item.value)
      bySource.set(item.source, sourceValues)
    }
    const distinct = [...new Set(values.map(item => item.value))]
    return { distinct, sourceCount: bySource.size, conflict: distinct.length > 1 || [...bySource.values()].some(sourceValues => sourceValues.size > 1) }
  }
  const referenceEvidence = summarize(referenceValues)
  const packageEvidence = summarize(packageValues)
  const referenceDistinct = referenceEvidence.distinct
  const packageDistinct = packageEvidence.distinct
  const unresolved = (expected?: string, actual?: string) => ({ category: 'unreadable' as const, field: 'barcodeText', severity: 'review' as const, verificationStatus: 'needs_review' as const, ...(expected ? { expected } : {}), ...(actual ? { actual } : {}), issue: '实际包装条码未能可靠确认，请人工核对', unreadable: true })
  if (!referenceDistinct.length) {
    if (packageDistinct.length || barcodeUnreadable.length || checks.some(check => check.field === 'barcodeText')) {
      return [...withoutProviderBarcodeChecks, unresolved(undefined, packageDistinct.join(' / ') || undefined)]
    }
    return withoutProviderBarcodeChecks
  }
  if (referenceEvidence.conflict || packageEvidence.conflict) return [...withoutProviderBarcodeChecks, unresolved(referenceDistinct.join(' / '), packageDistinct.join(' / '))]
  const expected = referenceDistinct[0]
  const packageFieldCount = input.extractions.filter(item => item.role === 'package').length
  if (!packageDistinct.length) {
    if (packageFieldCount) return [...withoutProviderBarcodeChecks, unresolved(expected)]
    return [...withoutProviderBarcodeChecks, ...barcodeUnreadable]
  }
  const actual = packageDistinct[0]
  if (expected === actual) return barcodeUnreadable.length
    ? [...withoutProviderBarcodeChecks, unresolved(expected, actual)]
    : withoutProviderBarcodeChecks
  if (barcodeUnreadable.length) return [...withoutProviderBarcodeChecks, unresolved(expected, actual)]
  if (referenceEvidence.sourceCount >= 2 && packageEvidence.sourceCount >= 2) {
    return [...withoutProviderBarcodeChecks, { category: 'field_mismatch', field: 'barcodeText', severity: 'blocking', verificationStatus: 'confirmed', expected, actual, issue: '包装条码与审核依据不一致', suggestion: '请核对并修改，使包装条码与审核依据一致' }]
  }
  return [...withoutProviderBarcodeChecks, { category: 'field_mismatch', field: 'barcodeText', severity: 'review', verificationStatus: 'needs_review', expected, actual, issue: '审核依据或包装侧缺少多张独立图片的一致条码证据，请人工核对' }]
}

function estimateBase64Bytes(value: string): number {
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0
  return Math.floor((value.length * 3) / 4) - padding
}

function contentType(content: unknown): string {
  if (Array.isArray(content)) return 'array'
  if (content === null) return 'null'
  return typeof content
}

function redactedPreview(value: unknown, apiKey?: string): string {
  let serialized: string | undefined
  try {
    serialized = typeof value === 'string' ? value : JSON.stringify(value)
  } catch {
    serialized = '[unserializable content]'
  }
  const preview = (serialized ?? String(value))
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [redacted]')
    .replace(/data:[^\s,"']+;base64,[A-Za-z0-9+/=]+/gi, '[redacted data URL]')
    .replace(/"imageBase64"\s*:\s*"[^"]*"/gi, '"imageBase64":"[redacted]"')
    .replace(/(["']?reasoning_content["']?\s*[:=]\s*)[\s\S]*/i, '$1[redacted]')
  return (apiKey ? preview.split(apiKey).join('[redacted]') : preview).slice(0, DIAGNOSTIC_PREVIEW_LIMIT)
}

function providerRequestId(headers: Headers): string | undefined {
  return headers.get('x-request-id') ?? headers.get('request-id') ?? headers.get('x-requestid') ?? undefined
}

function usageMetadata(usage: unknown): Record<string, number> | undefined {
  if (!usage || typeof usage !== 'object') return undefined
  const source = usage as Record<string, unknown>
  const entries = [['promptTokens', source.prompt_tokens], ['completionTokens', source.completion_tokens], ['totalTokens', source.total_tokens]]
    .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]))
  return entries.length ? Object.fromEntries(entries) : undefined
}

function classifyAuditContent(value: string): 'markdown_fenced_json' | 'prose_wrapped_json' | 'truncated_json' | 'json_parse_failed' | 'unsupported_json_shape' | 'valid_structured_json' {
  const trimmed = value.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.test(trimmed)
  const candidate = fenced ? trimmed.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim() : trimmed
  let parsed: unknown
  try { parsed = JSON.parse(candidate) } catch {
    if (/^[{[]/.test(candidate) && !/[}\]]\s*$/.test(candidate)) return 'truncated_json'
    if (!fenced && /[{[]/.test(candidate) && /[}\]]/.test(candidate)) return 'prose_wrapped_json'
    return 'json_parse_failed'
  }
  if (fenced) return 'markdown_fenced_json'
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 'unsupported_json_shape'
  const record = parsed as Record<string, unknown>
  return ['violations', 'suggestions', 'correctedText', 'fallbackText', 'rawResponse'].some(key => key in record)
    ? 'valid_structured_json'
    : 'unsupported_json_shape'
}

function textLength(content: unknown): number {
  if (typeof content === 'string') return content.length
  if (!Array.isArray(content)) return 0
  return content.reduce((length, part) => (
    part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
      ? length + (part as { text: string }).text.length
      : length
  ), 0)
}

function extractTextContent(content: unknown): string | undefined {
  if (typeof content === 'string') return content.trim() ? content : undefined
  if (!Array.isArray(content)) return undefined
  const text = content
    .filter((part): part is { type: 'text'; text: string } => (
      Boolean(part) && typeof part === 'object' &&
      (part as { type?: unknown }).type === 'text' &&
      typeof (part as { text?: unknown }).text === 'string'
    ))
    .map(part => part.text.trim())
    .filter(Boolean)
    .join('\n\n')
  return text || undefined
}

function extractionFieldTypes(text: string): Record<string, string> | undefined {
  try {
    const parsed = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim())
    if (!parsed || typeof parsed !== 'object' || !('fields' in parsed) || !(parsed as { fields?: unknown }).fields || typeof (parsed as { fields?: unknown }).fields !== 'object') return undefined
    const fields = (parsed as { fields: Record<string, unknown> }).fields
    return Object.fromEntries(['productName', 'specification', 'shelfLife', 'batchCode', 'barcodeText'].map(name => {
      const value = fields[name]
      return [name, value === undefined ? 'missing' : value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value]
    }))
  } catch { return undefined }
}

function reviewJsonShape(text: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim())
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { topLevelType: Array.isArray(value) ? 'array' : typeof value }
    const keys = Object.keys(value as Record<string, unknown>)
    const knownKeys = new Set(['coreChecksComplete', 'checks', 'summary', 'score', 'overallStatus'])
    return { topLevelType: 'object', topLevelKeys: keys.filter(key => knownKeys.has(key)).sort(), unknownTopLevelFieldCount: keys.filter(key => !knownKeys.has(key)).length }
  } catch { return { topLevelType: 'invalid_json' } }
}

function defaultDebugLogger(event: string, details: Record<string, unknown>): void {
  const isDevelopment = process.env.NODE_ENV === 'development' || process.env.npm_lifecycle_event === 'dev'
  if (isDevelopment) {
    console.debug(`[auditService] ${event}`, details)
    return
  }
  console.warn(`[auditService] ${event}`, details)
}

function providerUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/$/, '')}/chat/completions`
}

export function createOpenAiAuditService(
  config: AiConfig,
  fetchImpl: FetchLike = fetch,
  rulesProvider: RulesProvider = async () => DEFAULT_RULES.map(rule => ({ ...rule })),
  connectionTimeoutMs = CONNECTION_TEST_TIMEOUT_MS,
  debugLogger: AuditDebugLogger = defaultDebugLogger,
  auditTimeoutMs = AUDIT_REQUEST_TIMEOUT_MS,
  imageNormalizer: ImageNormalizer = normalizeProviderImage,
  barcodeDecoder: BarcodeDecoder = zxingBarcodeDecoder,
): { audit(input: ServerAuditInput): Promise<ServerAuditResponse>; extractAuditImage(input: AuditExtractionInput): Promise<AuditExtraction>; reviewAuditExtractions(input: AuditReviewInput): Promise<AuditResult>; testConnection(): Promise<AiConnectionTestResponse> } {
  return {
    async reviewAuditExtractions(input) {
      if (!config.apiKey || !config.baseUrl || !config.model) throw new Error('authentication_error')
      const rules = (await rulesProvider()).filter(rule => rule.enabled)
      const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), REVIEW_REQUEST_TIMEOUT_MS)
      try {
        const requestBody = { model: config.model, messages: [{ role: 'user', content: reviewPrompt(input, rules) }], temperature: 0, max_tokens: 2600, ...(config.thinkingMode ? { thinking: { type: config.thinkingMode } } : {}) }
        const response = await fetchImpl(providerUrl(config.baseUrl), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` }, body: JSON.stringify(requestBody), signal: controller.signal })
        if (!response.ok) throw new Error(response.status === 408 || response.status === 429 || response.status === 504 ? 'timeout_error' : 'request_error')
        let payload: { choices?: Array<{ message?: { content?: unknown; reasoning_content?: unknown }; finish_reason?: unknown }> }
        try { payload = await response.json() } catch {
          debugLogger('audit_review_provider_parse_failure', { status: response.status, model: config.model, phase: 'provider_response_json', ...(config.thinkingMode ? { thinkingMode: config.thinkingMode } : {}), providerRequestId: providerRequestId(response.headers) })
          throw new Error('audit_result_parse_error')
        }
        const choice = payload.choices?.[0]
        const content = choice?.message?.content
        const finishReason = typeof choice?.finish_reason === 'string' ? choice.finish_reason : undefined
        const hasReasoningContent = Boolean(choice?.message?.reasoning_content)
        if (finishReason === 'length') {
          debugLogger('audit_review_provider_output_truncated', { status: response.status, model: config.model, finishReason, contentLength: textLength(content), hasReasoningContent, ...(config.thinkingMode ? { thinkingMode: config.thinkingMode } : {}), providerRequestId: providerRequestId(response.headers) })
          throw new Error('provider_output_truncated')
        }
        const text = extractTextContent(content)
        if (!text) {
          debugLogger('audit_review_provider_empty_content', { status: response.status, model: config.model, finishReason, contentLength: textLength(content), hasReasoningContent, ...(config.thinkingMode ? { thinkingMode: config.thinkingMode } : {}), providerRequestId: providerRequestId(response.headers) })
          throw new Error('empty_content')
        }
        let parsed: AuditResult
        try { parsed = parseStrictReview(text) } catch (error) {
          const validationIssues = error instanceof AuditReviewValidationError ? error.issues : [{ path: '$', code: 'invalid_protocol' }]
          debugLogger('audit_review_parse_failure', { status: response.status, model: config.model, phase: 'audit_result_parse', finishReason, contentLength: textLength(content), hasReasoningContent, ...reviewJsonShape(text), validationErrorCount: validationIssues.length, validationErrors: validationIssues.slice(0, 30), ...(config.thinkingMode ? { thinkingMode: config.thinkingMode } : {}), providerRequestId: providerRequestId(response.headers) })
          throw error
        }
        const additions = unreadableChecks(input.extractions).filter(extra => !parsed.checks?.some(existing => existing.category === extra.category && existing.source === extra.source && existing.field === extra.field && existing.location === extra.location))
        const fieldValidatedChecks = validateAuditFieldChecks(input.extractions, [...(parsed.checks ?? []), ...additions])
        const checks = validateBlockingConfidence(deterministicBarcodeMismatch(input, fieldValidatedChecks), input.extractions)
        const hasRequiredInputs = input.auditMode === 'document' ? input.extractions.some(item => item.role === 'reference') : input.extractions.some(item => item.role === 'reference') && input.extractions.some(item => item.role === 'package')
        const coreChecksComplete = parsed.coreChecksComplete === true && hasRequiredInputs
        const overallStatus = calculateOverallStatus({ coreChecksComplete, checks })
        const score = calculateAuditScore({ checks, coreChecksComplete, overallStatus })
        return { ...parsed, checks, coreChecksComplete, overallStatus, score }
      } catch (error) { if (error instanceof DOMException && error.name === 'AbortError') throw new Error('timeout_error'); if (error instanceof Error) throw error; throw new Error('request_error') } finally { clearTimeout(timeout) }
    },
    async extractAuditImage(input) {
      if (!config.apiKey || !config.baseUrl || !config.model) throw new Error('authentication_error')
      if (estimateBase64Bytes(input.imageBase64) > MAX_PROVIDER_IMAGE_BYTES) throw new Error('image_payload_too_large')
      let normalizedImage
      try { normalizedImage = await imageNormalizer(input.imageBase64, input.mimeType) } catch { throw new Error('invalid_image_content') }
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), EXTRACTION_REQUEST_TIMEOUT_MS)
      try {
        const requestBody = {
          model: config.model,
          messages: [{ role: 'user' as const, content: [
            { type: 'text' as const, text: EXTRACTION_PROMPT },
            { type: 'image_url' as const, image_url: { url: `data:${normalizedImage.mimeType};base64,${normalizedImage.base64}` } },
          ] }],
          temperature: 0,
          max_tokens: 4096,
          ...(config.thinkingMode ? { thinking: { type: config.thinkingMode } } : {}),
        }
        const barcodePromise = barcodeDecoder.decode(input.imageBase64, input.mimeType)
          .then(decoded => ({ decoded, failure: undefined as string | undefined }))
          .catch(error => ({ decoded: [], failure: error instanceof Error ? error.message : 'decoder_error' }))
        const response = await fetchImpl(providerUrl(config.baseUrl), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        })
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) throw new Error('authentication_error')
          if (response.status === 408 || response.status === 429 || response.status === 504) throw new Error('timeout_error')
          throw new Error('request_error')
        }
        let payload: { choices?: Array<{ message?: { content?: unknown; reasoning_content?: unknown }; finish_reason?: unknown }> }
        try { payload = await response.json() } catch {
          debugLogger('audit_extraction_provider_parse_failure', { status: response.status, model: config.model, category: 'parse_error', providerRequestId: providerRequestId(response.headers) })
          throw new Error('parse_error')
        }
        const choice = payload.choices?.[0]
        const content = choice?.message?.content
        const finishReason = typeof choice?.finish_reason === 'string' ? choice.finish_reason : undefined
        const hasReasoningContent = Boolean(choice?.message?.reasoning_content)
        if (finishReason === 'length') {
          debugLogger('audit_extraction_provider_output_truncated', {
            status: response.status,
            model: config.model,
            finishReason,
            contentLength: textLength(content),
            hasReasoningContent,
            ...(config.thinkingMode ? { thinkingMode: config.thinkingMode } : {}),
            providerRequestId: providerRequestId(response.headers),
          })
          throw new Error('provider_output_truncated')
        }
        const text = extractTextContent(content)
        if (!text) {
          debugLogger('audit_extraction_provider_empty_content', {
            status: response.status,
            model: config.model,
            finishReason,
            contentLength: textLength(content),
            hasReasoningContent,
            ...(config.thinkingMode ? { thinkingMode: config.thinkingMode } : {}),
            providerRequestId: providerRequestId(response.headers),
          })
          throw new Error('parse_error')
        }
        try {
          const extraction = parseAuditExtraction(text, input.originalFilename, input.role)
          const barcodeResult = await barcodePromise
          if (barcodeResult.failure) {
            debugLogger('audit_barcode_reconcile', { outcome: 'decoder_failure', format: undefined, candidateCount: 0, decoderFailureCategory: barcodeResult.failure })
            if (extraction.fields.barcodeText.status === 'found') extraction.fields.barcodeText = { status: 'unreadable' }
          }
          else {
            const reconciled = reconcileBarcode(barcodeResult.decoded, extraction.fields.barcodeText, input.role)
            debugLogger('audit_barcode_reconcile', { outcome: reconciled.status, format: barcodeResult.decoded.length === 1 ? barcodeResult.decoded[0].format : undefined, candidateCount: barcodeResult.decoded.length, decoderFailureCategory: undefined })
            extraction.fields.barcodeText = reconciled
          }
          return extraction
        } catch (error) {
          const fieldTypes = extractionFieldTypes(text)
          debugLogger('audit_extraction_parse_failure', {
            status: response.status,
            model: config.model,
            category: error instanceof Error ? error.message : 'parse_error',
            finishReason,
            contentLength: textLength(content),
            hasReasoningContent,
            ...(config.thinkingMode ? { thinkingMode: config.thinkingMode } : {}),
            providerRequestId: providerRequestId(response.headers),
            ...(fieldTypes ? { fieldTypes } : {}),
          })
          throw error
        }
      } catch (error) {
        if (error instanceof Error && ['authentication_error', 'timeout_error', 'request_error', 'parse_error', 'provider_output_truncated', 'invalid_image_content', 'extraction_parse_error', 'extraction_shape_error', 'extraction_fields_error', 'extraction_area_error'].includes(error.message)) throw error
        if (error instanceof DOMException && error.name === 'AbortError') throw new Error('timeout_error')
        throw new Error('request_error')
      } finally { clearTimeout(timeout) }
    },
    async testConnection() {
      if (!config.apiKey || !config.baseUrl || !config.model) return { success: false, error: 'authentication_error' }
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), connectionTimeoutMs)
      try {
        const response = await fetchImpl(providerUrl(config.baseUrl), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
          body: JSON.stringify({
            model: config.model,
            messages: [{ role: 'user', content: 'Reply with OK.' }],
            temperature: 0,
            max_tokens: 10,
          }),
          signal: controller.signal,
        })
        if (response.status === 401 || response.status === 403) return { success: false, error: 'authentication_error' }
        if (response.status === 402 || response.status === 429) return { success: false, error: 'quota_error' }
        if (response.status === 408 || response.status === 504) return { success: false, error: 'timeout_error' }
        if (!response.ok) return { success: false, error: 'request_error' }
        let result: { choices?: Array<{ message?: { content?: unknown } }> }
        try { result = await response.json() } catch { return { success: false, error: 'parse_error' } }
        if (!Array.isArray(result.choices) || result.choices.length === 0) return { success: false, error: 'empty_response' }
        return { success: true, data: { apiKeyValid: true, providerReachable: true } }
      } catch (error) {
        return { success: false, error: error instanceof DOMException && error.name === 'AbortError' ? 'timeout_error' : 'request_error' }
      } finally {
        clearTimeout(timeout)
      }
    },
    async audit(input) {
      if (!config.apiKey || !config.baseUrl || !config.model) {
        return { success: false, error: 'AI provider is not configured' }
      }

      const estimatedBytes = estimateBase64Bytes(input.imageBase64)
      const imageDiagnostics = {
        estimatedBytes,
        base64Length: input.imageBase64.length,
        mimeType: input.mimeType,
      }
      if (estimatedBytes > MAX_PROVIDER_IMAGE_BYTES) {
        debugLogger('audit_image_payload', { category: 'image_payload_rejected', ...imageDiagnostics })
        return { success: false, error: 'image_payload_too_large' }
      }
      debugLogger('audit_image_payload', { category: 'image_payload', ...imageDiagnostics })

      let normalizedImage
      try {
        normalizedImage = await imageNormalizer(input.imageBase64, input.mimeType)
      } catch {
        debugLogger('audit_image_normalization_failed', { category: 'invalid_image_content', ...imageDiagnostics })
        return { success: false, error: 'invalid_image_content' }
      }
      debugLogger('audit_image_normalized', {
        originalBytes: normalizedImage.originalBytes,
        normalizedBytes: normalizedImage.normalizedBytes,
        originalWidth: normalizedImage.originalWidth,
        originalHeight: normalizedImage.originalHeight,
        normalizedWidth: normalizedImage.width,
        normalizedHeight: normalizedImage.height,
        resized: normalizedImage.resized,
        originalMimeType: input.mimeType,
        normalizedMimeType: normalizedImage.mimeType,
      })

      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), auditTimeoutMs)
      try {
        let rules: AuditRule[]
        try {
          rules = await rulesProvider()
        } catch {
          return { success: false, error: 'Shared rules are unavailable' }
        }
        const response = await fetchImpl(providerUrl(config.baseUrl), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            messages: [{
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: buildAuditPrompt(rules, config.customInstructions),
                },
                {
                  type: 'image_url',
                  image_url: { url: `data:${normalizedImage.mimeType};base64,${normalizedImage.base64}` },
                },
              ],
            }],
            temperature: 0.3,
            max_tokens: 16_000,
          }),
          signal: controller.signal,
        })

        const providerResponseClone = response.ok ? response.clone() : undefined
        const providerErrorBody = response.ok ? undefined : await response.text()
        const providerFailureDetails = (category: string) => ({
          status: response.status,
          category,
          ...(providerErrorBody ? { responsePreview: redactedPreview(providerErrorBody, config.apiKey) } : {}),
        })
        if (response.status === 401 || response.status === 403) {
          debugLogger('provider_failure', providerFailureDetails('authentication_error'))
          return { success: false, error: 'authentication_error' }
        }
        if (response.status === 402 || response.status === 429) {
          debugLogger('provider_failure', providerFailureDetails('quota_error'))
          return { success: false, error: 'quota_error' }
        }
        if (response.status === 408 || response.status === 504) {
          debugLogger('provider_failure', providerFailureDetails('timeout_error'))
          return { success: false, error: 'timeout_error' }
        }
        if (response.status === 400) {
          if (/does not support image|image.+not supported|vision.+not supported/i.test(providerErrorBody ?? '')) {
            debugLogger('provider_failure', providerFailureDetails('vision_model_required'))
            return { success: false, error: 'vision_model_required' }
          }
        }
        if (!response.ok) {
          debugLogger('provider_failure', providerFailureDetails('request_error'))
          return { success: false, error: `AI provider request failed (${response.status})` }
        }

        let result: { choices?: Array<{ message?: { content?: unknown; reasoning_content?: unknown }; finish_reason?: unknown }>; usage?: unknown }
        try { result = await response.json() } catch (error) {
          const isTimeout = error instanceof DOMException && error.name === 'AbortError'
          let responsePreview: string | undefined
          try { responsePreview = providerResponseClone ? redactedPreview(await providerResponseClone.text(), config.apiKey) : undefined } catch { /* Keep diagnostics metadata-only if the clone cannot be read. */ }
          debugLogger('audit_result_parse_failure', {
            status: response.status,
            responseContentType: response.headers.get('content-type') ?? undefined,
            responseContentLength: response.headers.get('content-length') ?? undefined,
            providerRequestId: providerRequestId(response.headers),
            parseStage: 'provider_response_json',
            category: isTimeout ? 'timeout_error' : 'parse_error',
            errorName: error instanceof Error ? error.name : contentType(error),
            errorPreview: redactedPreview(error instanceof Error ? error.message : error, config.apiKey),
            ...(responsePreview ? { responsePreview } : {}),
          })
          return { success: false, error: isTimeout ? 'timeout_error' : 'parse_error' }
        }
        const choice = result.choices?.[0]
        const content = choice?.message?.content
        const hasReasoningContent = Boolean(choice?.message?.reasoning_content)
        const finishReason = typeof choice?.finish_reason === 'string' ? choice.finish_reason : undefined
        const textContent = extractTextContent(content)
        if (finishReason === 'length') {
          debugLogger('abnormal_provider_content', {
            status: response.status,
            choicesLength: Array.isArray(result.choices) ? result.choices.length : 0,
            contentType: contentType(content),
            contentLength: textLength(content),
            finishReason,
            hasReasoningContent,
          })
          return { success: false, error: 'output_truncated' }
        }
        if (!textContent) {
          debugLogger('abnormal_provider_content', {
            status: response.status,
            choicesLength: Array.isArray(result.choices) ? result.choices.length : 0,
            contentType: contentType(content),
            contentLength: textLength(content),
            finishReason,
            hasReasoningContent,
          })
          return { success: false, error: 'AI provider response was malformed' }
        }

        const parseCategory = classifyAuditContent(textContent)
        if (parseCategory !== 'valid_structured_json') {
          debugLogger('audit_result_parse_diagnostic', {
            status: response.status,
            finishReason,
            contentLength: textContent.length,
            contentPreview: redactedPreview(textContent, config.apiKey),
            hasMarkdownCodeFence: /```/.test(textContent),
            parseCategory,
            ...(usageMetadata(result.usage) ? { usage: usageMetadata(result.usage) } : {}),
          })
        }

        return { success: true, data: parseAuditResult(textContent) }
      } catch (error) {
        const isTimeout = error instanceof DOMException && error.name === 'AbortError'
        debugLogger('provider_exception', {
          category: isTimeout ? 'timeout_error' : 'request_error',
          errorName: error instanceof Error ? error.name : contentType(error),
          errorPreview: redactedPreview(error instanceof Error ? error.message : error, config.apiKey),
        })
        return { success: false, error: isTimeout ? 'timeout_error' : 'AI provider request failed' }
      } finally {
        clearTimeout(timeout)
      }
    },
  }
}
