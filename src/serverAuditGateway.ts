import type { AuditGateway, AuditResponse } from './auditContract.ts'

type ViteEnvironment = { VITE_API_URL?: string }

function configuredApiUrl(): string {
  const env = (import.meta as ImportMeta & { env?: ViteEnvironment }).env
  return env?.VITE_API_URL?.trim() || ''
}

export function auditApiUrl(baseUrl = configuredApiUrl()): string {
  const base = baseUrl.trim().replace(/\/$/, '')
  if (!base) return '/api/audits'
  return base.endsWith('/api') ? `${base}/audits` : `${base}/api/audits`
}

export function createServerAuditGateway(baseUrl = configuredApiUrl()): AuditGateway {
  return {
    async audit(input): Promise<AuditResponse> {
      try {
        const response = await fetch(auditApiUrl(baseUrl), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: input.imageBase64,
            mimeType: input.mimeType,
          }),
        })

        const result = await response.json() as AuditResponse
        if (!response.ok) {
          return {
            success: false,
            error: typeof result.error === 'string' ? result.error : `审核服务失败 (${response.status})`,
          }
        }
        return result
      } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : '网络请求失败' }
      }
    },
  }
}
