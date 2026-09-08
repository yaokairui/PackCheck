import { buildAuditRequest } from './auditRequest.ts'
import type { APIConfig } from './apiConfig.ts'
import { buildAuditPrompt } from './auditRules.ts'
import type { AuditResponse } from './auditContract.ts'

export type { APIConfig } from './apiConfig.ts'
export type { AuditResponse } from './auditContract.ts'

interface ElectronAPI {
  auditImage: (
    imageBase64: string,
    apiConfig: Pick<APIConfig, 'baseUrl' | 'apiKey' | 'model'> & { prompt: string },
    mimeType?: string,
  ) => Promise<AuditResponse>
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
    if (!response.ok) return { success: false, error: `API 调用失败 (${response.status}): ${await response.text()}` }
    const result = await response.json()
    const content = result.choices?.[0]?.message?.content
    if (!content) return { success: false, error: 'API 返回内容为空' }
    try {
      return { success: true, data: JSON.parse(content) }
    } catch {
      return { success: true, data: { violations: [], suggestions: [], rawResponse: content } }
    }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : '网络请求失败' }
  }
}
