import { strictEqual } from 'node:assert'
import test from 'node:test'
import { buildTaskHistoryCsv } from './components/history/task-history-csv.ts'

test('buildTaskHistoryCsv exports task identity fields and uses placeholders', () => {
  const csv = buildTaskHistoryCsv([{
    batchId: 'batch-1', customerName: '客户 A', auditMode: 'comparison', salesChannel: 'online', status: 'completed', fileCount: 3, createdAt: '2026-09-14T00:00:00.000Z',
  }])

  strictEqual(csv.startsWith('\uFEFF"任务ID","产品名称","客户名称","审核模式","销售渠道","系统状态","审核结果","文件数","创建时间","完成时间"'), true)
  strictEqual(csv.includes('"batch-1","\u2014","客户 A","对照审核","线上","已完成","\u2014","3","2026-09-14T00:00:00.000Z","\u2014"'), true)
})
