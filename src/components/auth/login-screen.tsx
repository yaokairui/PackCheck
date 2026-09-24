import { useState } from 'react'
import { LoaderCircle, LogIn, TicketPlus } from 'lucide-react'
import { AuthApiError, login, register } from '@/authApi'
import type { SessionUser } from '@/authApi'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type AuthTab = 'login' | 'register'

function inviteFromUrl(): string {
  const code = new URLSearchParams(window.location.search).get('invite')?.trim() ?? ''
  if (code) window.history.replaceState({}, '', window.location.pathname)
  return code
}

export function LoginScreen({ onSignedIn }: { onSignedIn: (user: SessionUser) => void }) {
  const invite = inviteFromUrl()
  const [tab, setTab] = useState<AuthTab>(invite ? 'register' : 'login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [inviteCode, setInviteCode] = useState(invite)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const result = tab === 'login'
        ? await login(email, password)
        : await register({ inviteCode, email, displayName: displayName.trim() || undefined, password })
      onSignedIn(result.user)
    } catch (cause) {
      setError(cause instanceof AuthApiError ? cause.message : '无法连接 PackCheck 服务器，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  const tabClass = (active: AuthTab) => cn(
    'flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
    active === tab ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  )

  return <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-lg">PackCheck 包装合规审核</CardTitle>
        <p className="text-sm text-slate-500">请使用公司分配的账号登录，或凭邀请码注册。</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div role="tablist" aria-label="登录方式" className="flex gap-1 rounded-lg bg-slate-100 p-1">
          <button type="button" role="tab" aria-selected={tab === 'login'} className={tabClass('login')} onClick={() => { setTab('login'); setError('') }}>登录</button>
          <button type="button" role="tab" aria-selected={tab === 'register'} className={tabClass('register')} onClick={() => { setTab('register'); setError('') }}>使用邀请码注册</button>
        </div>

        <form className="space-y-3" onSubmit={event => { event.preventDefault(); void submit() }}>
          {tab === 'register' && <>
            <label className="block text-sm font-medium text-slate-700">邀请码
              <Input className="mt-1.5" value={inviteCode} onChange={event => setInviteCode(event.target.value)} placeholder="管理员发给你的 16 位邀请码" autoComplete="off" />
            </label>
            <label className="block text-sm font-medium text-slate-700">姓名（可选）
              <Input className="mt-1.5" value={displayName} onChange={event => setDisplayName(event.target.value)} placeholder="用于在审核历史里显示提交人" autoComplete="name" />
            </label>
          </>}
          <label className="block text-sm font-medium text-slate-700">邮箱
            <Input className="mt-1.5" type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="username" required />
          </label>
          <label className="block text-sm font-medium text-slate-700">密码
            <Input className="mt-1.5" type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete={tab === 'login' ? 'current-password' : 'new-password'} required />
          </label>
          {tab === 'register' && <p className="text-xs text-slate-500">密码至少 12 个字符，且不能与邮箱相同。</p>}

          {error && <Alert>{error}</Alert>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : tab === 'login' ? <LogIn className="size-4" aria-hidden="true" /> : <TicketPlus className="size-4" aria-hidden="true" />}
            {busy ? '处理中…' : tab === 'login' ? '登录' : '注册并登录'}
          </Button>
        </form>
      </CardContent>
    </Card>
  </div>
}
