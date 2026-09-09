import type { AuditResult } from './auditResult.ts'

export const AUDIT_FEEDBACK_ERROR_TYPES = ['missed_detection', 'false_positive', 'suggestion_quality', 'other'] as const
export type AuditFeedbackErrorType = typeof AUDIT_FEEDBACK_ERROR_TYPES[number]

export interface AuditFeedbackInput {
  isCorrect: boolean
  errorType: AuditFeedbackErrorType | null
  comment: string
}

export interface AuditFeedback extends AuditFeedbackInput {
  id: string
  auditId: string
  createdAt: string
  updatedAt: string
}

export function normalizeFeedbackInput(input: AuditFeedbackInput): AuditFeedbackInput {
  return {
    isCorrect: input.isCorrect,
    errorType: input.isCorrect ? null : input.errorType,
    comment: input.comment.trim(),
  }
}

export function createAuditExport(input: {
  filename: string
  auditTime: string
  aiResult: AuditResult
  feedback: AuditFeedbackInput | null
}): string {
  return `${JSON.stringify(input, null, 2)}\n`
}

export function downloadAuditExport(input: Parameters<typeof createAuditExport>[0]): void {
  const blob = new Blob([createAuditExport(input)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  const safeName = input.filename.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}._-]+/gu, '-') || 'audit'
  link.href = url
  link.download = `packcheck-${safeName}.json`
  link.click()
  URL.revokeObjectURL(url)
}
