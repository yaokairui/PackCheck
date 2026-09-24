import { useCallback, useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { AuthApiError, fetchCurrentUser, logout, subscribeToUnauthorized } from '@/authApi'
import type { SessionUser } from '@/authApi'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

export type AuthStatus = 'loading' | 'unauthenticated' | 'authenticated' | 'unavailable'

export interface AuthSession {
  status: AuthStatus
  user: SessionUser | null
  signedIn: (user: SessionUser) => void
  signOut: () => Promise<void>
  retry: () => void
}

/**
 * Server mode gates the whole app behind a session. Legacy local mode (the Electron build that uses
 * the user's own AI key) is left completely alone and reports `authenticated` with no user.
 */
export function useAuthSession(enabled: boolean): AuthSession {
  const [status, setStatus] = useState<AuthStatus>(enabled ? 'loading' : 'authenticated')
  const [user, setUser] = useState<SessionUser | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!enabled) return
    let active = true
    setStatus('loading')
    fetchCurrentUser()
      .then(result => {
        if (!active) return
        setUser(result.user)
        setStatus('authenticated')
      })
      .catch(cause => {
        if (!active) return
        setUser(null)
        // Only an actual 401 means "not logged in"; anything else is a server we could not read.
        setStatus(cause instanceof AuthApiError && cause.status === 401 ? 'unauthenticated' : 'unavailable')
      })
    return () => { active = false }
  }, [enabled, attempt])

  useEffect(() => {
    if (!enabled) return
    return subscribeToUnauthorized(() => {
      setUser(null)
      setStatus('unauthenticated')
    })
  }, [enabled])

  const signedIn = useCallback((next: SessionUser) => {
    setUser(next)
    setStatus('authenticated')
  }, [])

  const signOut = useCallback(async () => {
    await logout()
    setUser(null)
    setStatus('unauthenticated')
  }, [])

  const retry = useCallback(() => setAttempt(value => value + 1), [])

  return { status, user, signedIn, signOut, retry }
}

export function SessionSplash() {
  return <div className="flex min-h-screen items-center justify-center bg-slate-50">
    <div className="flex items-center gap-3 text-sm text-slate-500" role="status">
      <ShieldCheck className="size-5 animate-pulse text-indigo-600" aria-hidden="true" />
      正在确认登录状态…
    </div>
  </div>
}

export function SessionUnavailable({ onRetry }: { onRetry: () => void }) {
  return <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
    <Card className="w-full max-w-md">
      <CardHeader><CardTitle className="text-lg">无法连接 PackCheck 服务器</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <Alert>服务器没有返回可识别的响应。请确认公司网络或 VPN 已连接，然后重试。</Alert>
        <Button className="w-full" onClick={onRetry}>重新检查</Button>
      </CardContent>
    </Card>
  </div>
}
