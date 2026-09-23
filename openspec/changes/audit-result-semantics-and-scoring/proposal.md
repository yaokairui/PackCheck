## Why

Stage B currently has a risk of turning successful negative findings (for example, “no absolute wording found”) into `review` checks. That makes a clean audit look unresolved and weakens the distinction between confirmed defects, genuine uncertainty, and optional improvements. The next version needs a deterministic 0–100 quality score without allowing the AI to decide whether an audit passes.

## What Changes

- Tighten the audit-result contract so `review` is reserved for genuine uncertainty such as unreadable evidence or an attribute that cannot be reliably judged.
- Keep normal conclusions such as “no issue found” out of the actionable checks list.
- Preserve server-side reconciliation for unreadable inputs, structured barcode comparison, and final `overallStatus` calculation.
- Add a deterministic audit score derived from structured checks and `coreChecksComplete`, with deductions, caps, a score band, and deduction summary.
- Version the current scoring contract as `v2` and expose enough score explanation to distinguish raw score, deductions, status limitation, and final score. V2 changes only the uncertainty deduction to 5 per effective item with a total cap of 15; blocking and suggestion weights remain unchanged.
- Define score/status invariants so passed is always 80–100, unresolved review is always 60–79, and blocked is always 0–59; the score never changes status.
- Deduplicate equivalent effective checks before both scoring and UI counting so one actual issue cannot be charged multiple times.
- Fail closed when Provider check structure cannot reliably distinguish a normal completed finding from genuine uncertainty; do not infer semantics from natural-language keywords or silently rewrite ambiguous checks.
- Plan UI summaries for score, status, and counts, with completed/no-issue checks summarized or collapsed rather than rendered as a large set of cards.
- Add API, scoring, UI, history-detail, and regression test coverage in a later implementation pass.

## Capabilities

### New Capabilities

- `audit-result-semantics`: Defines actionable check severity semantics, deterministic final status, and the user-facing audit summary contract.
- `audit-scoring`: Defines deterministic versioned 0–100 scoring, effective check classification/deduplication, stable fallback identity rules, score explanations, score bands, status-aware ranges, and legacy-result behavior.

### Modified Capabilities

<!-- No existing capability requirements are changed directly; the new capabilities define the next audit-result contract. -->

## Impact

- Audit review prompt and reconciliation in `apps/api/src/auditService.ts`.
- Final result parsing/status calculation in `src/auditResult.ts`.
- A new pure scoring module, expected at `src/auditScore.ts`.
- Audit result and history-detail presentation in `src/components/audit/AuditResultView.tsx` and `src/components/history/task-history-detail.tsx`.
- API/frontend/unit tests and shared result types. No database schema, deployment configuration, or image-extraction flow changes are in scope.
