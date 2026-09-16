import type { ServerTaskHistoryItem } from '../../serverAuditGateway'
import { taskChannelLabel, taskLifecycleLabel, taskModeLabel, taskReviewLabel } from './task-history-labels.ts'

const headers = ['任务ID', '产品名称', '客户名称', '审核模式', '销售渠道', '系统状态', '审核结果', '文件数', '创建时间', '完成时间']
const valueOrPlaceholder = (value: string | null | undefined) => value || '—'
const escapeCsv = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`

export function buildTaskHistoryCsv(items: ServerTaskHistoryItem[]) {
  const rows = items.map(item => [
    item.batchId,
    valueOrPlaceholder(item.productName),
    valueOrPlaceholder(item.customerName),
    taskModeLabel(item.auditMode),
    taskChannelLabel(item.salesChannel),
    taskLifecycleLabel(item.status),
    taskReviewLabel(item.reviewStatus),
    item.fileCount,
    item.createdAt,
    valueOrPlaceholder(item.completedAt),
  ])

  return `\uFEFF${[headers, ...rows].map(row => row.map(escapeCsv).join(',')).join('\n')}`
}
