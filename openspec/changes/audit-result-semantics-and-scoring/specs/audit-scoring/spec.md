## Purpose

Define a stable, deterministic 0–100 audit-quality score that communicates overall quality and optimization space without replacing the pass/block/manual-review status contract.

## ADDED Requirements

### Requirement: Score is calculated deterministically from the audit result

The score SHALL be calculated by program logic from an original result that explicitly contains structured `checks` and a boolean `coreChecksComplete`; the AI SHALL NOT provide the authoritative score. The current version SHALL be identified by required metadata `scoreVersion='v2'`, start at 100, deduct 2 per effective suggestion with a total suggestion-deduction cap of 20, deduct 5 per effective uncertainty item with a total uncertainty-deduction cap of 15, deduct 40 per effective blocking item, clamp the raw result to 0–100, then apply the final status-aware range constraints. V2 changes only uncertainty weights/cap from V1; classification, status constraints, suggestion rules, and blocking rules remain unchanged. The scorer SHALL return score version, raw score, effective deduction summary, status limitation, final score, and score band. The ordinary user summary SHALL NOT be required to display the technical score version; API/result JSON/export/debug data MAY retain it.

#### Scenario: No issues
- **WHEN** the audit is complete with no checks requiring action or attention
- **THEN** the score SHALL be 100 and the result SHALL be in the 90–100 “审核通过 / 整体良好” band

#### Scenario: Three suggestions
- **WHEN** the audit is complete and has exactly three suggestions but no blocking or review checks
- **THEN** the score SHALL remain in the 80–100 pass range and the status SHALL remain `passed`

#### Scenario: Many suggestions
- **WHEN** the audit contains a large number of suggestions and no blocking or review checks
- **THEN** suggestion deductions SHALL stop at the configured cap of 20 and SHALL NOT alone drive the score into the 0–59整改 band

#### Scenario: Passed optimization band
- **WHEN** the complete audit has enough suggestions to produce a raw score from 80 through 89 and has no blocking or uncertainty
- **THEN** the final score SHALL remain in 80–89 and the status SHALL remain `passed`

### Requirement: Effective check classification is shared

The scorer and UI counters SHALL classify each check exactly once using this precedence: `blocking` first, then `uncertainty`, then `suggestion`. Uncertainty SHALL include `severity=review`, `verificationStatus=needs_review`, or `unreadable=true`. A check matching multiple categories SHALL count only in the highest-precedence category.

#### Scenario: Mixed severity and verification state
- **WHEN** a check has `severity=suggestion` and `verificationStatus=needs_review`
- **THEN** it SHALL count as one uncertainty item, receive one uncertainty deduction, and SHALL not count as a suggestion

#### Scenario: Blocking precedence
- **WHEN** a malformed or mixed check has blocking severity plus an uncertainty marker
- **THEN** it SHALL count once as blocking and SHALL not receive an additional uncertainty deduction

### Requirement: Equivalent effective checks are deduplicated before scoring

Before classification and deduction, the scorer SHALL deduplicate the reconciled checks using the same effective-check identity as the UI: normalized `category + field + source + location + expected + actual` when any locator field exists, otherwise normalized `category + severity + verificationStatus + issue`. Duplicate identities SHALL produce one effective check and one deduction at most. Suggestion text SHALL not be the primary identity, and identity SHALL not depend on array order, random values, or object references.

#### Scenario: Duplicate provider checks
- **WHEN** the AI emits multiple checks with the same category, field, source, expected, and actual
- **THEN** the scorer SHALL deduct and the UI SHALL count that issue only once

#### Scenario: Separate issues remain separate
- **WHEN** checks differ in their issue identity tuple
- **THEN** each distinct check SHALL remain eligible for one classification and deduction

#### Scenario: Same fields but different expected/actual
- **WHEN** two checks have the same category, field, source, and location but different expected or actual values
- **THEN** they SHALL remain distinct effective checks

#### Scenario: Distinct fallback wording suggestions
- **WHEN** two checks lack locator fields and have different issue text
- **THEN** they SHALL remain distinct effective checks and deductions

#### Scenario: Same fallback issue repeats
- **WHEN** two checks lack locator fields and have the same category, severity, verification status, and normalized issue
- **THEN** they SHALL produce one effective check and one deduction

### Requirement: Score has status-aware final ranges

After raw deductions are clamped to 0–100, the final score SHALL be constrained by the authoritative `overallStatus`: `passed` MUST be 80–100, `needs_review` MUST be 60–79, and `blocked` MUST be 0–59. Blocking remains capped at 59; uncertainty or incomplete core checks without blocking MUST be raised to at least 60 and capped at 79. The score MUST never change `overallStatus`.

#### Scenario: Blocking cap
- **WHEN** at least one blocking check exists
- **THEN** the final score SHALL be at most 59, even if deductions would otherwise produce a higher score

#### Scenario: Review cap
- **WHEN** at least one review/needs-review/unreadable check exists
- **THEN** the final score SHALL be between 60 and 79

#### Scenario: Explainable status limitation
- **WHEN** one review item produces raw score 95 under V2
- **THEN** the score result SHALL report raw score 95, a 5-point uncertainty deduction, a needs-review upper limit of 79, and final score 79

#### Scenario: Uncertainty deduction cap
- **WHEN** at least three distinct uncertainty checks are effective
- **THEN** the total uncertainty deduction SHALL be capped at 15, regardless of additional uncertainty checks

#### Scenario: Existing example results under V2
- **WHEN** an audit has two uncertainty checks and two suggestions
- **THEN** its raw score SHALL be 86 and its `needs_review` final score SHALL be 79
- **WHEN** an audit has two uncertainty checks and four suggestions
- **THEN** its raw score SHALL be 82 and its `needs_review` final score SHALL be 79

#### Scenario: Incomplete core checks cap
- **WHEN** `coreChecksComplete` is false and there are no blocking checks
- **THEN** the final score SHALL be between 60 and 79

#### Scenario: Multiple reviews do not imply整改
- **WHEN** three or more review items produce a raw score below 60 and no blocking item exists
- **THEN** the final score SHALL be raised to at least 60 and the status SHALL remain `needs_review`

### Requirement: Score does not replace final status

The system SHALL expose score and `overallStatus` as separate concepts: status determines whether the audit may pass, while score communicates audit quality and remaining optimization space. The presentation SHALL never infer a passed audit from the numeric score alone.

#### Scenario: High score with blocking
- **WHEN** raw deductions would yield 92 but a blocking check exists
- **THEN** the result SHALL be `blocked`, the score SHALL be between 0 and 59, and the UI SHALL not display “审核通过”

#### Scenario: High score with unresolved review
- **WHEN** raw deductions would yield 85 but an unresolved manual-confirmation check exists
- **THEN** the result SHALL be `needs_review`, the score SHALL be between 60 and 79, and the UI SHALL not display final approval

#### Scenario: Score band wording
- **WHEN** the score is 90–100, 80–89, 60–79, or 0–59
- **THEN** the system SHALL use the corresponding semantics: “审核通过 / 整体良好”, “审核通过，但建议优化”, “待人工确认”, or “需要整改”

#### Scenario: Score cannot promote or demote status
- **WHEN** a numeric score crosses a band boundary while the reconciled checks and core completion state do not change
- **THEN** `overallStatus` SHALL remain determined by its program contract and SHALL not be changed solely by the score

### Requirement: Historical scoreability is explicit and versioned

Only an original persisted result that explicitly contains structured `checks` and explicitly contains a boolean `coreChecksComplete` SHALL receive an authoritative derived score. Explicit `coreChecksComplete=false` SHALL remain scoreable input and produce `needs_review` constraints; a missing field SHALL not be treated as false. A valid structured result without a stored score SHALL derive under the current `scoreVersion='v2'`. A result that cannot satisfy these conditions SHALL display “评分不可用”.

#### Scenario: Explicit incomplete structured history
- **WHEN** history explicitly contains `checks` and `coreChecksComplete=false`
- **THEN** it SHALL be scored under V2 and constrained to the `needs_review` range

#### Scenario: Missing core completion history
- **WHEN** history contains structured-looking data but `coreChecksComplete` is absent
- **THEN** it SHALL not receive a numeric score and SHALL display “评分不可用”

#### Scenario: Version identity
- **WHEN** a score is derived or saved under the current rule set
- **THEN** the result SHALL identify `scoreVersion='v2'`, and later weight changes SHALL use a new version rather than silently changing the meaning of an existing score

### Requirement: Legacy results do not receive fabricated scores

If a persisted result lacks structured checks and a meaningful `coreChecksComplete` state required for deterministic scoring, the system SHALL preserve the compatible legacy audit rendering but SHALL expose no authoritative numeric score and SHALL display an unavailable-score state such as “评分不可用”. Missing structured fields SHALL NOT be converted into an artificial 79 or 59.

#### Scenario: Legacy unstructured result
- **WHEN** history contains only the legacy violations/suggestions shape without structured checks and meaningful core completion
- **THEN** the compatible legacy result SHALL remain visible and the numeric score SHALL be unavailable

#### Scenario: Structured result without persisted score
- **WHEN** history contains valid structured checks and meaningful `coreChecksComplete` but no stored score
- **THEN** live and history views SHALL derive the same authoritative score through the shared scorer
