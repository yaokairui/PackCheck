import { buildAuditPrompt, DEFAULT_RULES, type AuditRule } from '../../../src/auditRules.ts'
import { parseAuditResult } from '../../../src/auditResult.ts'
import { normalizeProviderImage } from './imageNormalization.ts'

export interface AiConfig {
  baseUrl: string
  model: string
  apiKey: string
  customInstructions: string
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
): { audit(input: ServerAuditInput): Promise<ServerAuditResponse>; testConnection(): Promise<AiConnectionTestResponse> } {
  return {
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
