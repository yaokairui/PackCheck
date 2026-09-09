# Audit Feedback Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a minimal server-mode feedback and single-audit JSON export loop for internal AI-quality evaluation.

**Architecture:** Store one upsertable feedback row per existing `audit_items` row, expose it through the existing audit detail resource plus one PUT endpoint, and render a focused feedback card beside the existing structured result. Keep feedback out of the audit result payload and legacy transport.

**Tech Stack:** PostgreSQL migrations, Fastify, TypeScript, React, Tailwind/shadcn-style local components, Node test runner.

**Spec:** User-approved C2C design in task `c2c_audit_feedback_01`.

## Global Constraints

- Preserve all existing dirty workspace changes; do not reset, checkout, clean, merge, commit, or push.
- Do not modify the AI audit result structure or legacy mode.
- Feedback is available only for successful server-mode audits.
- Export one audit as JSON with filename, audit time, AI result, and feedback.
- Do not add user, payment, reporting, or new multi-tenant behavior.

---

### Task 1: Feedback persistence

**Files:**
- Create: `apps/api/migrations/004_audit_feedback.sql`
- Create: `apps/api/src/auditFeedback.ts`
- Create: `apps/api/test/auditFeedback.test.mts`
- Modify: `apps/api/test/migrations.test.mts`

**Interfaces:**
- Produces: `AuditFeedback`, `AuditFeedbackInput`, and `AuditFeedbackStore.upsert(auditId, input)`.
- Enforces one row per audit with `UNIQUE (audit_id)` and an `audit_items` foreign key.

- [x] Write tests that fail without the migration constraints and store upsert behavior.
- [x] Run the focused tests and confirm the missing implementation fails.
- [x] Add the migration and PostgreSQL store with organization-scoped audit lookup.
- [x] Run the focused tests and confirm they pass.

### Task 2: Feedback API and detail hydration

**Files:**
- Modify: `apps/api/src/auditHistory.ts`
- Modify: `apps/api/src/app.ts`
- Modify: `apps/api/src/server.ts`
- Modify: `apps/api/test/app.test.mts`

**Interfaces:**
- Consumes: `AuditFeedbackStore`.
- Produces: `PUT /api/audits/:id/feedback`; `GET /api/audits/:id` returns `feedback: AuditFeedback | null`.

- [x] Write route tests for correct, incorrect, invalid, missing-audit, and overwrite behavior.
- [x] Run focused API tests and confirm the new routes fail.
- [x] Validate booleans, allowed error types, correctness/error-type consistency, and comment length.
- [x] Attach feedback through the existing detail response without changing audit creation.
- [x] Run focused API tests and confirm they pass.

### Task 3: Renderer gateway, feedback UI, and JSON export

**Files:**
- Create: `src/auditFeedback.ts`
- Create: `src/components/audit/AuditFeedbackCard.tsx`
- Modify: `src/serverAuditGateway.ts`
- Modify: `src/auditContract.ts`
- Modify: `src/App.tsx`
- Modify: `src/components/audit/audit-workbench.tsx`
- Modify: `src/components/audit/AuditResultView.tsx`
- Modify: `src/components/history/history-detail.tsx`
- Modify: `src/uiContracts.test.mts`
- Create: `src/auditFeedback.test.mts`

**Interfaces:**
- Consumes: audit `historyId` returned by server mode and hydrated history details.
- Produces: `saveServerAuditFeedback`, an accessible feedback card, and `exportAuditAsJson`.

- [x] Write failing behavior tests for payload validation/serialization, export fields, and server-only UI contracts.
- [x] Run renderer tests and confirm they fail for missing behavior.
- [x] Preserve `historyId` in server audit responses and queue items without altering legacy responses.
- [x] Implement feedback save/update UI and single-record JSON download.
- [x] Run renderer tests and confirm they pass.

### Task 4: Full verification

**Files:**
- Verify only; no unrelated edits.

- [x] Run `npm test`.
- [x] Run `npm run test:api`.
- [x] Run `npm run type-check`.
- [x] Run `npm run type-check:api`.
- [x] Run `npm run build`.
- [x] Run `git diff --check`.
- [x] Review the scoped diff and verify legacy audit construction is unchanged.
