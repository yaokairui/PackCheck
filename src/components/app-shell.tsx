import { ClipboardCheck, History, KeyRound, LibraryBig, LogOut, Settings as SettingsIcon, ShieldCheck, UserCog } from 'lucide-react'
import type { ReactNode } from 'react'
import type { SessionUser } from '@/authApi'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type AppPage = 'audit' | 'history' | 'rules' | 'admin'

interface AppShellProps {
  activePage: AppPage
  onPageChange: (page: AppPage) => void
  serverMode: boolean
  onOpenSettings: () => void
  onChangePassword?: () => void
  /** Null in legacy local mode, where there is no account. */
  user?: SessionUser | null
  onSignOut?: () => void
  children: ReactNode
}

export function AppShell({ activePage, onPageChange, serverMode, onOpenSettings, onChangePassword, user, onSignOut, children }: AppShellProps) {
  // The shared rule library is the company's compliance know-how, so in server mode only
  // administrators may open it. Legacy local mode edits the user's own local rules.
  const canManageRules = !serverMode || user?.role === 'admin' || user?.role === 'owner'
  const items = [
    { id: 'audit' as const, label: '审核工作台', icon: ClipboardCheck },
    ...(serverMode ? [{ id: 'history' as const, label: '审核历史', icon: History }] : []),
    ...(canManageRules ? [{ id: 'rules' as const, label: serverMode ? '共享规则' : '审核规则', icon: LibraryBig }] : []),
    ...(serverMode && canManageRules ? [{ id: 'admin' as const, label: '账号管理', icon: UserCog }] : []),
  ]
  return <div className="min-h-screen bg-slate-50 text-slate-900">
    <header className="fixed inset-x-0 top-0 z-30 flex h-14 items-center border-b border-slate-200 bg-white px-5">
      <div className="flex items-center gap-3"><div className="flex size-8 items-center justify-center rounded-lg bg-indigo-600 text-white"><ShieldCheck className="size-4" aria-hidden="true" /></div><div><div className="text-sm font-semibold leading-tight">PackCheck</div><div className="text-[11px] text-slate-500">包装合规审核</div></div></div>
      <div className="ml-auto flex items-center gap-3">
        <span className="inline-flex items-center gap-2 text-xs text-slate-500"><span className="size-2 rounded-full bg-emerald-500" />{serverMode ? '企业服务模式' : '本地模式'}</span>
        {serverMode && user && <span className="max-w-56 truncate text-xs text-slate-500" title={user.email}>{user.displayName}</span>}
        {serverMode && user && onChangePassword && <Button variant="ghost" size="sm" onClick={onChangePassword}><KeyRound className="size-4" aria-hidden="true" /><span>修改密码</span></Button>}
        {serverMode && onSignOut && <Button variant="ghost" size="icon" onClick={onSignOut} aria-label="退出登录"><LogOut className="size-4" aria-hidden="true" /></Button>}
        {!serverMode && <Button variant="ghost" size="icon" onClick={onOpenSettings} aria-label="打开 API 设置"><SettingsIcon className="size-4" aria-hidden="true" /></Button>}
      </div>
    </header>
    <aside className="fixed bottom-0 left-0 top-14 z-20 w-52 border-r border-slate-200 bg-white p-3">
      <nav aria-label="主导航" className="space-y-1">
        {items.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => onPageChange(id)} aria-current={activePage === id ? 'page' : undefined} className={cn('flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500', activePage === id && 'bg-indigo-50 text-indigo-700')}><Icon className="size-4" aria-hidden="true" />{label}</button>)}
      </nav>
      <div className="absolute bottom-4 left-4 right-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-500">支持 PNG、JPG、PDF 和 PDF 兼容 AI 文件</div>
    </aside>
    <main className="min-w-0 pl-52 pt-14"><div className="mx-auto max-w-[1480px] p-6">{children}</div></main>
  </div>
}
