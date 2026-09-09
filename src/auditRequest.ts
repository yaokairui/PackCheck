import type { APIConfig } from './apiConfig.ts'
import { buildAuditPrompt } from './auditRules.ts'

interface AuditRequest {
  url: string
  body: {
    model: string
    messages: Array<{
      role: 'user'
      content: Array<Record<string, unknown>>
    }>
    temperature: number
    max_tokens: number
  }
}

export function buildAuditRequest(
  config: APIConfig,
  imageBase64: string,
  mimeType = 'image/png',
): AuditRequest {
  return {
    url: `${config.baseUrl.replace(/\/$/, '')}/chat/completions`,
    body: {
      model: config.model,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: buildAuditPrompt(config.rules, config.customInstructions) },
          { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
        ],
      }],
      temperature: 0.3,
      max_tokens: 2000,
    },
  }
}
