import type { AuditLifecyclePhase } from './auditContract.ts'
export type PollTask = { status: 'pending' | 'processing' | 'completed' | 'failed'; phase?: AuditLifecyclePhase; completedCount?: number; fileCount: number; result?: unknown; errorMessage?: string }
export type PollOptions = { fetchTask: () => Promise<PollTask>; isCancelled: () => boolean; onProgress: (task: PollTask) => void; onCompleted: (task: PollTask) => void; onFailed: (message: string) => void; onConnectionInterrupted: () => void; sleep?: (ms: number) => Promise<void>; maxTransientErrors?: number }
export async function pollAuditTask(options: PollOptions): Promise<void> {
  const sleep = options.sleep ?? ((ms: number) => new Promise(resolve => setTimeout(resolve, ms))); const maxErrors = options.maxTransientErrors ?? 3; let errors = 0; let delay = 500
  for (;;) {
    if (options.isCancelled()) return
    let task: PollTask
    try { task = await options.fetchTask(); if (options.isCancelled()) return; errors = 0; delay = 500 } catch { if (options.isCancelled()) return; errors += 1; if (errors > maxErrors) { options.onConnectionInterrupted(); return } await sleep(Math.min(4000, delay)); delay *= 2; continue }
    if (options.isCancelled()) return
    options.onProgress(task)
    if (task.status === 'failed') { options.onFailed(task.errorMessage || '审核失败'); return }
    if (task.status === 'completed') { options.onCompleted(task); return }
    await sleep(delay)
  }
}
