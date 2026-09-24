import type { AuditGateway, AuditLifecyclePhase, AuditResponse, AuditTaskInput, AuditTaskResponse } from './auditContract.ts'
import type { AuditRule, RuleSeverity } from './auditRules.ts'
import type { AuditFeedback, AuditFeedbackInput } from './auditFeedback.ts'
import { notifyUnauthorized } from './authApi.ts'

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
export type ServerTaskLifecycleStatus = 'pending' | 'processing' | 'completed' | 'failed'
export type ServerTaskReviewStatus = 'passed' | 'needs_review' | 'blocked'
export interface ServerTaskHistoryItem { batchId: string; auditMode?: 'document' | 'comparison'; productName?: string; customerName?: string; salesChannel: 'online' | 'offline' | 'unspecified'; reviewStatus?: ServerTaskReviewStatus; status: ServerTaskLifecycleStatus; phase?: AuditLifecyclePhase; completedCount?: number; failedCount?: number; fileCount: number; thumbnailUrl?: string; createdAt: string; completedAt?: string; owner?: { id: string; displayName: string } }
export interface ServerTaskHistoryFile { id: string; batchId: string; originalFilename: string; mediaType: string; fileSize: number; status: ServerTaskLifecycleStatus; inputRole?: 'reference' | 'package'; extraction: unknown; errorMessage?: string; createdAt: string; startedAt?: string; completedAt?: string; imageUrl?: string; thumbnailUrl?: string; imageAvailable?: boolean }
export interface ServerTaskHistoryDetail extends ServerTaskHistoryItem { result: unknown; errorMessage?: string; items: ServerTaskHistoryFile[] }
export interface ServerTaskHistoryList { items: ServerTaskHistoryItem[]; total: number; page: number; pageSize: number }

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

export function resolveServerAssetUrl(url: string | undefined, baseUrl = configuredApiUrl()): string | undefined {
  if (!url) return undefined
  if (/^https?:\/\//i.test(url)) return url
  const base = baseUrl.trim().replace(/\/$/, '')
  if (!base || base.startsWith('/')) return url
  return new URL(url, `${base}/`).toString()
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
export function taskHistoryApiUrl(baseUrl = configuredApiUrl(), batchId?: string): string { const base = baseUrl.trim().replace(/\/$/, ''); const root = !base ? '/api/audit-tasks' : base.endsWith('/api') ? `${base}/audit-tasks` : `${base}/api/audit-tasks`; return batchId ? `${root}/${encodeURIComponent(batchId)}` : root }

export async function fetchServerTaskHistory(baseUrl = configuredApiUrl(), page = 1, pageSize = 20, filters: { search?: string; status?: Exclude<ServerTaskLifecycleStatus, 'all'>; scope?: 'all' | 'mine' } = {}): Promise<ServerTaskHistoryList> { const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) }); if (filters.search) query.set('search', filters.search); if (filters.status) query.set('status', filters.status); if (filters.scope) query.set('scope', filters.scope); const response = await fetch(`${taskHistoryApiUrl(baseUrl)}?${query}`, { credentials: 'same-origin' }); if (!response.ok) await readApiError(response, `任务历史加载失败 (${response.status})`); const payload = await response.json() as { success?: boolean; data?: ServerTaskHistoryList; error?: string }; if (!payload.success || !payload.data) throw new SharedRuleApiError(payload.error || '任务历史加载失败', response.status); return { ...payload.data, items: payload.data.items.map(item => ({ ...item, thumbnailUrl: resolveServerAssetUrl(item.thumbnailUrl, baseUrl) })) } }
export async function fetchServerTaskHistoryItem(batchId: string, baseUrl = configuredApiUrl()): Promise<ServerTaskHistoryDetail> { const response = await fetch(taskHistoryApiUrl(baseUrl, batchId), { credentials: 'same-origin' }); if (!response.ok) await readApiError(response, `任务详情加载失败 (${response.status})`); const payload = await response.json() as { success?: boolean; data?: ServerTaskHistoryDetail; error?: string }; if (!payload.success || !payload.data) throw new SharedRuleApiError(payload.error || '任务详情加载失败', response.status); return { ...payload.data, items: payload.data.items.map(item => ({ ...item, imageUrl: resolveServerAssetUrl(item.imageUrl, baseUrl), thumbnailUrl: resolveServerAssetUrl(item.thumbnailUrl, baseUrl) })) } }
export async function updateServerTaskProductName(batchId: string, productName: string | null, baseUrl = configuredApiUrl()): Promise<ServerTaskHistoryDetail> { const response = await fetch(taskHistoryApiUrl(baseUrl, batchId), { credentials: 'same-origin', method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productName }) }); if (!response.ok) await readApiError(response, `产品名称保存失败 (${response.status})`); const payload = await response.json() as { success?: boolean; data?: ServerTaskHistoryDetail; error?: string }; if (!payload.success || !payload.data) throw new SharedRuleApiError(payload.error || '产品名称保存失败', response.status); return { ...payload.data, items: payload.data.items.map(item => ({ ...item, imageUrl: resolveServerAssetUrl(item.imageUrl, baseUrl), thumbnailUrl: resolveServerAssetUrl(item.thumbnailUrl, baseUrl) })) } }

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
  // A session that expired while a page was open should close the app rather than leave stale data.
  if (response.status === 401) notifyUnauthorized()
  throw new SharedRuleApiError(message, response.status)
}

export async function fetchServerRules(baseUrl = configuredApiUrl()): Promise<ServerRule[]> {
  const response = await fetch(rulesApiUrl(baseUrl), { credentials: 'same-origin' })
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
    credentials: 'same-origin',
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
    credentials: 'same-origin',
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
          credentials: 'same-origin',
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
    async auditTask(input: AuditTaskInput): Promise<AuditTaskResponse> {
      try {
        const response = await fetch(auditApiUrl(baseUrl), {
          credentials: 'same-origin',
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
        })
        const result = await response.json() as AuditTaskResponse
        if (!response.ok) return { success: false, error: typeof result.error === 'string' ? result.error : `审核服务失败 (${response.status})` }
        return result
      } catch { return { success: false, error: 'PackCheck 服务器暂时无法连接，请检查公司网络或联系管理员。' } }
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
  const response = await fetch(`${historyApiUrl(baseUrl)}?${params.toString()}`, { credentials: 'same-origin' })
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
  const response = await fetch(historyApiUrl(baseUrl, id), { credentials: 'same-origin' })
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
    credentials: 'same-origin',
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
