import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

import { parseSessionCookie, serializeSessionCookie } from './cookie.ts'
import type { SessionStore } from './sessions.ts'
import type { AuditScope } from './auditScope.ts'
import type { AccountStore } from './accounts.ts'
import type { InviteCodeStore } from './inviteCodes.ts'

export type RouteAccess = 'public' | 'user' | 'admin'

export interface AuthContext {
  organizationId: string
  userId: string
  privileged: boolean
}
export interface PasswordHasher {
  hash(plain: string): Promise<string>
  verify(plain: string, stored: string): Promise<boolean>
  /** Constant-work verification against a throwaway hash, used when the email is unknown. */
  verifyWithDummy(plain: string): Promise<false>
  policy(plain: string, email: string): string | undefined
}

export interface AuthDependencies {
  sessions: SessionStore
  cookieSecure: boolean
}

/** Everything `createApp` needs to authenticate callers and manage accounts. */
export interface AppAuthDependencies extends AuthDependencies {
  accounts: AccountStore
  invites: InviteCodeStore
  passwords: PasswordHasher
  ttlMs: number
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext
  }
  // FastifyContextConfig is the empty interface Fastify reserves for per-route config; it is part of
  // the intersection behind request.routeOptions.config.
  interface FastifyContextConfig {
    access?: RouteAccess
  }
}

/**
 * Turns the authenticated principal into a query scope. `all` is only ever honoured for privileged
 * callers, so a member asking for `scope=all` still gets their own rows.
 */
export function scopeFor(auth: AuthContext, wantAll: boolean): AuditScope {
  return {
    organizationId: auth.organizationId,
    userId: auth.userId,
    privileged: auth.privileged,
    mode: auth.privileged && wantAll ? 'org' : 'self',
  }
}

function secondsUntil(iso: string): number {
  return Math.max(0, Math.floor((Date.parse(iso) - Date.now()) / 1000))
}

/**
 * Rejects everything that is not explicitly public. Declaring this as a route `config` value rather
 * than wrapping each handler means a future route that forgets to declare access is protected, not
 * exposed. It runs as `onRequest` so unauthenticated uploads are refused before the 48 MB body is read.
 */
export function registerAuthGuard(app: FastifyInstance, auth: AuthDependencies): void {
  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    const access = request.routeOptions?.config?.access ?? 'user'
    if (access === 'public') return

    // The store owns the "no token means no session" rule, which keeps this hook free of any
    // test-only branch while still rejecting an absent cookie.
    const token = parseSessionCookie(request.headers.cookie) ?? ''
    const session = await auth.sessions.lookup(token)
    if (!session) return reply.code(401).send({ success: false, error: '请先登录' })
    if (session.status !== 'active') return reply.code(403).send({ success: false, error: '账号已被停用' })
    if (access === 'admin' && !session.privileged) return reply.code(403).send({ success: false, error: '需要管理员权限' })

    request.auth = { organizationId: session.organizationId, userId: session.userId, privileged: session.privileged }

    const renewedAt = await auth.sessions.refresh(token!)
    if (renewedAt) {
      reply.header('set-cookie', serializeSessionCookie(token!, { maxAgeSeconds: secondsUntil(renewedAt), secure: auth.cookieSecure }))
    }
  })
}

/** Handler helper: every protected route needs a principal, and this makes forgetting it a 503. */
export function requireAuth(request: FastifyRequest): AuthContext {
  const auth = request.auth
  if (!auth) throw new Error('Authenticated route received no principal')
  return auth
}
