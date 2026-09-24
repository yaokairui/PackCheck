import { match, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createApp } from '../src/app.ts'
import type { AppDependencies } from '../src/app.ts'
import { createRateLimiter } from '../src/rateLimit.ts'
import { fakeAuth } from './helpers/testApp.mts'
import type { AccountStore, LoginRecord } from '../src/accounts.ts'
import type { AccountUser } from '../src/accounts.ts'

const registered: AccountUser = {
  id: 'user-new', email: 'sales@example.test', displayName: '小王',
  role: 'member', status: 'active', createdAt: '2026-09-01T00:00:00.000Z',
}
const known: LoginRecord = {
  userId: 'user-new', organizationId: 'org-1', passwordHash: 'plain-test-hash:secret-passphrase',
  status: 'active', email: 'sales@example.test', displayName: '小王', role: 'member',
}

function buildAuth(overrides: {
  register?: AccountStore['register']
  findForLogin?: AccountStore['findForLogin']
  status?: 'active' | 'disabled'
}) {
  const base = fakeAuth()
  const accounts: AccountStore = {
    ...base.accounts,
    register: overrides.register ?? (async () => ({ kind: 'ok', organizationId: 'org-1', user: registered })),
    findForLogin: overrides.findForLogin ?? (async email => email === known.email
      ? { ...known, status: overrides.status ?? 'active' }
      : undefined),
  }
  return { ...base, accounts }
}

async function appWith(auth: ReturnType<typeof buildAuth>, deps: Partial<AppDependencies> = {}, limiter?: AppDependencies['loginLimiter']) {
  return createApp({ checkDatabase: async () => true, auth, loginLimiter: limiter, ...deps })
}

test('register consumes the code, opens a session and sets a hardened cookie', async () => {
  const calls: string[] = []
  const app = await appWith(buildAuth({}), {}, { check: () => { calls.push('register'); return true } })
  try {
    const response = await app.inject({
      method: 'POST', url: '/api/auth/register',
      payload: { inviteCode: 'ABC123', email: 'Sales@Example.test', password: 'secret-passphrase' },
    })
    strictEqual(response.statusCode, 201)
    strictEqual(response.json().data.user.email, 'sales@example.test')
    // Registration logs the caller in, so there is no second screen.
    strictEqual(response.json().data.user.id, 'user-new')

    const cookie = String(response.headers['set-cookie'])
    match(cookie, /packcheck_session=/)
    match(cookie, /HttpOnly/)
    match(cookie, /Path=\/api/)
    match(cookie, /SameSite=Lax/)
    match(cookie, /Max-Age=\d+/)
    strictEqual(/Secure/i.test(cookie), false)
  } finally { await app.close() }
})

test('register keeps the Secure flag when the deployment is configured for https', async () => {
  const auth = { ...buildAuth({}), cookieSecure: true }
  const app = await appWith(auth)
  try {
    const response = await app.inject({
      method: 'POST', url: '/api/auth/register',
      payload: { inviteCode: 'ABC123', email: 'a@b.test', password: 'secret-passphrase' },
    })
    match(String(response.headers['set-cookie']), /Secure/)
  } finally { await app.close() }
})

// Used, revoked and expired all answer the same way, so the endpoint cannot enumerate live codes.
test('register reports one indistinct failure for every unusable code', async () => {
  const app = await appWith(buildAuth({ register: async () => ({ kind: 'code-unavailable' }) }))
  try {
    const response = await app.inject({
      method: 'POST', url: '/api/auth/register',
      payload: { inviteCode: 'OLD', email: 'a@b.test', password: 'secret-passphrase' },
    })
    strictEqual(response.statusCode, 410)
    strictEqual(response.json().error, '邀请码无效或已被使用')
  } finally { await app.close() }
})

test('register rejects a duplicate email', async () => {
  const app = await appWith(buildAuth({ register: async () => ({ kind: 'email-taken' }) }))
  try {
    const response = await app.inject({
      method: 'POST', url: '/api/auth/register',
      payload: { inviteCode: 'ABC', email: 'a@b.test', password: 'secret-passphrase' },
    })
    strictEqual(response.statusCode, 409)
  } finally { await app.close() }
})

test('register enforces the password policy before touching the store', async () => {
  let reachedStore = false
  const auth = buildAuth({ register: async () => { reachedStore = true; return { kind: 'ok', organizationId: 'org-1', user: registered } } })
  auth.passwords.policy = () => '密码至少需要 12 个字符'
  const app = await appWith(auth)
  try {
    const response = await app.inject({
      method: 'POST', url: '/api/auth/register',
      payload: { inviteCode: 'ABC', email: 'a@b.test', password: 'short' },
    })
    strictEqual(response.statusCode, 400)
    strictEqual(response.json().error, '密码至少需要 12 个字符')
    strictEqual(reachedStore, false)
  } finally { await app.close() }
})

test('login answers identically for an unknown address and a wrong password', async () => {
  const app = await appWith(buildAuth({}))
  try {
    const unknown = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'nobody@example.test', password: 'whatever-else' } })
    const wrong = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'sales@example.test', password: 'wrong-but-long-enough' } })
    strictEqual(unknown.statusCode, 401)
    strictEqual(wrong.statusCode, 401)
    strictEqual(unknown.body, wrong.body)
  } finally { await app.close() }
})

test('login opens a session and marks the account as seen', async () => {
  let marked = ''
  const auth = buildAuth({})
  auth.sessions.markLogin = async userId => { marked = userId }
  const app = await appWith(auth)
  try {
    const response = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'sales@example.test', password: 'secret-passphrase' } })
    strictEqual(response.statusCode, 200)
    strictEqual(response.json().data.user.role, 'member')
    strictEqual(marked, 'user-new')
    match(String(response.headers['set-cookie']), /packcheck_session=/)
  } finally { await app.close() }
})

test('a disabled account cannot log in', async () => {
  const app = await appWith(buildAuth({ status: 'disabled' }))
  try {
    const response = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'sales@example.test', password: 'secret-passphrase' } })
    strictEqual(response.statusCode, 403)
    strictEqual(response.json().error, '账号已被停用')
  } finally { await app.close() }
})

test('repeated credential attempts are throttled', async () => {
  const app = await appWith(buildAuth({}), {}, createRateLimiter({ limit: 2, windowMs: 60_000 }))
  try {
    const attempts = [1, 2, 3, 4].map(() => app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'sales@example.test', password: 'wrong-wrong-wrong' } }))
    const responses = await Promise.all(attempts)
    strictEqual(responses[0]?.statusCode, 401)
    strictEqual(responses[1]?.statusCode, 401)
    strictEqual(responses[2]?.statusCode, 429)
    strictEqual(responses[3]?.statusCode, 429)
  } finally { await app.close() }
})

test('me returns the signed-in profile for the SPA boot probe', async () => {
  const app = await appWith(buildAuth({}))
  try {
    const response = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: 'packcheck_session=anything' } })
    strictEqual(response.statusCode, 200)
    strictEqual(response.json().data.user.email, 'admin@example.test')
  } finally { await app.close() }
})

test('admin invite creation passes the requested role and expiry through', async () => {
  const created: unknown[] = []
  const auth = buildAuth({})
  auth.invites.create = async input => { created.push(input); return { id: 'i1', code: 'NEWHASH', role: input.role, state: 'open', createdAt: '2026-09-01T00:00:00.000Z' } }
  const app = await appWith(auth)
  try {
    const response = await app.inject({ method: 'POST', url: '/api/admin/invites', payload: { label: '客户 A', role: 'member', expiresInDays: 7 } })
    strictEqual(response.statusCode, 201)
    strictEqual(response.json().data.code, 'NEWHASH')
    strictEqual((created[0] as { role: string; expiresInDays?: number; createdBy: string }).role, 'member')
    strictEqual((created[0] as { expiresInDays?: number }).expiresInDays, 7)
    // The code is minted server-side, never taken from the request body.
    strictEqual((created[0] as { code?: string }).code, undefined)
  } finally { await app.close() }
})

test('admin invite listing excludes a plaintext code supplied by the store', async () => {
  const auth = buildAuth({})
  auth.invites.list = async () => [{ id: 'i1', code: 'SECRET', role: 'member', state: 'open', createdAt: '2026-09-01T00:00:00.000Z' }]
  const app = await appWith(auth)
  try {
    const response = await app.inject({ method: 'GET', url: '/api/admin/invites' })
    strictEqual(response.statusCode, 200)
    strictEqual(Object.hasOwn(response.json().data.items[0] as object, 'code'), false)
  } finally { await app.close() }
})

test('admin invite listing ignores a store-supplied serializer that exposes a code', async () => {
  const auth = buildAuth({})
  auth.invites.list = async () => [{
    id: 'i1',
    role: 'member',
    state: 'open',
    createdAt: '2026-09-01T00:00:00.000Z',
    toJSON: () => ({ code: 'SECRET' }),
  } as never]
  const app = await appWith(auth)
  try {
    const response = await app.inject({ method: 'GET', url: '/api/admin/invites' })
    strictEqual(response.statusCode, 200)
    strictEqual(response.body.includes('SECRET'), false)
  } finally { await app.close() }
})

test('admin invite creation rejects an out-of-range expiry', async () => {
  const app = await appWith(buildAuth({}))
  try {
    const response = await app.inject({ method: 'POST', url: '/api/admin/invites', payload: { role: 'member', expiresInDays: 900 } })
    strictEqual(response.statusCode, 400)
  } finally { await app.close() }
})

test('an administrator cannot disable or demote their own account', async () => {
  const app = await appWith(buildAuth({}))
  try {
    const self = await app.inject({ method: 'PATCH', url: '/api/admin/users/00000000-0000-0000-0000-000000000002', payload: { status: 'disabled' } })
    strictEqual(self.statusCode, 400)
    strictEqual(self.json().error, '不能停用或降级自己的账号')

    const other = await app.inject({ method: 'PATCH', url: '/api/admin/users/user-c', payload: { status: 'disabled' } })
    strictEqual(other.statusCode, 200)
  } finally { await app.close() }
})

test('changing an account revokes its live sessions', async () => {
  let revoked = ''
  const auth = buildAuth({})
  auth.sessions.revokeForUser = async userId => { revoked = userId }
  const app = await appWith(auth)
  try {
    await app.inject({ method: 'PATCH', url: '/api/admin/users/user-c', payload: { role: 'admin' } })
    strictEqual(revoked, 'user-c')
  } finally { await app.close() }
})
