## Purpose

Define an audit-result contract that distinguishes confirmed problems, genuine uncertainty, and optional improvements so users can trust both the final status and the actionable checks.

## ADDED Requirements

### Requirement: Actionable checks use precise severity semantics

The audit result SHALL include checks only when the item requires action or attention. `blocking` SHALL mean a confirmed problem that must be corrected; `review` SHALL mean the system cannot reliably confirm the result because evidence is unreadable, insufficient, or an applicable product attribute cannot be determined; and `suggestion` SHALL mean a non-blocking optimization.

#### Scenario: Normal negative finding
- **WHEN** a check finds no national-level, superlative, medical-claim, or exaggerated-efficacy wording
- **THEN** the result SHALL NOT emit a `review` check merely to record that the check was performed

#### Scenario: Provider actionable-only output
- **WHEN** the provider completes a rule such as checking absolute wording or medical promises
- **THEN** it SHALL return only confirmed problems, genuine uncertainty, or suggestions, and SHALL omit a check for a normal “未发现问题” conclusion

#### Scenario: Ambiguous provider semantics
- **WHEN** a provider check's structure cannot reliably establish whether it is an actionable issue or a normal completed finding
- **THEN** provider-result validation SHALL fail closed rather than use Chinese keyword heuristics or silently guess its meaning

#### Scenario: Confirmed issue
- **WHEN** the evidence confirms a problem such as a mismatched required field
- **THEN** the result SHALL emit a `blocking` check with the issue and correction guidance

#### Scenario: Genuine uncertainty
- **WHEN** the image or evidence is unreadable, insufficient, or cannot reliably establish a product attribute
- **THEN** the result SHALL emit a `review` check marked as requiring confirmation

#### Scenario: Optional improvement
- **WHEN** the packaging is acceptable but an optimization is useful
- **THEN** the result MAY emit a `suggestion`, and that check SHALL NOT by itself prevent a passed result

### Requirement: Final status is determined by the program

The AI SHALL NOT output or control `overallStatus`. The program SHALL calculate it after parsing and deterministic reconciliation using these rules: any `blocking` check produces `blocked`; otherwise any `review`, `verificationStatus=needs_review`, or unreadable check produces `needs_review`; otherwise `coreChecksComplete !== true` produces `needs_review`; otherwise a complete result with no blocking or review checks produces `passed`. Suggestions alone SHALL remain compatible with `passed`.

#### Scenario: Clean complete audit
- **WHEN** there are no blocking or review checks and `coreChecksComplete` is true
- **THEN** `overallStatus` SHALL be `passed`

#### Scenario: Suggestions only
- **WHEN** there are three suggestion checks and no blocking or review checks with `coreChecksComplete` true
- **THEN** `overallStatus` SHALL be `passed` and the result SHALL not contain an artificial manual-confirmation state

#### Scenario: Unreadable evidence
- **WHEN** at least one unreadable/review check remains after reconciliation
- **THEN** `overallStatus` SHALL be `needs_review` and the audit SHALL NOT silently pass

#### Scenario: Incomplete core checks
- **WHEN** `coreChecksComplete` is false and no blocking check exists
- **THEN** `overallStatus` SHALL be `needs_review`

### Requirement: Deterministic protections remain authoritative

Server-side reconciliation SHALL continue to add or replace deterministic findings after AI parsing. Structured barcode values SHALL be compared directly; a confirmed mismatch SHALL be `blocking`; an unavailable package barcode SHALL require `review`/manual confirmation; and unreadable extraction fields SHALL remain represented as unreadable review checks.

#### Scenario: Barcode mismatch
- **WHEN** reference and package structured barcode values are both readable and differ
- **THEN** the server SHALL produce a confirmed `blocking` barcode mismatch regardless of the AI output

#### Scenario: Barcode cannot be read
- **WHEN** the reference barcode is usable but the package barcode is not found or unreadable
- **THEN** the server SHALL produce a barcode confirmation check with review semantics and SHALL NOT pass silently

### Requirement: Provider check protocol is validated fail-closed

Before a Stage B provider result is accepted, every provider check SHALL be an object containing `category`, `severity`, `verificationStatus`, and `issue`, with valid enum values for the categorical fields. Missing or invalid `severity` or `verificationStatus` SHALL cause provider-result validation to fail rather than silently defaulting the check to review. This validation SHALL precede deterministic unreadable and barcode reconciliation, which SHALL still be applied to an accepted result.

#### Scenario: Missing nested severity
- **WHEN** a provider check omits `severity`
- **THEN** the provider result SHALL fail closed with a structured-result validation error and SHALL not be accepted as a review check

#### Scenario: Invalid nested enum
- **WHEN** a provider check uses an unsupported `verificationStatus` or severity value
- **THEN** the provider result SHALL fail closed and SHALL not be normalized into an artificial manual-confirmation item

#### Scenario: Valid result with deterministic additions
- **WHEN** all provider checks pass protocol validation but extraction contains an unreadable field or barcode comparison is deterministic
- **THEN** the accepted result SHALL still receive the server-generated unreadable/barcode reconciliation checks before final status calculation

### Requirement: Audit summary communicates status without noise

The audit summary SHALL support displaying the final status together with counts for blocking, review/manual-confirmation, and suggestion items. Normal completed checks SHALL not default to individual actionable cards; if shown, they SHOULD be collapsed or summarized.

#### Scenario: Passed summary
- **WHEN** a complete audit has no blocking or review checks and has three suggestions
- **THEN** the summary SHALL be able to communicate “审核通过”, zero required changes, zero manual confirmations, and three suggestions, plus that no clear compliance issue was found

#### Scenario: Review summary
- **WHEN** the audit has unresolved unreadable or uncertain checks
- **THEN** the summary SHALL communicate that manual confirmation is required and why at a high level

#### Scenario: Blocking summary
- **WHEN** the audit has one or more blocking checks
- **THEN** the summary SHALL communicate that correction is required before re-audit

### Requirement: Equivalent effective checks are counted once

After provider parsing and deterministic reconciliation, the system SHALL build one effective checks collection for both UI counts and scoring. The preferred identity SHALL be the normalized tuple `category + field + source + location + expected + actual`. When at least one of `field`, `source`, `location`, `expected`, or `actual` exists, all six fields SHALL participate. When all five locator fields are absent, the fallback identity SHALL be `category + severity + verificationStatus + normalized issue`. Stable strings SHALL be normalized at minimum by trimming whitespace; identity SHALL not depend on array order, random values, or runtime object references. Suggestion text SHALL NOT be the primary issue identity. Deduplication SHALL not remove distinct issues merely because their prose is similar when their identity values differ.

#### Scenario: AI duplicates one issue
- **WHEN** two checks have the same category, field, source, expected, and actual values
- **THEN** the effective checks collection SHALL contain one item for UI counting and scoring

#### Scenario: Distinct field issues
- **WHEN** two checks differ in field or expected/actual identity
- **THEN** they SHALL remain separate actionable items

#### Scenario: Same fields but different expected/actual
- **WHEN** two checks have the same category, field, source, and location but different expected or actual values
- **THEN** they SHALL remain distinct effective checks

#### Scenario: Distinct fallback wording suggestions
- **WHEN** two checks have no locator fields and different issue text
- **THEN** they SHALL remain two effective checks even if both are wording suggestions

#### Scenario: Same fallback issue repeats
- **WHEN** two checks have no locator fields and the same category, severity, verification status, and normalized issue
- **THEN** they SHALL produce one effective check and one count/deduction
