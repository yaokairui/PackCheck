export interface SessionUser {
  id: string
  email: string
  displayName: string
  role: 'owner' | 'admin' | 'member'
  status: 'active' | 'disabled'
  lastLoginAt?: string
  createdAt?: string
}

export interface InviteCodeRecord {
  id: string
  code: string
  label?: string
  role: 'admin' | 'member'
  state: 'open' | 'used' | 'revoked' | 'expired'
  usedByEmail?: string
  createdAt: string
  expiresAt?: string
}

export class AuthApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'AuthApiError'
    this.status = status
  }
}

function apiRoot(): string {
  const env = (import.meta as ImportMeta & { env?: { VITE_API_URL?: string } }).env
  const base = env?.VITE_API_URL?.trim().replace(/\/$/, '') ?? ''
  if (!base) return '/api'
  return base.endsWith('/api') ? base : `${base}/api`
}

type UnauthorizedListener = () => void
const unauthorizedListeners = new Set<UnauthorizedListener>()

/**
 * Lets any authenticated call that turns 401 bring the app back to the login screen, so an expired
 * session never leaves a page full of stale data behind.
 */
export function subscribeToUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener)
  return () => { unauthorizedListeners.delete(listener) }
}

export function notifyUnauthorized(): void {
  for (const listener of unauthorizedListeners) listener()
}

async function request<T>(path: string, init: RequestInit = {}, options: { silentUnauthorized?: boolean } = {}): Promise<T> {
  const response = await fetch(`${apiRoot()}${path}`, {
    ...init,
    credentials: 'same-origin',
    headers: { ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(init.headers ?? {}) },
  })
  if (response.status === 204) return undefined as T

  let payload: { success?: boolean; data?: T; error?: string } = {}
  try {
    payload = await response.json() as { success?: boolean; data?: T; error?: string }
  } catch {
    // A non-JSON failure still has to surface as an error below.
  }
  if (!response.ok || !payload.success) {
    if (response.status === 401 && !options.silentUnauthorized) notifyUnauthorized()
    throw new AuthApiError(payload.error || `请求失败 (${response.status})`, response.status)
  }
  return payload.data as T
}

export function fetchCurrentUser(): Promise<{ user: SessionUser }> {
  // An anonymous 401 here is the normal cold start, not an expired session, so it must not loop the
  // gate back into a re-probe.
  return request<{ user: SessionUser }>('/auth/me', {}, { silentUnauthorized: true })
}

export function login(email: string, password: string): Promise<{ user: SessionUser }> {
  return request<{ user: SessionUser }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
}

export function register(input: { inviteCode: string; email: string; displayName?: string; password: string }): Promise<{ user: SessionUser }> {
  return request<{ user: SessionUser }>('/auth/register', { method: 'POST', body: JSON.stringify(input) })
}

export async function logout(): Promise<void> {
  await fetch(`${apiRoot()}/auth/logout`, { method: 'POST', credentials: 'same-origin' })
}

export function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  return request<void>('/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) })
}

export function fetchInvites(): Promise<{ items: InviteCodeRecord[] }> {
  return request<{ items: InviteCodeRecord[] }>('/admin/invites')
}

export function createInvite(input: { label?: string; role: 'admin' | 'member'; expiresInDays?: number }): Promise<InviteCodeRecord> {
  return request<InviteCodeRecord>('/admin/invites', { method: 'POST', body: JSON.stringify(input) })
}

export function revokeInvite(id: string): Promise<void> {
  return request<void>(`/admin/invites/${encodeURIComponent(id)}/revoke`, { method: 'POST' })
}

export function fetchAdminUsers(): Promise<{ items: SessionUser[] }> {
  return request<{ items: SessionUser[] }>('/admin/users')
}

export function updateAdminUser(id: string, patch: { status?: 'active' | 'disabled'; role?: 'admin' | 'member' }): Promise<SessionUser> {
  return request<SessionUser>(`/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
}
