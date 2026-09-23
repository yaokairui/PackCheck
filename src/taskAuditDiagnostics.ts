export type TaskAuditErrorStage = 'create_failed' | 'polling_failed' | 'polling_timeout' | 'result_parse_failed'

export interface TaskAuditDiagnostic {
  batchId?: string
  stage: TaskAuditErrorStage
  error: string
}

const stageLabels: Record<TaskAuditErrorStage, string> = {
  create_failed: '创建任务失败',
  polling_failed: '任务执行失败',
  polling_timeout: '查询任务超时/连接中断',
  result_parse_failed: '审核结果解析失败',
}

export function createTaskAuditDiagnostic(
  stage: TaskAuditErrorStage,
  error: unknown,
  batchId?: string,
): TaskAuditDiagnostic {
  return {
    ...(batchId ? { batchId } : {}),
    stage,
    error: error instanceof Error ? error.message : typeof error === 'string' ? error : '未知错误',
  }
}

export function formatTaskAuditDiagnostic(diagnostic: TaskAuditDiagnostic): string {
  const id = diagnostic.batchId ? `（任务 ID：${diagnostic.batchId}）` : ''
  return `${stageLabels[diagnostic.stage]}${id}：${diagnostic.error}`
}

export function logTaskAuditDiagnostic(
  diagnostic: TaskAuditDiagnostic,
  logger: Pick<Console, 'error'> = console,
): void {
  logger.error({
    batchId: diagnostic.batchId,
    stage: diagnostic.stage,
    error: diagnostic.error,
  })
}
