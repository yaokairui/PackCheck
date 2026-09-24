import type { Pool, QueryResultRow } from 'pg'

import type { AuditScope } from './auditScope.ts'
import { ownerCondition } from './auditScope.ts'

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

export interface AuditFeedbackStore {
  get(auditId: string, scope: AuditScope): Promise<AuditFeedback | null>
  upsert(auditId: string, input: AuditFeedbackInput, scope: AuditScope): Promise<AuditFeedback | null>
}

function mapFeedback(row: QueryResultRow): AuditFeedback {
  return {
    id: String(row.id),
    auditId: String(row.audit_id),
    isCorrect: Boolean(row.is_correct),
    errorType: row.error_type ? row.error_type as AuditFeedbackErrorType : null,
    comment: String(row.comment ?? ''),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  }
}

export function createPgAuditFeedbackStore(pool: Pool): AuditFeedbackStore {
  return {
    async get(auditId, scope) {
      const values: unknown[] = [auditId, scope.organizationId]
      const result = await pool.query(
        `SELECT feedback.id, feedback.audit_id, feedback.is_correct, feedback.error_type,
                feedback.comment, feedback.created_at, feedback.updated_at
         FROM audit_feedback feedback
         INNER JOIN audit_items audit ON audit.id = feedback.audit_id
         WHERE feedback.audit_id = $1 AND audit.organization_id = $2${ownerCondition(scope, values, 'audit.')}`,
        values,
      )
      return result.rows[0] ? mapFeedback(result.rows[0]) : null
    },

    // The owner check lives inside the INSERT...SELECT, so a member cannot attach feedback to another
    // user's audit by guessing an id — the select yields no row and nothing is written.
    async upsert(auditId, input, scope) {
      const values: unknown[] = [auditId, scope.organizationId, input.isCorrect, input.errorType, input.comment]
      const result = await pool.query(
        `INSERT INTO audit_feedback (audit_id, is_correct, error_type, comment)
         SELECT id, $3, $4, $5
         FROM audit_items
         WHERE id = $1 AND organization_id = $2 AND status = 'completed'${ownerCondition(scope, values)}
         ON CONFLICT (audit_id) DO UPDATE SET
           is_correct = EXCLUDED.is_correct,
           error_type = EXCLUDED.error_type,
           comment = EXCLUDED.comment,
           updated_at = CURRENT_TIMESTAMP
         RETURNING id, audit_id, is_correct, error_type, comment, created_at, updated_at`,
        values,
      )
      return result.rows[0] ? mapFeedback(result.rows[0]) : null
    },
  }
}
