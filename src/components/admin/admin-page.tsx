import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Plus, RefreshCw, Undo2 } from 'lucide-react'
import {
  AuthApiError,
  createInvite,
  fetchAdminUsers,
  fetchInvites,
  revokeInvite,
  updateAdminUser,
} from '@/authApi'
import type { InviteCodeRecord, SessionUser } from '@/authApi'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { friendlyUiError } from '@/uiError'

const inviteStateLabels: Record<InviteCodeRecord['state'], string> = {
  open: '未使用', used: '已使用', revoked: '已撤销', expired: '已过期',
}
const inviteStateTones: Record<InviteCodeRecord['state'], string> = {
  open: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  used: 'border-slate-200 bg-slate-50 text-slate-700',
  revoked: 'border-amber-200 bg-amber-50 text-amber-700',
  expired: 'border-red-200 bg-red-50 text-red-700',
}
const roleLabels: Record<SessionUser['role'], string> = { owner: '所有者', admin: '管理员', member: '普通用户' }

function when(value: string | undefined): string {
  return value ? new Date(value).toLocaleString() : '—'
}

export function AdminPage({ currentUser }: { currentUser: SessionUser | null }) {
  const [invites, setInvites] = useState<InviteCodeRecord[]>([])
  const [users, setUsers] = useState<SessionUser[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [newCode, setNewCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [label, setLabel] = useState('')
  const [role, setRole] = useState<'admin' | 'member'>('member')
  const [expiresInDays, setExpiresInDays] = useState('7')

  const load = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      const [invitePage, userPage] = await Promise.all([fetchInvites(), fetchAdminUsers()])
      setInvites(invitePage.items)
      setUsers(userPage.items)
    } catch (cause) {
      setError(friendlyUiError(cause, '账号数据加载失败'))
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const issue = async () => {
    setBusy(true)
    setError('')
    try {
      const days = expiresInDays.trim() ? Number(expiresInDays) : undefined
      const created = await createInvite({ label: label.trim(), role, ...(days ? { expiresInDays: days } : {}) })
      setNewCode(created.code)
      setCopied(false)
      setLabel('')
      setInvites(await fetchInvites().then(page => page.items))
    } catch (cause) {
      setError(cause instanceof AuthApiError ? cause.message : '邀请码创建失败')
    } finally {
      setBusy(false)
    }
  }

  const copyCode = async () => {
    await navigator.clipboard.writeText(newCode)
    setCopied(true)
  }

  const patch = async (user: SessionUser, next: { status?: 'active' | 'disabled'; role?: 'admin' | 'member' }) => {
    setBusy(true)
    setError('')
    try {
      await updateAdminUser(user.id, next)
      setUsers((await fetchAdminUsers()).items)
    } catch (cause) {
      setError(cause instanceof AuthApiError ? cause.message : '账号更新失败')
    } finally {
      setBusy(false)
    }
  }

  return <div className="space-y-5">
    <div className="flex items-end justify-between gap-4">
      <div>
        <h1 id="page-heading" tabIndex={-1} className="text-2xl font-semibold tracking-tight">账号管理</h1>
        <p className="mt-1 text-sm text-slate-500">生成邀请码、管理同事与试用客户的访问权限</p>
      </div>
      <Button variant="secondary" onClick={() => void load()} disabled={busy}><RefreshCw className="size-4" aria-hidden="true" />刷新</Button>
    </div>
    {error && <Alert>{error}</Alert>}

    <Card>
      <CardHeader><CardTitle>生成邀请码</CardTitle><p className="text-sm text-slate-500">每个邀请码只能注册一个账号，注册后立即失效。</p></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_10rem_10rem_auto]">
          <label className="block text-sm font-medium text-slate-700">用途备注
            <Input className="mt-1.5" value={label} onChange={event => setLabel(event.target.value)} placeholder="例如：客户 A 试用 7 天" />
          </label>
          <label className="block text-sm font-medium text-slate-700">注册后角色
            <Select className="mt-1.5" value={role} onChange={event => setRole(event.target.value as 'admin' | 'member')}>
              <option value="member">普通用户</option>
              <option value="admin">管理员</option>
            </Select>
          </label>
          <label className="block text-sm font-medium text-slate-700">有效天数
            <Input className="mt-1.5" type="number" min={1} max={365} value={expiresInDays} onChange={event => setExpiresInDays(event.target.value)} />
          </label>
          <div className="flex items-end"><Button onClick={() => void issue()} disabled={busy}><Plus className="size-4" aria-hidden="true" />生成</Button></div>
        </div>
        {newCode && <div className="flex flex-wrap items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-emerald-800">邀请码只显示这一次，请立刻复制发给对方</p>
            <p className="mt-1 break-all font-mono text-base font-semibold text-emerald-900">{newCode}</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void copyCode()}>{copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}{copied ? '已复制' : '复制'}</Button>
        </div>}
      </CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle>邀请码</CardTitle></CardHeader>
      {invites.length === 0 ? <CardContent><p className="text-sm text-slate-500">还没有生成过邀请码。</p></CardContent> : <Table>
        <TableHeader><TableRow><TableHead>用途备注</TableHead><TableHead>角色</TableHead><TableHead>状态</TableHead><TableHead>使用者</TableHead><TableHead>创建时间</TableHead><TableHead>过期时间</TableHead><TableHead><span className="sr-only">操作</span></TableHead></TableRow></TableHeader>
        <TableBody>{invites.map(invite => <TableRow key={invite.id}>
          <TableCell className="font-medium text-slate-900">{invite.label || '—'}</TableCell>
          <TableCell>{roleLabels[invite.role]}</TableCell>
          <TableCell><Badge className={inviteStateTones[invite.state]}>{inviteStateLabels[invite.state]}</Badge></TableCell>
          <TableCell>{invite.usedByEmail || '—'}</TableCell>
          <TableCell className="tabular-nums">{when(invite.createdAt)}</TableCell>
          <TableCell className="tabular-nums">{when(invite.expiresAt)}</TableCell>
          <TableCell>{invite.state === 'open' && <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setBusy(true); void revokeInvite(invite.id).then(() => fetchInvites()).then(page => setInvites(page.items)).catch(cause => setError(friendlyUiError(cause, '撤销失败'))).finally(() => setBusy(false)) }}><Undo2 className="size-4" aria-hidden="true" />撤销</Button>}</TableCell>
        </TableRow>)}</TableBody>
      </Table>}
    </Card>

    <Card>
      <CardHeader><CardTitle>账号</CardTitle><p className="text-sm text-slate-500">停用会立即让对方已登录的会话失效。</p></CardHeader>
      <Table>
        <TableHeader><TableRow><TableHead>邮箱</TableHead><TableHead>姓名</TableHead><TableHead>角色</TableHead><TableHead>状态</TableHead><TableHead>最近登录</TableHead><TableHead><span className="sr-only">操作</span></TableHead></TableRow></TableHeader>
        <TableBody>{users.map(user => {
          const isSelf = user.id === currentUser?.id
          return <TableRow key={user.id}>
            <TableCell className="font-medium text-slate-900">{user.email}</TableCell>
            <TableCell>{user.displayName}</TableCell>
            <TableCell>{roleLabels[user.role]}</TableCell>
            <TableCell><Badge className={user.status === 'active' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700'}>{user.status === 'active' ? '正常' : '已停用'}</Badge></TableCell>
            <TableCell className="tabular-nums">{when(user.lastLoginAt)}</TableCell>
            <TableCell>
              {/* The console refuses to let an admin lock themselves out of their own account. */}
              <div className="flex justify-end gap-1">
                <Button variant="ghost" size="sm" disabled={busy || isSelf} onClick={() => void patch(user, { role: user.role === 'admin' ? 'member' : 'admin' })}>{user.role === 'admin' ? '降为普通用户' : '设为管理员'}</Button>
                <Button variant="ghost" size="sm" disabled={busy || isSelf} onClick={() => void patch(user, { status: user.status === 'active' ? 'disabled' : 'active' })}>{user.status === 'active' ? '停用' : '启用'}</Button>
              </div>
            </TableCell>
          </TableRow>
        })}</TableBody>
      </Table>
    </Card>
  </div>
}
