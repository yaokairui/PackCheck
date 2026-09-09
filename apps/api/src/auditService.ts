import { buildAuditPrompt, DEFAULT_RULES, type AuditRule } from '../../../src/auditRules.ts'
import { parseAuditResult } from '../../../src/auditResult.ts'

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

const DIAGNOSTIC_PREVIEW_LIMIT = 2_000

function contentType(content: unknown): string {
  if (Array.isArray(content)) return 'array'
  if (content === null) return 'null'
  return typeof content
}

function boundedPreview(value: unknown): string {
  let serialized: string | undefined
  try {
    serialized = typeof value === 'string' ? value : JSON.stringify(value)
  } catch {
    serialized = '[unserializable content]'
  }
  return (serialized ?? String(value)).slice(0, DIAGNOSTIC_PREVIEW_LIMIT)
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
  if (isDevelopment) console.debug(`[auditService] ${event}`, details)
}

function providerUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/$/, '')}/chat/completions`
}

export function createOpenAiAuditService(
  config: AiConfig,
  fetchImpl: FetchLike = fetch,
  rulesProvider: RulesProvider = async () => DEFAULT_RULES.map(rule => ({ ...rule })),
  requestTimeoutMs = 30_000,
  debugLogger: AuditDebugLogger = defaultDebugLogger,
): { audit(input: ServerAuditInput): Promise<ServerAuditResponse>; testConnection(): Promise<AiConnectionTestResponse> } {
  return {
    async testConnection() {
      if (!config.apiKey || !config.baseUrl || !config.model) return { success: false, error: 'authentication_error' }
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), requestTimeoutMs)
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

      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), requestTimeoutMs)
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
                  image_url: { url: `data:${input.mimeType};base64,${input.imageBase64}` },
                },
              ],
            }],
            temperature: 0.3,
            max_tokens: 4000,
          }),
          signal: controller.signal,
        })

        if (response.status === 401 || response.status === 403) {
          debugLogger('provider_failure', { status: response.status })
          return { success: false, error: 'authentication_error' }
        }
        if (response.status === 402 || response.status === 429) {
          debugLogger('provider_failure', { status: response.status })
          return { success: false, error: 'quota_error' }
        }
        if (response.status === 408 || response.status === 504) {
          debugLogger('provider_failure', { status: response.status })
          return { success: false, error: 'timeout_error' }
        }
        if (response.status === 400) {
          const body = await response.text()
          debugLogger('provider_failure', { status: response.status, responsePreview: body.slice(0, DIAGNOSTIC_PREVIEW_LIMIT) })
          if (/does not support image|image.+not supported|vision.+not supported/i.test(body)) {
            return { success: false, error: 'vision_model_required' }
          }
        }
        if (!response.ok) {
          debugLogger('provider_failure', { status: response.status })
          return { success: false, error: `AI provider request failed (${response.status})` }
        }

        let result: { choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }> }
        try { result = await response.json() } catch { return { success: false, error: 'parse_error' } }
        const choice = result.choices?.[0]
        const content = choice?.message?.content
        const finishReason = typeof choice?.finish_reason === 'string' ? choice.finish_reason : undefined
        const textContent = extractTextContent(content)
        if (finishReason === 'length') {
          debugLogger('abnormal_provider_content', {
            status: response.status,
            choicesLength: Array.isArray(result.choices) ? result.choices.length : 0,
            contentType: contentType(content),
            contentPreview: boundedPreview(content),
            finishReason,
          })
          return { success: false, error: 'output_truncated' }
        }
        if (!textContent) {
          debugLogger('abnormal_provider_content', {
            status: response.status,
            choicesLength: Array.isArray(result.choices) ? result.choices.length : 0,
            contentType: contentType(content),
            contentPreview: boundedPreview(content),
            finishReason,
          })
          return { success: false, error: 'AI provider response was malformed' }
        }

        return { success: true, data: parseAuditResult(textContent) }
      } catch (error) {
        return { success: false, error: error instanceof DOMException && error.name === 'AbortError' ? 'timeout_error' : 'AI provider request failed' }
      } finally {
        clearTimeout(timeout)
      }
    },
  }
}
