import { FileImage, LoaderCircle, Play, RotateCcw, Trash2, Upload } from 'lucide-react'
import type { ChangeEvent, DragEvent } from 'react'
import type { AuditResult } from '@/auditResult'
import { AuditResultView } from './AuditResultView'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { AuditFeedback, AuditFeedbackInput } from '@/auditFeedback'

export interface AuditFileItem { id: string; file: File; preview: string; status: 'pending' | 'auditing' | 'completed' | 'error'; result?: AuditResult; error?: string; auditId?: string; auditTime?: string; feedback?: AuditFeedback | null }

interface AuditWorkbenchProps {
  images: AuditFileItem[]; selectedId: string | null; isAuditing: boolean
  onSelectFiles: (files: File[]) => void; onSelect: (id: string) => void; onAudit: () => void; onClear: () => void
  onSaveFeedback?: (auditId: string, input: AuditFeedbackInput) => Promise<void>; onExport?: (item: AuditFileItem) => void
}

const labels = { pending: '待审核', auditing: '审核中', completed: '已完成', error: '失败' }
const tones = { pending: 'text-slate-600', auditing: 'border-blue-200 bg-blue-50 text-blue-700', completed: 'border-emerald-200 bg-emerald-50 text-emerald-700', error: 'border-red-200 bg-red-50 text-red-700' }

export function AuditWorkbench({ images, selectedId, isAuditing, onSelectFiles, onSelect, onAudit, onClear, onSaveFeedback, onExport }: AuditWorkbenchProps) {
  const receive = (files: FileList | null) => files && onSelectFiles(Array.from(files))
  const drop = (event: DragEvent<HTMLLabelElement>) => { event.preventDefault(); receive(event.dataTransfer.files) }
  const selected = images.find(item => item.id === selectedId)
  const count = (status: AuditFileItem['status']) => images.filter(item => item.status === status).length
  const actionable = count('pending') + count('error')
  return <div className="space-y-5">
    <div><h1 id="page-heading" tabIndex={-1} className="text-2xl font-semibold tracking-tight">包装审核</h1><p className="mt-1 text-sm text-slate-500">上传包装图片、PDF 或 AI 文件进行合规检查</p></div>
    <Card><CardContent className="p-5"><label onDragOver={event => event.preventDefault()} onDrop={drop} className="flex min-h-44 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-6 text-center transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 focus-within:ring-2 focus-within:ring-indigo-500"><div className="mb-3 flex size-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-indigo-600"><Upload className="size-5" aria-hidden="true" /></div><strong className="text-sm">拖拽包装文件到这里</strong><span className="mt-1 text-sm text-slate-500">或点击选择文件，支持 PNG / JPG / PDF / AI</span><span className="mt-4 inline-flex h-9 items-center rounded-md bg-indigo-600 px-3 text-sm font-medium text-white">选择文件</span><input className="sr-only" aria-label="选择包装文件" type="file" accept="image/*,.ai,.pdf,application/pdf" multiple onChange={(event: ChangeEvent<HTMLInputElement>) => { receive(event.target.files); event.target.value = '' }} /></label></CardContent></Card>
    {images.length > 0 && <><Card><div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4"><div><h2 className="font-semibold">审核队列</h2><p className="mt-1 text-xs text-slate-500">已选择 {images.length} 个文件 · {count('completed')} 已完成 · {count('auditing')} 审核中 · {count('pending')} 待审核 · {count('error')} 失败</p></div><div className="flex gap-2"><Button onClick={onAudit} disabled={isAuditing || actionable === 0}>{isAuditing ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}{isAuditing ? '审核中…' : actionable && count('error') ? '开始 / 重试审核' : '开始审核'}</Button><Button variant="secondary" onClick={onClear} disabled={isAuditing}><Trash2 className="size-4" aria-hidden="true" />清空</Button></div></div><div className="divide-y divide-slate-100">{images.map(item => <button key={item.id} type="button" onClick={() => onSelect(item.id)} className={cn('grid w-full grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-3 px-5 py-3 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500', selectedId === item.id && 'bg-indigo-50/70')}><img className="size-12 rounded-md bg-slate-100 object-cover" src={item.preview} alt="" /><div className="min-w-0"><div className="truncate text-sm font-medium text-slate-900" title={item.file.name}>{item.file.name}</div><div className="mt-1 flex items-center gap-2 text-xs text-slate-500"><FileImage className="size-3.5" aria-hidden="true" />{(item.file.size / 1024).toFixed(1)} KB{item.status === 'error' && <RotateCcw className="size-3.5 text-red-500" aria-hidden="true" />}</div></div><Badge className={tones[item.status]}>{labels[item.status]}</Badge></button>)}</div></Card>
      {selected && <AuditResultView result={selected.result} previewUrl={selected.preview} filename={selected.file.name} status={selected.status} error={selected.error} auditId={selected.auditId} auditTime={selected.auditTime} feedback={selected.feedback} onSaveFeedback={onSaveFeedback} onExport={onExport ? () => onExport(selected) : undefined} />}</>}
  </div>
}
