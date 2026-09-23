## 1. Contract and data model

- [x] 1.1 Define the accepted-task response, status response, lifecycle phase values, progress counts, per-file states, and backward-compatible optional fields; verify TypeScript contracts and API contract tests cover pending, processing, review, completed, and failed payloads.
- [x] 1.2 Add additive database migration fields/indexes for persisted task phase/progress, nullable `display_product_name` override, and image archive metadata, preserving original `product_name` and existing rows; verify migration applies to a fresh and existing database.
- [x] 1.3 Add organization-scoped store methods for status snapshots and display-name-only patches; verify patch tests prove original `product_name`, result, review status, item extraction, and lifecycle fields are unchanged, including clear-to-fallback behavior.

## 2. Persistent image archive

- [x] 2.1 Add validated storage-directory configuration and startup directory checks in `config.ts`/`server.ts`; verify a temporary directory is created/accepted and invalid permissions produce a clear startup error.
- [x] 2.2 Implement opaque-key original image writes with MIME/signature validation, byte limits, atomic file handling, and legacy placeholder handling; verify filenames cannot influence filesystem paths and old placeholder rows do not throw.
- [x] 2.3 Implement versioned cached thumbnail generation/storage with bounded dimensions and safe failure behavior; verify a second request reuses the derivative and malformed images return unavailable metadata without breaking task results.
- [x] 2.4 Add original/thumbnail routes using the existing history API access boundary and organization-scoped lookup, with root containment checks and safe content types/cache headers; verify existing-context reads, missing legacy files, cross-organization access, traversal attempts, and unknown item IDs without adding authentication.
- [x] 2.5 Add the named API image volume and environment wiring to `docker-compose.internal.yml`; verify an API container recreation retains a newly stored image while Postgres and web services remain unchanged.

## 3. Asynchronous task processing and API

- [x] 3.1 Refactor task-form submission so it persists the batch/items and received audit images, returns HTTP 202 with `batchId`/pending status, and schedules an API-process background task using the existing sequential extraction/review logic; verify legacy single-image synchronous behavior is unchanged and no partial batch remains on validation/storage failure.
- [x] 3.2 Persist phase transitions and item counts around each existing recognition and comprehensive-review step, using determinate recognition counts and indeterminate comprehensive review; on API startup mark pending/processing rows interrupted/failed without re-invoking AI; verify no automatic duplicate model call occurs.
- [x] 3.3 Extend the existing `GET /api/audit-tasks/:id` detail endpoint for polling and add the restricted display-name PATCH endpoint; verify no duplicate status endpoint is added, 200-character boundaries and unsupported fields are handled, and rename invokes no AI.
- [x] 3.4 Extend history list/detail payloads with latest product name, representative image metadata, grouped item image metadata, and unavailable states; verify legacy records and image failures still return audit results.

## 4. Web gateway and audit workbench

- [x] 4.1 Extend `src/serverAuditGateway.ts` with task creation, status polling, metadata patch, and image URL contracts; verify gateway tests cover HTTP errors, response validation, and optional legacy fields.
- [x] 4.2 Update `task-audit-workbench.tsx` to retain `batchId`, poll the existing detail endpoint with cancellation/backoff, render determinate `x/n` recognition progress or indeterminate comprehensive review, and show 100%/final results only after completed; verify component tests cover success, failure, and transient polling errors.
- [x] 4.3 Ensure the workbench keeps the existing input validation, AI result rendering, and 12-file limit unchanged; verify existing audit request/result tests continue to pass.

## 5. History UI

- [x] 5.1 Update `task-history-page.tsx` to render the saved product name and one representative thumbnail with a non-blocking unavailable state; verify rename and image-load failure do not remove the row or status.
- [x] 5.2 Update `task-history-detail.tsx` to edit the user-facing product name through the restricted display-override PATCH API, show grouped reference/package thumbnails, open a larger image, and navigate previous/next among available images; verify clear override falls back to the original and no audit result changes.
- [x] 5.3 Add image accessibility text, keyboard navigation, loading/error placeholders, and response URL handling without exposing storage keys; verify UI tests cover multi-image navigation and missing legacy images.

## 6. Verification and rollout

- [x] 6.1 Add integration coverage spanning create → poll → complete/fail → list/detail → rename → image read, including old rows with placeholder storage keys; verify the complete suite passes with no AI re-run on metadata edits.
- [ ] 6.2 Run typecheck, lint, API tests, frontend tests, and migration tests; verification: typecheck/tests/build/diff/migration validation pass, but lint remains blocked by the pre-existing ESLint 9 missing `eslint.config.js|mjs|cjs`; no lint configuration was added in this change.
- [x] 6.3 Exercise Docker deployment with the named image volume and container recreation, then document the rollout/rollback and legacy-image behavior; verify persisted images survive and unavailable old images remain non-fatal.
