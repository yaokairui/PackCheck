import { buildAuditPrompt, DEFAULT_RULES } from '../../../src/auditRules.ts'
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

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

function providerUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/$/, '')}/chat/completions`
}

export function createOpenAiAuditService(
  config: AiConfig,
  fetchImpl: FetchLike = fetch,
): { audit(input: ServerAuditInput): Promise<ServerAuditResponse> } {
  return {
    async audit(input) {
      if (!config.apiKey || !config.baseUrl || !config.model) {
        return { success: false, error: 'AI provider is not configured' }
      }

      try {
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
                  text: buildAuditPrompt(DEFAULT_RULES, config.customInstructions),
                },
                {
                  type: 'image_url',
                  image_url: { url: `data:${input.mimeType};base64,${input.imageBase64}` },
                },
              ],
            }],
            temperature: 0.3,
            max_tokens: 2000,
          }),
        })

        if (!response.ok) {
          return { success: false, error: `AI provider request failed (${response.status})` }
        }

        const result = await response.json() as {
          choices?: Array<{ message?: { content?: unknown } }>
        }
        const content = result.choices?.[0]?.message?.content
        if (typeof content !== 'string' && (!content || typeof content !== 'object')) {
          return { success: false, error: 'AI provider response was malformed' }
        }

        return { success: true, data: parseAuditResult(content) }
      } catch {
        return { success: false, error: 'AI provider request failed' }
      }
    },
  }
}
