import { AlertCircle, CheckCircle2, Clipboard, Download } from 'lucide-react'
import { useState } from 'react'
import type { AuditResult } from '@/auditResult'
import { describeAuditError } from '@/uiError'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ViolationCard } from './ViolationCard'
import { AuditFeedbackCard } from './AuditFeedbackCard'
import type { AuditFeedback, AuditFeedbackInput } from '@/auditFeedback'

interface AuditResultViewProps {
  result?: AuditResult
  previewUrl?: string
  filename: string
  status?: 'pending' | 'auditing' | 'completed' | 'error'
  error?: string
  compact?: boolean
  auditId?: string
  auditTime?: string
  feedback?: AuditFeedback | null
  onSaveFeedback?: (auditId: string, input: AuditFeedbackInput) => Promise<void>
  onExport?: () => void
}

export function AuditResultView({ result, previewUrl, filename, status = 'completed', error, compact = false, auditId, auditTime, feedback, onSaveFeedback, onExport }: AuditResultViewProps) {
  const [copied, setCopied] = useState(false)
  const errorState = describeAuditError(error)
  const passed = Boolean(result && !result.violations.length && !result.fallbackText)
  const copy = async () => {
    if (!result?.correctedText) return
    await navigator.clipboard.writeText(result.correctedText)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 3000)
  }

  const results = <div className="min-w-0 space-y-4">
    <Card>
      <CardHeader><div className="flex flex-wrap items-center justify-between gap-3"><CardTitle>审核摘要</CardTitle><div className="flex items-center gap-2">{result && <><Badge className="border-red-200 bg-red-50 text-red-700">{result.violations.length} 必须修改</Badge><Badge className="border-amber-200 bg-amber-50 text-amber-700">{result.suggestions.length} 优化建议</Badge></>}{status === 'completed' && result && auditTime && onExport && <Button variant="secondary" size="sm" onClick={onExport}><Download className="size-3.5" aria-hidden="true" />导出 JSON</Button>}</div></div></CardHeader>
      <CardContent>
        {status === 'auditing' && <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800" role="status">正在审核，请稍候…</div>}
        {status === 'pending' && <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">文件已加入队列，等待审核。</div>}
        {status === 'error' && <div className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert"><AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><div><strong>{errorState.title}</strong><p className="mt-1 leading-6">{errorState.message}</p></div></div>}
        {passed && <div className="flex gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-800"><CheckCircle2 className="size-5 shrink-0" aria-hidden="true" /><div><strong>审核通过</strong><p className="mt-1 text-sm">未发现明显违规内容</p></div></div>}
        {result?.fallbackText && <div className="whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">{result.fallbackText}</div>}
      </CardContent>
    </Card>

    {result?.violations.map((item, index) => <ViolationCard key={`v-${index}`} type={`必须修改 · ${item.type}`} text={item.text} issue={item.issue} suggestion={item.suggestion} />)}
    {result?.suggestions.map((item, index) => <ViolationCard key={`s-${index}`} type={`优化建议 · ${item.type}`} text={item.text} suggestion={item.suggestion} />)}

    {result?.correctedText && <Card><CardHeader className="flex-row items-center justify-between"><CardTitle>修正文案</CardTitle><Button variant="ghost" size="sm" onClick={() => void copy()}><Clipboard className="size-3.5" aria-hidden="true" />复制文本</Button></CardHeader><CardContent><pre className="whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-4 font-mono text-sm leading-6 text-slate-700">{result.correctedText}</pre></CardContent></Card>}
    {status === 'completed' && result && auditId && onSaveFeedback && <AuditFeedbackCard feedback={feedback} onSave={input => onSaveFeedback(auditId, input)} />}
    <div className="sr-only" aria-live="polite">{copied ? '文本已复制' : ''}</div>
  </div>

  if (compact) return results
  return <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(320px,0.9fr)_minmax(420px,1.1fr)]">
    {previewUrl && <Card className="min-w-0"><CardHeader><CardTitle>包装预览</CardTitle><p className="truncate text-sm text-slate-500" title={filename}>{filename}</p></CardHeader><CardContent><div className="flex min-h-72 items-start justify-center overflow-hidden rounded-lg bg-slate-100 p-4"><img src={previewUrl} alt={`${filename} 包装预览`} className="max-w-full object-contain" /></div></CardContent></Card>}
    {results}
  </div>
}
