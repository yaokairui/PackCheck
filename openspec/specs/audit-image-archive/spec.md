# audit-image-archive Specification

## Purpose
为新审核任务保存可安全读取的原图与可复用缩略图，使历史列表和详情能展示证据图片，同时兼容从未保存过原图的旧记录。

## Requirements

### Requirement: New audit images are durably archived
The system SHALL persist every accepted new task image under an API-configured persistent storage directory using an unpredictable storage key that is independent of the user filename, and SHALL associate that key with the audit item and input role.

#### Scenario: Store a new image
- **WHEN** a valid task image is accepted
- **THEN** the original bytes are written before or atomically with the task record becoming processable, and the item references the generated key rather than the original filename

#### Scenario: Docker restart
- **WHEN** the API container is recreated while the configured storage volume remains
- **THEN** previously archived images remain readable by their owning history records

#### Scenario: Legacy placeholder
- **WHEN** a history item has the legacy placeholder key or no usable file
- **THEN** history APIs still return the task and image metadata, omit/unavailable-mark the image, and do not fail the audit result response

### Requirement: Image retrieval is organization-scoped and safe
The system SHALL expose image metadata and bounded original/thumbnail retrieval using the same access boundary as the existing history API and organization-scoped lookup, SHALL resolve keys beneath the configured storage root, and SHALL never use a user-controlled path or filename for filesystem access. This change SHALL NOT add login, session, or a new authentication system.

#### Scenario: Authorized image read
- **WHEN** an existing-context user requests an archived item thumbnail or original
- **THEN** the API returns the stored bytes with the persisted media type and safe cache headers

#### Scenario: Cross-organization or traversal attempt
- **WHEN** a request references another organization’s item, a missing item, or a traversal-like key
- **THEN** the API returns a safe not-found/forbidden response and does not read outside the storage root

### Requirement: History views show resilient cached thumbnails
The history list SHALL expose at most one representative thumbnail per batch, and the detail SHALL expose all available thumbnails grouped by reference/package; thumbnails SHALL be generated or persisted once and reused, while image failures SHALL not hide audit statuses or results.

#### Scenario: List and detail image display
- **WHEN** a history list or detail is loaded
- **THEN** available thumbnails render without regenerating them on every page visit, and detail navigation supports opening a larger image plus previous/next among available images

#### Scenario: Image load failure
- **WHEN** a thumbnail or original cannot be loaded
- **THEN** the UI shows an unavailable placeholder/error state and continues to show task status, product name, recognition data, and final result

### Requirement: Archived bytes represent the actual audit input
The archive SHALL preserve the image bytes actually received by the API and used for the audit, not an unprocessed client-side source file that was converted before submission.

#### Scenario: PDF or PDF-compatible AI input
- **WHEN** the frontend converts a PDF or PDF-compatible AI file to a first-page PNG before sending it to the API
- **THEN** the archived object is the received audit PNG, and the original client PDF/AI bytes are not implied to be recoverable
