import { AlertCircle, CheckCircle2, Clipboard, Download } from 'lucide-react'
import { useState } from 'react'
import { calculateOverallStatus, type AuditResult } from '@/auditResult'
import { describeAuditError } from '@/uiError'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ViolationCard } from './ViolationCard'
import { AuditFeedbackCard } from './AuditFeedbackCard'
import type { AuditFeedback, AuditFeedbackInput } from '@/auditFeedback'
import { orderStructuredChecks } from '@/auditCheckDisplay'

const categoryLabels = { field_mismatch: '信息不一致', compliance_risk: '合规风险', missing_information: '信息缺失', unreadable: '无法确认', wording_suggestion: '文案建议' }
const severityLabels = { blocking: '必须修改', review: '人工确认', suggestion: '建议' }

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
  const overallStatus = result?.overallStatus ?? (result?.checks ? calculateOverallStatus({
    coreChecksComplete: result.coreChecksComplete,
    checks: result.checks,
  }) : (result && !result.fallbackText && result.violations.length === 0 ? 'passed' : 'blocked'))
  const passed = Boolean(result && overallStatus === 'passed' && !result.fallbackText)
  const structured = result?.checks !== undefined
  const blockingCount = structured ? result?.checks?.filter(check => check.severity === 'blocking').length ?? 0 : result?.violations.length ?? 0
  const reviewCount = structured ? result?.checks?.filter(check => check.severity === 'review' || check.verificationStatus === 'needs_review').length ?? 0 : 0
  const suggestionCount = structured ? result?.checks?.filter(check => check.severity === 'suggestion').length ?? 0 : result?.suggestions.length ?? 0
  const orderedChecks = structured ? orderStructuredChecks(result.checks ?? []) : []
  const copy = async () => {
    if (!result?.correctedText) return
    await navigator.clipboard.writeText(result.correctedText)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 3000)
  }

  const results = <div className="min-w-0 space-y-4">
    <Card>
      <CardHeader><div className="flex flex-wrap items-center justify-between gap-3"><CardTitle>审核摘要</CardTitle><div className="flex items-center gap-2">{result && <><Badge className="border-red-200 bg-red-50 text-red-700">{blockingCount} 必须修改</Badge>{structured && <Badge className="border-amber-200 bg-amber-50 text-amber-700">{reviewCount} 人工确认</Badge>}<Badge className="border-amber-200 bg-amber-50 text-amber-700">{suggestionCount} {structured ? '建议' : '优化建议'}</Badge></>}{status === 'completed' && result && auditTime && onExport && <Button variant="secondary" size="sm" onClick={onExport}><Download className="size-3.5" aria-hidden="true" />导出 JSON</Button>}</div></div></CardHeader>
      <CardContent>
        {status === 'auditing' && <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800" role="status">正在审核，请稍候…</div>}
        {status === 'pending' && <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">文件已加入队列，等待审核。</div>}
        {status === 'error' && <div className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert"><AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><div><strong>{errorState.title}</strong><p className="mt-1 leading-6">{errorState.message}</p></div></div>}
        {passed && <div className="flex gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-800"><CheckCircle2 className="size-5 shrink-0" aria-hidden="true" /><div><strong>审核通过</strong><p className="mt-1 text-sm">未发现明显违规内容；核心检查项已完成</p></div></div>}
        {overallStatus === 'needs_review' && <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900"><AlertCircle className="size-5 shrink-0" aria-hidden="true" /><div><strong>需要人工确认</strong><p className="mt-1 text-sm">存在无法可靠读取或需要人工判断的检查项</p></div></div>}
        {overallStatus === 'blocked' && <div className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-red-900"><AlertCircle className="size-5 shrink-0" aria-hidden="true" /><div><strong>发现必须修改问题</strong><p className="mt-1 text-sm">请处理全部阻断项后重新审核</p></div></div>}
        {result?.fallbackText && <div className="whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">{result.fallbackText}</div>}
        {result?.summary && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm leading-6 text-slate-700">{result.summary}</p>}
      </CardContent>
    </Card>

    {result?.violations.map((item, index) => <ViolationCard key={`v-${index}`} type={`必须修改 · ${item.type}`} text={item.text} issue={item.issue} suggestion={item.suggestion} />)}
    {result?.suggestions.map((item, index) => <ViolationCard key={`s-${index}`} type={`优化建议 · ${item.type}`} text={item.text} suggestion={item.suggestion} />)}
    {orderedChecks.map((check, index) => <Card key={`c-${index}`} className={check.severity === 'blocking' ? 'border-red-200' : check.severity === 'review' ? 'border-amber-200' : ''}><CardContent className="space-y-2 p-4"><div className="flex flex-wrap gap-2"><Badge>{severityLabels[check.severity]}</Badge>{check.category && <Badge className="border-slate-200 bg-slate-50 text-slate-700">{categoryLabels[check.category]}</Badge>}{check.field && <span className="text-sm font-medium">{check.field}</span>}</div><p className="text-sm text-slate-800">{check.issue}</p>{check.expected && check.actual && <dl className="grid gap-2 rounded bg-slate-50 p-3 text-sm sm:grid-cols-2"><div><dt className="text-slate-500">审核依据</dt><dd className="font-medium">{check.expected}</dd></div><div><dt className="text-slate-500">实际包装</dt><dd className="font-medium">{check.actual}</dd></div></dl>}{check.suggestion && <p className="text-sm text-slate-600">建议：{check.suggestion}</p>}{(check.source || check.location) && <p className="text-xs text-slate-500">{[check.source, check.location].filter(Boolean).join(' · ')}</p>}</CardContent></Card>)}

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
