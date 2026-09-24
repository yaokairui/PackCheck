import { match, strictEqual } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import {
  AuthApiError,
  changePassword,
  createInvite,
  fetchAdminUsers,
  fetchCurrentUser,
  fetchInvites,
  login,
  logout,
  register,
  revokeInvite,
  subscribeToUnauthorized,
  updateAdminUser,
} from './authApi.ts'

interface Captured { url: string; init: RequestInit | undefined }

function stubFetch(status = 200, body: unknown = { success: true, data: { user: { id: 'u1', email: 'a@b.c', displayName: 'A', role: 'member', status: 'active' } } }) {
  const captured: Captured[] = []
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    captured.push({ url: String(input), init })
    return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  }
  return { captured, restore: () => { globalThis.fetch = original } }
}

const CALLS: Array<[string, () => Promise<unknown>]> = [
  ['fetchCurrentUser', () => fetchCurrentUser()],
  ['login', () => login('a@b.c', 'password')],
  ['register', () => register({ inviteCode: 'C', email: 'a@b.c', password: 'p' })],
  ['logout', () => logout()],
  ['changePassword', () => changePassword('a', 'b')],
  ['fetchInvites', () => fetchInvites()],
  ['createInvite', () => createInvite({ role: 'member' })],
  ['revokeInvite', () => revokeInvite('i1')],
  ['fetchAdminUsers', () => fetchAdminUsers()],
  ['updateAdminUser', () => updateAdminUser('u1', { status: 'disabled' })],
]

test('every auth call sends the session cookie same-origin', async () => {
  const stub = stubFetch()
  try {
    for (const [, call] of CALLS) {
      await call().catch(() => undefined)
      const last = stub.captured.at(-1)
      strictEqual((last?.init as { credentials?: string })?.credentials, 'same-origin', `${last?.url} must send credentials`)
    }
  } finally { stub.restore() }
})

test('auth routes are namespaced under the configured API root', async () => {
  const stub = stubFetch()
  try {
    await login('a@b.c', 'password')
    await fetchInvites()
    await updateAdminUser('u 1', { role: 'admin' })
    strictEqual(stub.captured[0]?.url, '/api/auth/login')
    strictEqual(stub.captured[1]?.url, '/api/admin/invites')
    strictEqual(stub.captured[2]?.url, '/api/admin/users/u%201')
  } finally { stub.restore() }
})

test('an expired session on any data call sends the app back to the login screen', async () => {
  const stub = stubFetch(401, { success: false, error: '请先登录' })
  let notified = 0
  const unsubscribe = subscribeToUnauthorized(() => { notified += 1 })
  try {
    const status = await login('a@b.c', 'password').then(() => 0, cause => cause instanceof AuthApiError ? cause.status : 0)
    strictEqual(status, 401)
    strictEqual(notified, 1)
  } finally {
    unsubscribe()
    stub.restore()
  }
})

// The boot probe 401s for every anonymous visitor; treating that as an expiry would loop the gate.
test('the cold-start probe does not report an expired session', async () => {
  const stub = stubFetch(401, { success: false, error: '请先登录' })
  let notified = 0
  const unsubscribe = subscribeToUnauthorized(() => { notified += 1 })
  try {
    await fetchCurrentUser().catch(() => undefined)
    strictEqual(notified, 0)
  } finally {
    unsubscribe()
    stub.restore()
  }
})

test('server error messages reach the UI and the status is preserved for the gate', async () => {
  const stub = stubFetch(403, { success: false, error: '需要管理员权限' })
  try {
    const error = await fetchAdminUsers().then(() => null, cause => cause as AuthApiError)
    strictEqual(error?.status, 403)
    strictEqual(error?.message, '需要管理员权限')
  } finally { stub.restore() }
})

test('a 204 response is accepted without parsing a body', async () => {
  const stub = stubFetch(204, null)
  try {
    strictEqual(await revokeInvite('i1'), undefined)
  } finally { stub.restore() }
})

// Guards against a future gateway call being added without credentials, which would silently drop
// the session cookie and look like a random logout.
test('every server gateway fetch carries credentials', async () => {
  const source = await readFile(new URL('./serverAuditGateway.ts', import.meta.url), 'utf8')
  const fetches = source.match(/await fetch\(/g) ?? []
  const credentials = source.match(/credentials: 'same-origin'/g) ?? []
  strictEqual(credentials.length, fetches.length)
  match(source, /notifyUnauthorized/)
})
