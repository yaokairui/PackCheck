import type { AuditGateway, AuditResponse } from './auditContract.ts'
import type { AuditRule, RuleSeverity } from './auditRules.ts'
import type { AuditFeedback, AuditFeedbackInput } from './auditFeedback.ts'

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
  feedback?: AuditFeedback | null
}

export interface ServerHistoryList {
  items: ServerHistoryItem[]
  total: number
  page: number
  pageSize: number
}

export type ServerRule = AuditRule & {
  version: number
  createdAt: string
  updatedAt: string
}

export interface ServerRuleInput {
  name: string
  instruction: string
  severity: RuleSeverity
  enabled?: boolean
}

export interface ServerRulePatch {
  version: number
  name?: string
  instruction?: string
  severity?: RuleSeverity
  enabled?: boolean
}

export class SharedRuleApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'SharedRuleApiError'
    this.status = status
  }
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

export function rulesApiUrl(baseUrl = configuredApiUrl(), id?: string): string {
  const base = baseUrl.trim().replace(/\/$/, '')
  const root = !base ? '/api/rules' : base.endsWith('/api') ? `${base}/rules` : `${base}/api/rules`
  return id ? `${root}/${encodeURIComponent(id)}` : root
}

async function readApiError(response: Response, fallback: string): Promise<never> {
  let message = fallback
  try {
    const payload = await response.json() as { error?: unknown }
    if (typeof payload.error === 'string' && payload.error.trim()) message = payload.error
  } catch {
    // Keep the safe fallback when the response is not JSON.
  }
  throw new SharedRuleApiError(message, response.status)
}

export async function fetchServerRules(baseUrl = configuredApiUrl()): Promise<ServerRule[]> {
  const response = await fetch(rulesApiUrl(baseUrl))
  if (!response.ok) await readApiError(response, `共享规则加载失败 (${response.status})`)
  const payload = await response.json() as { success?: boolean; data?: { items?: ServerRule[] }; error?: string }
  if (!payload.success || !payload.data || !Array.isArray(payload.data.items)) {
    throw new SharedRuleApiError(payload.error || '共享规则加载失败', response.status)
  }
  return payload.data.items
}

export async function createServerRule(
  input: ServerRuleInput,
  baseUrl = configuredApiUrl(),
): Promise<ServerRule> {
  const response = await fetch(rulesApiUrl(baseUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!response.ok) await readApiError(response, `共享规则创建失败 (${response.status})`)
  const payload = await response.json() as { success?: boolean; data?: ServerRule; error?: string }
  if (!payload.success || !payload.data) {
    throw new SharedRuleApiError(payload.error || '共享规则创建失败', response.status)
  }
  return payload.data
}

export async function updateServerRule(
  id: string,
  patch: ServerRulePatch,
  baseUrl = configuredApiUrl(),
): Promise<ServerRule> {
  const response = await fetch(rulesApiUrl(baseUrl, id), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) await readApiError(response, `共享规则保存失败 (${response.status})`)
  const payload = await response.json() as { success?: boolean; data?: ServerRule; error?: string }
  if (!payload.success || !payload.data) {
    throw new SharedRuleApiError(payload.error || '共享规则保存失败', response.status)
  }
  return payload.data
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
        return { success: false, error: 'PackCheck 服务器暂时无法连接，请检查公司网络或联系管理员。' }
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

export async function saveServerAuditFeedback(
  id: string,
  input: AuditFeedbackInput,
  baseUrl = configuredApiUrl(),
): Promise<AuditFeedback> {
  const response = await fetch(`${historyApiUrl(baseUrl, id)}/feedback`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const payload = await response.json() as { success?: boolean; data?: AuditFeedback; error?: string }
  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error || `审核反馈保存失败 (${response.status})`)
  }
  return payload.data
}
