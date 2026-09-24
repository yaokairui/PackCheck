import { ok, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createTestApp } from './helpers/testApp.mts'

// Every route that must not answer to an anonymous caller. Adding a route and forgetting to declare
// its access level lands it here by default, because the guard treats undeclared as protected.
const PROTECTED_ROUTES: Array<{ method: 'GET' | 'POST' | 'PUT' | 'PATCH'; url: string }> = [
  { method: 'POST', url: '/api/ai/test' },
  { method: 'GET', url: '/api/rules' },
  { method: 'POST', url: '/api/rules' },
  { method: 'PATCH', url: '/api/rules/some-rule' },
  { method: 'POST', url: '/api/audits' },
  { method: 'GET', url: '/api/audit-tasks' },
  { method: 'GET', url: '/api/audit-tasks/batch-1' },
  { method: 'PATCH', url: '/api/audit-tasks/batch-1' },
  { method: 'GET', url: '/api/audit-tasks/batch-1/items/item-1/image' },
  { method: 'GET', url: '/api/audits' },
  { method: 'GET', url: '/api/audits/item-1' },
  { method: 'PUT', url: '/api/audits/item-1/feedback' },
  { method: 'POST', url: '/api/auth/password' },
  { method: 'GET', url: '/api/admin/invites' },
  { method: 'POST', url: '/api/admin/invites' },
  { method: 'POST', url: '/api/admin/invites/invite-1/revoke' },
  { method: 'GET', url: '/api/admin/users' },
  { method: 'PATCH', url: '/api/admin/users/user-1' },
]

const ADMIN_ONLY_ROUTES = PROTECTED_ROUTES.filter(route => route.url.startsWith('/api/admin') || route.url.startsWith('/api/rules') || route.url === '/api/ai/test')

test('every protected route rejects an anonymous caller', async () => {
  const app = await createTestApp({ checkDatabase: async () => true }, { anonymous: true })
  try {
    for (const { method, url } of PROTECTED_ROUTES) {
      const response = await app.inject({ method, url, payload: {} })
      strictEqual(response.statusCode, 401, `${method} ${url} should require login`)
      strictEqual(response.json().error, '请先登录', `${method} ${url} message`)
    }
  } finally { await app.close() }
})

// The deployed API's only current defence is a CORS check that skips requests carrying no Origin
// header, so this is the exact shape an attacker would use.
test('a request with no Origin header is still refused, unlike the CORS check', async () => {
  const app = await createTestApp({ checkDatabase: async () => true }, { anonymous: true })
  try {
    const response = await app.inject({ method: 'GET', url: '/api/audit-tasks' })
    strictEqual(response.statusCode, 401)
    strictEqual(response.headers['access-control-allow-origin'], undefined)
  } finally { await app.close() }
})

test('a signed-in member is refused on every administrator-only route', async () => {
  const app = await createTestApp({ checkDatabase: async () => true, rules: { list: async () => [], create: async i => i as never, update: async () => null } }, { privileged: false })
  try {
    for (const { method, url } of ADMIN_ONLY_ROUTES) {
      const response = await app.inject({ method, url, payload: {} })
      strictEqual(response.statusCode, 403, `${method} ${url} should need admin`)
      strictEqual(response.json().error, '需要管理员权限', `${method} ${url} message`)
    }
  } finally { await app.close() }
})

test('a disabled account is refused even with a live session row', async () => {
  const app = await createTestApp({ checkDatabase: async () => true }, { status: 'disabled' })
  try {
    const response = await app.inject({ method: 'GET', url: '/api/audits' })
    strictEqual(response.statusCode, 403)
    strictEqual(response.json().error, '账号已被停用')
  } finally { await app.close() }
})

test('health stays reachable without a session so monitoring keeps working', async () => {
  const app = await createTestApp({ checkDatabase: async () => true }, { anonymous: true })
  try {
    const response = await app.inject({ method: 'GET', url: '/api/health' })
    strictEqual(response.statusCode, 200)
    strictEqual(response.json().status, 'ok')
  } finally { await app.close() }
})

test('the login and register endpoints are reachable without a session', async () => {
  const app = await createTestApp({ checkDatabase: async () => true }, { anonymous: true })
  try {
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: {} })
    const register = await app.inject({ method: 'POST', url: '/api/auth/register', payload: {} })
    // 400 means the handler ran and rejected the shape; 401 would mean the guard blocked it.
    strictEqual(login.statusCode, 400)
    strictEqual(register.statusCode, 400)
    ok(![login, register].some(response => response.json().error === '请先登录'))
  } finally { await app.close() }
})

test('logout clears the cookie even for an anonymous caller', async () => {
  const app = await createTestApp({ checkDatabase: async () => true }, { anonymous: true })
  try {
    const response = await app.inject({ method: 'POST', url: '/api/auth/logout' })
    strictEqual(response.statusCode, 204)
    ok(String(response.headers['set-cookie']).includes('Max-Age=0'))
  } finally { await app.close() }
})
