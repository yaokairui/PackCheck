import { useState, type FormEvent } from 'react'
import { AuthApiError, changePassword } from '@/authApi'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

interface ChangePasswordDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ChangePasswordDialog({ open, onOpenChange }: ChangePasswordDialogProps) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [saving, setSaving] = useState(false)

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && saving) return
    if (!nextOpen && !saving) {
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setError(null)
      setSuccess(false)
    }
    onOpenChange(nextOpen)
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setSuccess(false)

    if (newPassword.length < 12) {
      setError('新密码至少需要 12 个字符。')
      return
    }
    if (newPassword.length > 200) {
      setError('新密码不能超过 200 个字符。')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('两次输入的新密码不一致。')
      return
    }

    setSaving(true)
    try {
      await changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setSuccess(true)
    } catch (cause) {
      setError(cause instanceof AuthApiError ? cause.message : '修改密码失败，请稍后重试。')
    } finally {
      setSaving(false)
    }
  }

  return <Dialog open={open} onOpenChange={handleOpenChange}>
    <DialogContent className="max-w-md">
      <DialogTitle className="text-lg font-semibold">修改密码</DialogTitle>
      <DialogDescription className="mt-1 text-sm text-slate-500">请输入当前密码和新密码。新密码至少 12 个字符。</DialogDescription>
      <form className="mt-5 space-y-4" onSubmit={event => void submit(event)}>
        <label className="block space-y-1.5 text-sm font-medium text-slate-700">
          当前密码
          <Input type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} required disabled={saving} />
        </label>
        <label className="block space-y-1.5 text-sm font-medium text-slate-700">
          新密码
          <Input type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} minLength={12} maxLength={200} required disabled={saving} />
        </label>
        <label className="block space-y-1.5 text-sm font-medium text-slate-700">
          确认新密码
          <Input type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} minLength={12} maxLength={200} required disabled={saving} />
        </label>
        {error && <Alert>{error}</Alert>}
        {success && <Alert tone="info">密码已修改成功。其他设备上的登录会话已退出。</Alert>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={() => handleOpenChange(false)} disabled={saving}>关闭</Button>
          <Button type="submit" disabled={saving}>{saving ? '正在保存…' : '保存新密码'}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
}
