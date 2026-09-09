import { buildAuditRequest } from './auditRequest.ts'
import type { APIConfig } from './apiConfig.ts'
import { buildAuditPrompt } from './auditRules.ts'
import type { AuditResponse } from './auditContract.ts'
import { providerErrorFromStatus } from './aiConnection.ts'

export type { APIConfig } from './apiConfig.ts'
export type { AuditResponse } from './auditContract.ts'

interface ElectronAPI {
  auditImage: (
    imageBase64: string,
    apiConfig: Pick<APIConfig, 'baseUrl' | 'apiKey' | 'model'> & { prompt: string },
    mimeType?: string,
  ) => Promise<AuditResponse>
  testAiConnection?: (config: Pick<APIConfig, 'baseUrl' | 'apiKey' | 'model'>) => Promise<import('./aiConnection.ts').AiConnectionResult>
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI
  }
}

/**
 * Uses Electron's authenticated main-process bridge when available. The Vite
 * browser preview has no preload script, so fall back to the same OpenAI-
 * compatible endpoint instead of attempting to read a missing bridge.
 */
export async function auditImage(
  imageBase64: string,
  apiConfig: APIConfig,
  mimeType = 'image/png',
): Promise<AuditResponse> {
  if (window.electronAPI?.auditImage) {
    return window.electronAPI.auditImage(imageBase64, {
      baseUrl: apiConfig.baseUrl,
      apiKey: apiConfig.apiKey,
      model: apiConfig.model,
      prompt: buildAuditPrompt(apiConfig.rules, apiConfig.customInstructions),
    }, mimeType)
  }

  if (!apiConfig.apiKey) {
    return { success: false, error: '未配置 API Key，请在设置中填写' }
  }

  try {
    const request = buildAuditRequest(apiConfig, imageBase64, mimeType)
    const response = await fetch(request.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiConfig.apiKey}`,
      },
      body: JSON.stringify(request.body),
    })
    if (response.status === 400) {
      const body = await response.text()
      if (/does not support image|image.+not supported|vision.+not supported/i.test(body)) {
        return { success: false, error: 'vision_model_required' }
      }
      return { success: false, error: 'request_error' }
    }
    if (!response.ok) return { success: false, error: providerErrorFromStatus(response.status) }
    let result: { choices?: Array<{ message?: { content?: unknown } }> }
    try { result = await response.json() } catch { return { success: false, error: 'parse_error' } }
    const content = result.choices?.[0]?.message?.content
    if (!content) return { success: false, error: 'empty_response' }
    if (typeof content !== 'string') return { success: true, data: content }
    try {
      return { success: true, data: JSON.parse(content) }
    } catch {
      return { success: true, data: { violations: [], suggestions: [], rawResponse: content } }
    }
  } catch (error) {
    return { success: false, error: error instanceof DOMException && error.name === 'AbortError' ? 'timeout_error' : 'request_error' }
  }
}
