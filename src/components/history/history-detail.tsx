import type { ServerHistoryItem } from '@/serverAuditGateway'
import { parseAuditResult } from '@/auditResult'
import { AuditResultView } from '@/components/audit/AuditResultView'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { AuditFeedbackInput } from '@/auditFeedback'

interface HistoryDetailProps { item: ServerHistoryItem | null; onOpenChange: (open: boolean) => void; onSaveFeedback: (auditId: string, input: AuditFeedbackInput) => Promise<void>; onExport: (item: ServerHistoryItem) => void }

export function HistoryDetail({ item, onOpenChange, onSaveFeedback, onExport }: HistoryDetailProps) {
  return <Dialog open={Boolean(item)} onOpenChange={onOpenChange}>{item && <DialogContent className="max-w-3xl"><DialogTitle className="pr-10 text-lg font-semibold">审核详情</DialogTitle><DialogDescription className="mt-1 text-sm text-slate-500">{item.originalFilename} · {new Date(item.createdAt).toLocaleString()}</DialogDescription><div className="mt-5">{item.status === 'failed' ? <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert"><strong>审核失败</strong><p className="mt-1">{item.errorMessage || '请重新上传该文件审核。'}</p></div> : <AuditResultView result={parseAuditResult(item.result)} filename={item.originalFilename} compact auditId={item.id} auditTime={item.createdAt} feedback={item.feedback} onSaveFeedback={onSaveFeedback} onExport={() => onExport(item)} />}</div></DialogContent>}</Dialog>
}
