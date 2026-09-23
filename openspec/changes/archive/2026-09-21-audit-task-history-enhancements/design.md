## Context

当前 `task-audit-workbench.tsx` sends all base64 images to one synchronous task request and shows only a spinner. `auditHistory.ts` already models batch/file lifecycle fields and writes `storage_key`, but `record`/`recordTask` use `not-stored-internal-pilot`; `getTask` does not expose image URLs. `app.ts` owns task routes and validation, while `config.ts`/`server.ts` are the natural locations for storage configuration and startup preparation. Migration `005_audit_tasks.sql` adds task metadata but no image archive model. Docker persists Postgres only.

## Goals / Non-Goals

**Goals:**

- Preserve the existing final audit result JSON, AI extraction/review logic, and legacy history readability.
- Make batch creation, polling, metadata patching, image persistence, safe reads, thumbnails, and Docker persistence explicit contracts.
- Keep organization scoping and predictable operational behavior across local and container deployments.

**Non-Goals:**

- No change to AI prompts, barcode/recognition algorithms, review rules, or result semantics.
- No attempt to reconstruct images for historical rows that never stored bytes.
- No general-purpose file browser or arbitrary upload/download endpoint.

## Decisions

1. **Create-then-process task protocol.** Task-form `POST /api/audits` returns HTTP 202 with `batchId` and `pending`; the existing `GET /api/audit-tasks/:id` is the sole polling/detail resource and gains phase/count/item-progress/final-result fields. The API process runs a background task in process, keeping existing per-file sequential extraction and review order. No Redis, BullMQ, independent worker, or new infrastructure is introduced. The legacy single-image `/api/audits` synchronous contract remains unchanged.

2. **Persist progress in existing batch/item rows.** Use batch status and counts as the source of truth; use item status/timestamps for `completed/total`. Add a narrowly defined phase field (or equivalent derivation) and explicit progress response mapping rather than a time-based percentage. Recognition is determinate; comprehensive review is indeterminate unless a real percentage is persisted; completion alone is 100%.

3. **Separate metadata mutation from audit execution.** Add a batch PATCH contract accepting only a display-name value. Add `display_product_name` as a nullable override while preserving `product_name` as the original audit input passed to AI. List/detail/search use `COALESCE(display_product_name, product_name)`; clearing the override falls back to the original. The store method updates only the override and never touches result, review status, item extraction, or lifecycle state.

4. **Filesystem archive with opaque keys and cached derivatives.** Introduce a configured `AUDIT_STORAGE_DIR` defaulting to an API-owned data directory, generate UUID/random opaque keys, preserve media type separately, and write originals atomically. Store thumbnail derivatives alongside originals with a deterministic versioned derivative key or a nullable thumbnail key; generate on first write/read and reuse. Legacy placeholder keys resolve to unavailable rather than filesystem paths.

5. **Dedicated image routes, not raw path exposure.** Return item image metadata/URLs from history responses and serve original/thumbnail routes after database ownership checks using the existing history API access boundary and organization-scoped lookup. Resolve the stored key against the configured root and reject absolute/traversal paths. Set content type from validated persisted metadata, not request input. Do not introduce authentication.

6. **Durability via a separate Docker volume.** Mount a named `packcheck-internal-audit-images` volume at the configured storage directory. Startup creates/verifies the directory and fails fast only for configuration/permission errors; missing legacy files remain normal data. Local tests use a temporary directory.

7. **Crash recovery and backward-compatible response evolution.** On API startup, pending/processing batches left by the prior process are marked interrupted/failed without re-running AI. Users resubmit to retry. Add optional progress/image fields to existing history payloads; existing clients can continue rendering text/result fields; new clients use URLs and availability flags. Empty or unavailable images are represented explicitly and never make a batch detail request fail.

## Risks / Trade-offs

- [Risk] A process crash between file write and database commit can leave orphan files. → Write under a temporary opaque key, commit metadata after durable write, and expose the non-destructive `findOrphanAuditFiles(root, referencedKeys)` diagnostic; it reports only unreferenced stable files, ignores temporary files, and never deletes files on request paths.
- [Risk] A process crash after batch creation can leave `pending` work. → On startup mark pending/processing rows interrupted/failed without automatic AI retry; the user explicitly resubmits, avoiding duplicate model calls and charges.
- [Risk] Thumbnail generation can consume CPU or expose malformed image data. → Validate MIME/signatures, cap dimensions/bytes, cache derivatives, and isolate image errors from history result reads.
- [Risk] Direct image URLs may be replayed. → Require the same existing history API access boundary and organization-scoped lookup, and use opaque item identifiers; do not expose filesystem paths or add a new authentication layer.
- [Risk] Synchronous compatibility callers may expect a final result from POST. → Document the accepted-task response and update the web gateway/workbench together; retain a compatibility adapter only where existing non-task audit callers depend on the old endpoint.

## Migration Plan

1. Deploy schema additions and indexes in an additive migration; existing rows keep their placeholder keys and remain readable.
2. Deploy storage configuration and Docker volume before enabling new task writes.
3. Deploy API status, patch, image routes and worker changes, then update the gateway and UI polling/image rendering.
4. Verify new tasks contain opaque keys and survive API recreation; verify old rows render with unavailable-image states.
5. Roll back UI/API consumers first if needed. Do not delete the image volume or attempt to reverse stored files; schema rollback is unnecessary for additive fields until all clients are retired.
