import type { ReactNode } from 'react'
import { AlertCircle, X } from 'lucide-react'
import { cn } from '@/lib/utils'

interface AlertProps {
  tone?: 'error' | 'info'
  className?: string
  children: ReactNode
  onDismiss?: () => void
}

export function Alert({ tone = 'error', className, children, onDismiss }: AlertProps) {
  return <div
    role={tone === 'error' ? 'alert' : 'status'}
    className={cn('flex items-start gap-3 rounded-lg border p-4 text-sm leading-6', tone === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-blue-200 bg-blue-50 text-blue-800', className)}
  >
    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <div className="min-w-0 flex-1">{children}</div>
    {onDismiss && <button type="button" onClick={onDismiss} aria-label="关闭提示" className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-red-100/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"><X className="size-4" aria-hidden="true" /></button>}
  </div>
}
