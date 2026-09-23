## Context

The current review flow parses AI checks, adds unreadable extraction checks, reconciles barcode values, and computes `overallStatus` on the server. The current UI and history detail already share `AuditResultView`, while legacy result fields remain supported by `parseAuditResult`. This change adds a pure score contract around that existing boundary and tightens the semantics of provider-produced checks.

## Goals / Non-Goals

**Goals:**

- Make the provider prompt and result normalization distinguish actionable uncertainty from successful negative findings.
- Keep status calculation and deterministic barcode/unreadable protections authoritative on the server.
- Add a pure, reusable score calculation that can be used by live results and history results.
- Derive scores at read/presentation time for valid structured results that do not persist a score, while showing “评分不可用” for legacy results without structured checks and meaningful core completion.
- Treat only results whose original payload explicitly contains an array `checks` and a boolean `coreChecksComplete` as scoreable; distinguish explicit `false` from a missing field.

**Non-Goals:**

- No change to image extraction, database schema, deployment configuration, or AI model/provider selection.
- No AI-generated score or AI-controlled `overallStatus`.
- No requirement to persist score as a new database field in this version.

## Decisions

- **One pure scoring boundary:** `src/auditScore.ts` exposes `calculateAuditScore(result)` returning `scoreVersion: 'v2'`, raw score, effective deductions, status limitation, final score, and band. This avoids duplicating rules between live and history views and makes score tests independent of React/API wiring.
- **Version 2 deductions:** start at 100; deduct 2 per effective suggestion, capped at 20 total; deduct 5 per effective uncertainty, capped at 15 total; deduct 40 per effective blocking item. Clamp raw score to 0–100, then constrain by authoritative status: passed 80–100, needs_review 60–79, blocked 0–59. Only the uncertainty deduction changes from V1; classification, status limits, blocking weight, and suggestion weight/cap do not change.
- **One effective classification:** classify each check once with precedence blocking > uncertainty > suggestion. Uncertainty includes review severity, needs-review verification, and unreadable markers. The same classifier feeds score deductions and UI counts.
- **Deterministic effective-check deduplication:** after reconciliation and before scoring/presentation, prefer the normalized identity `category + field + source + location + expected + actual`. If any locator field exists, all six fields participate; if all locator fields are absent, use `category + severity + verificationStatus + normalized issue`. Trim stable strings and do not depend on array order, random values, object references, or suggestion wording as the primary identity. The same effective checks collection feeds score deductions and UI counts.
- **Explainable status limitation:** retain raw deductions separately from the status-aware adjustment. For example, one review yields raw score 95 under V2 but is reported with a needs-review upper limit of 79, producing final 79 and an explicit status limitation.
- **Versioned scoring:** name the current rule set `v2` and return `scoreVersion`. V2 supersedes V1's uncertainty weight by changing it from 15 per item without a cap to 5 per item with a 15-point cap. Do not silently reinterpret persisted scores under later weights; no database schema or score persistence changes are introduced by this adjustment.
- **Fail-closed nested protocol validation:** validate every provider check object before accepting it, including required category, severity, verificationStatus, and issue fields plus enum values. Structural validation and existing unreadable/barcode reconciliation are deterministic. If the check structure cannot reliably distinguish a normal completed finding from genuine uncertainty, the result fails closed. The server MUST NOT inspect Chinese keywords in `issue`, `summary`, or other natural-language text, and MUST NOT silently delete, downgrade, or convert an ambiguous review check.
- **Status before presentation:** retain `calculateOverallStatus` as the authority and derive score from the reconciled result. UI code must not use score as a substitute for status.
- **Provider semantics without semantic guessing:** strengthen the Stage B prompt/output contract and regression tests so normal findings are omitted. Only deterministic structural validation and existing unreadable/barcode reconciliation may transform data; ambiguous Provider check semantics fail closed. The ordinary summary shows score, status, counts, and necessary deduction explanation without requiring a technical score-version label. History detail reuses the same parsed result and score path.

## Risks / Trade-offs

- [Risk] Existing persisted/legacy results may lack `coreChecksComplete` or structured checks → [Mitigation] require explicit original `checks` plus boolean `coreChecksComplete`; preserve explicit false as scoreable needs-review input, but show “评分不可用” when either field is missing.
- [Risk] Provider output may still classify a successful negative finding as review → [Mitigation] make the prompt explicit, add regression fixtures, and keep deterministic reconciliation/normalization authoritative.
- [Risk] Fixed deductions may not match product perception of quality → [Mitigation] isolate the agreed V2 2/20/5/15-cap/40 constants and deduction summary so later tuning does not change status semantics.
- [Risk] Rendering every completed check can reintroduce visual noise → [Mitigation] render only actionable checks by default and use a collapsed aggregate for completed checks if later exposed.
