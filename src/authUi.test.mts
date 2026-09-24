import { match, strictEqual } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

async function source(path: string): Promise<string> {
  return readFile(new URL(path, import.meta.url), 'utf8')
}

test('server mode is the only thing that gates the app behind a session', async () => {
  const app = await source('./App.tsx')
  // Legacy local mode (the Electron build using the user's own AI key) must stay login-free.
  match(app, /useAuthSession\(isServerAuditMode\)/)
  match(app, /isServerAuditMode && auth\.status === 'unauthenticated'/)
  match(app, /<LoginScreen onSignedIn=\{auth\.signedIn\}/)
  strictEqual(app.includes('VITE_AUDIT_MODE'), true)
})

test('the login screen offers both sign-in and invite-code registration', async () => {
  const login = await source('./components/auth/login-screen.tsx')
  match(login, /使用邀请码注册/)
  match(login, /邀请码/)
  match(login, /type="password"/)
  match(login, /autoComplete="username"/)
  // An invite deep link should prefill the code and then be removed from the address bar.
  match(login, /URLSearchParams\(window\.location\.search\)\.get\('invite'\)/)
  match(login, /history\.replaceState/)
})

test('the session gate distinguishes "not signed in" from "server unreachable"', async () => {
  const gate = await source('./components/auth/auth-gate.tsx')
  match(gate, /'unavailable'/)
  match(gate, /cause\.status === 401 \? 'unauthenticated' : 'unavailable'/)
  match(gate, /subscribeToUnauthorized/)
  // A 401 on the boot probe must not be reported as an expired session.
  match(gate, /SessionUnavailable/)
})

test('navigation hides the shared rule library and account management from members', async () => {
  const shell = await source('./components/app-shell.tsx')
  match(shell, /canManageRules = !serverMode \|\| user\?\.role === 'admin'/)
  match(shell, /label: serverMode \? '共享规则' : '审核规则'/)
  match(shell, /label: '账号管理'/)
  match(shell, /aria-label="退出登录"/)
  // Legacy local mode keeps its API settings entry and its local rule editor.
  match(shell, /aria-label="打开 API 设置"/)
})

test('the admin page never lets an administrator lock themselves out', async () => {
  const admin = await source('./components/admin/admin-page.tsx')
  match(admin, /const isSelf = user\.id === currentUser\?\.id/)
  match(admin, /disabled=\{busy \|\| isSelf\}/)
  match(admin, /邀请码只显示这一次/)
})

test('history exposes the 只看自己 filter only to administrators', async () => {
  const page = await source('./components/history/task-history-page.tsx')
  match(page, /isAdmin && <label/)
  match(page, /只看自己提交的/)
  match(page, /isAdmin && scope === 'all' && <TableHead>提交人<\/TableHead>/)
})

test('no credential or secret is read from a build-time env var', async () => {
  const [authApi, app] = await Promise.all([source('./authApi.ts'), source('./App.tsx')])
  for (const file of [authApi, app]) {
    strictEqual(/VITE_[A-Z_]*(SECRET|PASSWORD|API_KEY)/.test(file), false)
  }
})
