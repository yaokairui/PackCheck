## 1. Result contract and provider semantics

- [x] 1.1 Extend the shared audit-result types/normalization so checks obey blocking/review/suggestion semantics and normal negative findings cannot become review; verify with parsing and provider-fixture tests for “未发现绝对化用语”, “未发现医疗承诺”, and “未发现夸大功效表述”.
- [x] 1.2 Tighten `apps/api/src/auditService.ts` Stage B prompt/output handling to forbid review checks that only record a completed check; validate every nested provider check’s required `category`, `severity`, `verificationStatus`, and `issue` fields and enum values before accepting it; verify malformed nested checks fail closed rather than defaulting to review.
- [x] 1.3 Preserve and regression-test deterministic unreadable additions, barcode structured-value comparison, barcode-unreadable manual confirmation, and server-side `overallStatus` recomputation.
- [x] 1.4 Add semantic regression fixtures proving normal negative findings are omitted, without adding Chinese keyword heuristics; verify ambiguous Provider check semantics fail closed without deletion, downgrade, or conversion, and accepted results still receive deterministic unreadable/barcode reconciliation.

## 2. Deterministic scoring

- [x] 2.1 Add `src/auditScore.ts` with `calculateAuditScore(...)`, versioned scoring metadata, shared effective classification precedence blocking > uncertainty > suggestion, the explicit structured-identity/fallback-identity deduplication rules, score bands, and raw/final score explanation. The current V2 constants are 2-per-suggestion/20-total-cap, 5-per-uncertainty/15-total-cap, and 40-per-blocking; verify mixed markers and duplicate checks without double counting.
- [x] 2.2 Implement calculation order and status-aware ranges: raw deductions, clamp 0–100, then passed 80–100, needs_review 60–79, blocked 0–59; verify one review → raw 95/final 79 with an explanation, two reviews → raw 90/final 79, uncertainty cap → raw 85/final 79, one blocking → 59, and three suggestions → 94.
- [x] 2.3 Upgrade the scorer to `scoreVersion='v2'`, change only uncertainty to -5 per effective item capped at 15, preserve suggestion/blocking rules and status constraints, and cover the reported two-review examples (raw 86 and 82, each final 79); verify no result fields or persistence/database contracts changed.

## 3. API and presentation

- [x] 3.1 Expose the derived score alongside the reconciled result without allowing AI input to override it; require original structured `checks` plus explicit boolean `coreChecksComplete`, preserve explicit false, and verify missing fields/legacy results show “评分不可用” rather than an artificial score.
- [x] 3.2 Update `src/components/audit/AuditResultView.tsx` to render score/unavailable state, raw/final explanation, status limitation, blocking/review/suggestion counts, and concise status-specific copy using the shared effective checks; retain `scoreVersion` in result/API/export/debug metadata without requiring a visible `v1` label in the ordinary summary; verify passed, manual-review, blocked, and legacy cases.
- [x] 3.3 Update `src/components/history/task-history-detail.tsx` to reuse the same parsing/scoring presentation path; verify valid historical structured results match live scores and legacy results show no authoritative score.
- [x] 3.4 Keep normal completed checks collapsed or summarized rather than default actionable cards; verify a clean result does not render a large set of review-like cards.

## 4. End-to-end verification

- [x] 4.1 Add/extend API and frontend regression scenarios for: no issues, three suggestions, no absolute wording found, one unreadable item, one blocking item, blocking plus suggestions, incomplete core checks, deterministic barcode mismatch, and unreadable barcode; verify each expected status and score cap.
- [x] 4.2 Run the repository’s relevant typecheck, lint, unit, API, and frontend test commands and verify no database schema, deployment configuration, or image-extraction changes were introduced.
