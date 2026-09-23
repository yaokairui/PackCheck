import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import { createTaskAuditDiagnostic, formatTaskAuditDiagnostic, logTaskAuditDiagnostic } from './taskAuditDiagnostics.ts'

test('diagnostic formats each failure stage and includes batch id when known', () => {
  const stages = [
    ['create_failed', '创建任务失败'],
    ['polling_failed', '任务执行失败'],
    ['polling_timeout', '查询任务超时/连接中断'],
    ['result_parse_failed', '审核结果解析失败'],
  ] as const
  for (const [stage, label] of stages) {
    const diagnostic = createTaskAuditDiagnostic(stage, new Error('root cause'), 'batch-123')
    strictEqual(formatTaskAuditDiagnostic(diagnostic), `${label}（任务 ID：batch-123）：root cause`)
  }
  strictEqual(formatTaskAuditDiagnostic(createTaskAuditDiagnostic('create_failed', 'offline')), '创建任务失败：offline')
})

test('diagnostic logger emits the structured batchId, stage, and error fields', () => {
  let payload: unknown
  logTaskAuditDiagnostic(createTaskAuditDiagnostic('polling_failed', 'provider failure', 'batch-456'), {
    error: value => { payload = value },
  })
  deepStrictEqual(payload, { batchId: 'batch-456', stage: 'polling_failed', error: 'provider failure' })
})
