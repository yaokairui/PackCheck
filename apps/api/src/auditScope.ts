export type AuditScopeMode = 'self' | 'org'

/**
 * Per-request visibility for audit rows. `organizationId` is always enforced; `mode` decides whether
 * the caller is additionally limited to the rows they created.
 *
 * `privileged` is derived from the persisted membership role when the session is looked up, so a
 * client can never widen its own scope by asking for it.
 */
export interface AuditScope {
  organizationId: string
  userId: string
  mode: AuditScopeMode
  privileged: boolean
}

/**
 * Pushes the owner parameter onto `values` and returns the fragment to AND into a WHERE list.
 * Returns an empty string for organization-wide callers, so this can only ever narrow a query.
 */
export function ownerCondition(scope: AuditScope, values: unknown[], alias = ''): string {
  if (scope.mode !== 'self') return ''
  values.push(scope.userId)
  return ` AND ${alias}created_by_user_id = $${values.length}`
}
