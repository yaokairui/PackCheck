import { Download, Eye, RefreshCw, Search } from 'lucide-react'
import type { ServerHistoryItem } from '@/serverAuditGateway'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { HistoryDetail } from './history-detail'
import type { AuditFeedbackInput } from '@/auditFeedback'

interface HistoryPageProps {
  items: ServerHistoryItem[]; detail: ServerHistoryItem | null; error: string | null; search: string; status: 'all' | 'completed' | 'failed'
  onSearchChange: (value: string) => void; onStatusChange: (value: 'all' | 'completed' | 'failed') => void
  onRefresh: () => void; onExport: () => void; onView: (id: string) => void; onCloseDetail: () => void
  onSaveFeedback: (auditId: string, input: AuditFeedbackInput) => Promise<void>; onExportItem: (item: ServerHistoryItem) => void
}

export function HistoryPage({ items, detail, error, search, status, onSearchChange, onStatusChange, onRefresh, onExport, onView, onCloseDetail, onSaveFeedback, onExportItem }: HistoryPageProps) {
  return <div className="space-y-5"><div className="flex items-end justify-between gap-4"><div><h1 id="page-heading" tabIndex={-1} className="text-2xl font-semibold tracking-tight">审核历史</h1><p className="mt-1 text-sm text-slate-500">查找和复核团队的包装审核记录</p></div><div className="flex gap-2"><Button variant="secondary" onClick={onRefresh}><RefreshCw className="size-4" aria-hidden="true" />刷新</Button><Button variant="secondary" onClick={onExport} disabled={!items.length}><Download className="size-4" aria-hidden="true" />导出 CSV</Button></div></div>
    <Card><div className="flex flex-wrap gap-3 border-b border-slate-200 p-4"><label className="relative min-w-64 flex-1"><span className="sr-only">按文件名搜索</span><Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400" aria-hidden="true" /><Input className="pl-9" value={search} onChange={event => onSearchChange(event.target.value)} placeholder="按文件名搜索" /></label><label><span className="sr-only">按审核状态筛选</span><select value={status} onChange={event => onStatusChange(event.target.value as HistoryPageProps['status'])} className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"><option value="all">全部状态</option><option value="completed">已完成</option><option value="failed">失败</option></select></label></div>
      {error ? <div className="m-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{error} <button className="ml-2 font-semibold underline" onClick={onRefresh}>重试</button></div> : items.length === 0 ? <div className="p-12 text-center"><p className="font-medium text-slate-700">暂无审核记录</p><p className="mt-1 text-sm text-slate-500">完成首次审核后，记录会出现在这里。</p></div> : <Table><TableHeader><TableRow><TableHead>文件名</TableHead><TableHead>状态</TableHead><TableHead>类型</TableHead><TableHead>文件大小</TableHead><TableHead>审核时间</TableHead><TableHead className="text-right">操作</TableHead></TableRow></TableHeader><TableBody>{items.map(item => <TableRow key={item.id}><TableCell className="max-w-72 truncate font-medium text-slate-900" title={item.originalFilename}>{item.originalFilename}</TableCell><TableCell><Badge className={item.status === 'completed' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700'}>{item.status === 'completed' ? '已完成' : '失败'}</Badge></TableCell><TableCell>{item.mediaType}</TableCell><TableCell className="tabular-nums">{(item.fileSize / 1024).toFixed(1)} KB</TableCell><TableCell className="tabular-nums">{new Date(item.createdAt).toLocaleString()}</TableCell><TableCell className="text-right"><Button variant="ghost" size="sm" onClick={() => onView(item.id)}><Eye className="size-4" aria-hidden="true" />查看</Button></TableCell></TableRow>)}</TableBody></Table>}
    </Card><HistoryDetail item={detail} onOpenChange={open => { if (!open) onCloseDetail() }} onSaveFeedback={onSaveFeedback} onExport={onExportItem} /></div>
}
