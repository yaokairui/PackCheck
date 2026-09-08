import type { AuditGateway, AuditResponse } from './auditContract.ts'

type ViteEnvironment = { VITE_API_URL?: string }

export interface ServerHistoryItem {
  id: string
  batchId: string
  originalFilename: string
  mediaType: string
  fileSize: number
  status: 'completed' | 'failed'
  result: unknown
  errorMessage?: string
  createdAt: string
}

export interface ServerHistoryList {
  items: ServerHistoryItem[]
  total: number
  page: number
  pageSize: number
}

function configuredApiUrl(): string {
  const env = (import.meta as ImportMeta & { env?: ViteEnvironment }).env
  return env?.VITE_API_URL?.trim() || ''
}

export function auditApiUrl(baseUrl = configuredApiUrl()): string {
  const base = baseUrl.trim().replace(/\/$/, '')
  if (!base) return '/api/audits'
  return base.endsWith('/api') ? `${base}/audits` : `${base}/api/audits`
}

export function historyApiUrl(baseUrl = configuredApiUrl(), id?: string): string {
  const base = auditApiUrl(baseUrl)
  return id ? `${base}/${encodeURIComponent(id)}` : base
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
            ...(input.originalFilename ? { originalFilename: input.originalFilename } : {}),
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

export async function fetchServerHistory(
  baseUrl = configuredApiUrl(),
  page = 1,
  pageSize = 20,
  filters: { search?: string; status?: 'completed' | 'failed' } = {},
): Promise<ServerHistoryList> {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  if (filters.search) params.set('search', filters.search)
  if (filters.status) params.set('status', filters.status)
  const response = await fetch(`${historyApiUrl(baseUrl)}?${params.toString()}`)
  const payload = await response.json() as { success?: boolean; data?: ServerHistoryList; error?: string }
  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error || `历史记录加载失败 (${response.status})`)
  }
  return payload.data
}

export async function fetchServerHistoryItem(
  id: string,
  baseUrl = configuredApiUrl(),
): Promise<ServerHistoryItem> {
  const response = await fetch(historyApiUrl(baseUrl, id))
  const payload = await response.json() as { success?: boolean; data?: ServerHistoryItem; error?: string }
  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error || `历史记录加载失败 (${response.status})`)
  }
  return payload.data
}
