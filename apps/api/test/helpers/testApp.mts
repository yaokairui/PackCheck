import { createApp } from '../../src/app.ts'
import type { AppDependencies } from '../../src/app.ts'
import type { AppAuthDependencies } from '../../src/auth.ts'
import type { AccountUser } from '../../src/accounts.ts'
import type { InviteCode } from '../../src/inviteCodes.ts'

export interface TestPrincipal {
  userId?: string
  organizationId?: string
  /** Defaults to an administrator so existing route tests keep reaching admin-only endpoints. */
  privileged?: boolean
  status?: 'active' | 'disabled'
  /** Simulates a caller with no usable session, for exercising the guard's 401 path. */
  anonymous?: boolean
}

const ORG = '00000000-0000-0000-0000-000000000001'
const ADMIN = '00000000-0000-0000-0000-000000000002'

function testUser(principal: TestPrincipal): AccountUser {
  const privileged = principal.privileged !== false
  return {
    id: principal.userId ?? ADMIN,
    email: `${privileged ? 'admin' : 'member'}@example.test`,
    displayName: privileged ? '测试管理员' : '测试成员',
    role: privileged ? 'admin' : 'member',
    status: principal.status ?? 'active',
    createdAt: '2026-09-01T00:00:00.000Z',
  }
}

/**
 * A permissive auth bundle. `lookup` answers for any token, including the empty one, which is what
 * lets route tests omit cookies instead of hand-building sessions everywhere.
 */
export function fakeAuth(principal: TestPrincipal = {}): AppAuthDependencies {
  const user = testUser(principal)
  const privileged = principal.privileged !== false
  const invite: InviteCode = { id: 'invite-1', code: 'TESTCODE', role: privileged ? 'admin' : 'member', state: 'open', createdAt: user.createdAt }

  return {
    cookieSecure: false,
    ttlMs: 60 * 60 * 1000,
    sessions: {
      create: async () => ({ token: 'test-session-token', expiresAt: '2999-01-01T00:00:00.000Z' }),
      // Answers for any token, including the empty one a cookie-less test sends. Refusing an absent
      // token is the real store's job and is covered by test/sessions.test.mts.
      lookup: async () => principal.anonymous ? undefined : {
        sessionId: 'test-session',
        organizationId: principal.organizationId ?? ORG,
        userId: user.id,
        role: user.role,
        privileged,
        status: user.status,
        expiresAt: '2999-01-01T00:00:00.000Z',
      },
      refresh: async () => undefined,
      revokeByToken: async () => {},
      revokeForUser: async () => {},
      markLogin: async () => {},
      purgeExpired: async () => {},
    },
    accounts: {
      register: async () => ({ kind: 'ok', organizationId: principal.organizationId ?? ORG, user }),
      findForLogin: async () => undefined,
      findById: async () => user,
      getCredential: async () => ({ passwordHash: 'plain-test-hash' }),
      listUsers: async () => [user],
      updateUser: async () => user,
      updatePassword: async () => {},
    },
    invites: {
      create: async () => invite,
      list: async () => [invite],
      revoke: async () => 'revoked',
      claim: async () => ({ id: 'invite-1', role: privileged ? 'admin' : 'member' }),
    },
    // A reversible non-cryptographic stand-in keeps route tests fast; the real scrypt behaviour is
    // covered by test/passwords.test.mts.
    passwords: {
      hash: async plain => `plain-test-hash:${plain}`,
      verify: async (plain, stored) => stored === `plain-test-hash:${plain}`,
      verifyWithDummy: async () => false,
      policy: () => undefined,
    },
  }
}

type TestAppDependencies = Omit<AppDependencies, 'auth'> & { auth?: AppAuthDependencies }

export async function createTestApp(deps: TestAppDependencies, principal: TestPrincipal = {}) {
  return createApp({ ...deps, auth: deps.auth ?? fakeAuth(principal) })
}
