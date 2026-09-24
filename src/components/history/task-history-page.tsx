import { Download, Eye, RefreshCw, Search } from 'lucide-react'
import { useState } from 'react'
import type { ServerTaskHistoryItem } from '@/serverAuditGateway'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { buildTaskHistoryCsv } from './task-history-csv'
import { taskChannelLabel, taskLifecycleLabel, taskModeLabel, taskReviewLabel } from './task-history-labels'
import { historyThumbnailState } from '@/historyUiBehavior'

type TaskHistoryStatus = 'all' | 'pending' | 'processing' | 'completed' | 'failed'

interface TaskHistoryPageProps {
  items: ServerTaskHistoryItem[]
  error: string | null
  search: string
  status: TaskHistoryStatus
  loading: boolean
  isAdmin: boolean
  scope: 'all' | 'mine'
  onSearchChange: (value: string) => void
  onStatusChange: (value: TaskHistoryStatus) => void
  onScopeChange: (value: 'all' | 'mine') => void
  onRefresh: () => void
  onView: (batchId: string) => void
}

export function TaskHistoryPage({ items, error, search, status, loading, isAdmin, scope, onSearchChange, onStatusChange, onScopeChange, onRefresh, onView }: TaskHistoryPageProps) {
  const [thumbnailErrors, setThumbnailErrors] = useState<Record<string, boolean>>({})
  const exportCsv = () => {
    if (items.length === 0) return
    const url = URL.createObjectURL(new Blob([buildTaskHistoryCsv(items)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `packcheck-task-history-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return <div className="space-y-5">
    <div className="flex items-end justify-between gap-4">
      <div>
        <h1 id="page-heading" tabIndex={-1} className="text-2xl font-semibold tracking-tight">审核历史</h1>
        <p className="mt-1 text-sm text-slate-500">查看综合审核任务和识别证据</p>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={onRefresh} disabled={loading}><RefreshCw className="size-4" />刷新</Button>
        <Button variant="secondary" onClick={exportCsv} disabled={items.length === 0}><Download className="size-4" />导出 CSV</Button>
      </div>
    </div>
    <Card>
      <div className="flex flex-wrap gap-3 border-b p-4">
        <label className="relative min-w-64 flex-1">
          <span className="sr-only">搜索产品或客户</span>
          <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400" />
          <Input className="pl-9" value={search} onChange={event => onSearchChange(event.target.value)} placeholder="搜索产品或客户" />
        </label>
        <select value={status} onChange={event => onStatusChange(event.target.value as TaskHistoryStatus)} className="h-9 rounded-md border px-3 text-sm">
          <option value="all">全部</option><option value="pending">待处理</option><option value="processing">审核中</option><option value="completed">已完成</option><option value="failed">系统失败</option>
        </select>
        {/* Only administrators can widen beyond their own rows; the API narrows everyone else. */}
        {isAdmin && <label className="inline-flex h-9 cursor-pointer items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="size-4 accent-indigo-600" checked={scope === 'mine'} onChange={event => onScopeChange(event.target.checked ? 'mine' : 'all')} />只看自己提交的</label>}
      </div>
      {error ? <div className="m-5 rounded border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div> : loading ? <div className="p-12 text-center text-sm text-slate-500">正在加载任务历史…</div> : !items.length ? <div className="p-12 text-center text-sm text-slate-500">暂无审核任务</div> : <Table>
        <TableHeader><TableRow><TableHead>产品 / 客户</TableHead><TableHead>模式</TableHead><TableHead>系统状态</TableHead><TableHead>审核结果</TableHead><TableHead>文件</TableHead><TableHead>渠道</TableHead>{isAdmin && scope === 'all' && <TableHead>提交人</TableHead>}<TableHead>创建时间</TableHead><TableHead><span className="sr-only">操作</span></TableHead></TableRow></TableHeader>
        <TableBody>{items.map(item => <TableRow key={item.batchId}>
          <TableCell><div className="flex items-center gap-2">{historyThumbnailState(item, Boolean(thumbnailErrors[item.batchId])) === 'available' ? <img src={item.thumbnailUrl} alt="" className="size-10 rounded object-cover" onError={() => setThumbnailErrors(value => ({ ...value, [item.batchId]: true }))} /> : <div className="flex size-10 items-center justify-center rounded bg-slate-100 text-center text-[10px] text-slate-500">缩略图不可用</div>}<div><div className="font-medium">{item.productName || '—'}</div><div className="text-xs text-slate-500">{item.customerName || '—'}</div></div></div></TableCell>
          <TableCell>{taskModeLabel(item.auditMode)}</TableCell>
          <TableCell><Badge>{taskLifecycleLabel(item.status)}</Badge></TableCell>
          <TableCell><Badge className={item.reviewStatus === 'blocked' ? 'border-red-200 bg-red-50 text-red-700' : ''}>{taskReviewLabel(item.reviewStatus)}</Badge></TableCell>
          <TableCell>{item.fileCount}</TableCell>
          <TableCell>{taskChannelLabel(item.salesChannel)}</TableCell>
          {isAdmin && scope === 'all' && <TableCell>{item.owner?.displayName || '—'}</TableCell>}
          <TableCell>{new Date(item.createdAt).toLocaleString()}</TableCell>
          <TableCell><Button variant="ghost" size="sm" onClick={() => onView(item.batchId)}><Eye className="size-4" />查看</Button></TableCell>
        </TableRow>)}</TableBody>
      </Table>}
    </Card>
  </div>
}
