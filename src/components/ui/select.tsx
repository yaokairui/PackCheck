import * as React from 'react'
import { cn } from '@/lib/utils'

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>

// Deliberately keeps the native dropdown indicator rather than appearance-none plus a hand-drawn
// chevron: it matches the Input chrome without an extra wrapper element, and the OS draws a control
// the user already recognises.
export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn('h-9 w-full cursor-pointer rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:opacity-50', className)}
    {...props}
  >
    {children}
  </select>
))
Select.displayName = 'Select'
