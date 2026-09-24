## MODIFIED Requirements

### Requirement: Image retrieval is organization-scoped and safe

The system SHALL expose image metadata and bounded original/thumbnail retrieval using an authenticated session plus organization **and per-user** scoping, SHALL resolve keys beneath the configured storage root, and SHALL never use a user-controlled path or filename for filesystem access. A leaked image URL SHALL therefore be unusable without a session that owns the row. The earlier statement that this capability must not add login or session handling described the scope of that change only and is superseded by the `account-auth` capability.

#### Scenario: Authorized image read
- **WHEN** an authenticated user requests an archived thumbnail or original for a batch they own
- **THEN** the API returns the stored bytes with the persisted media type and safe cache headers

#### Scenario: Cross-organization or traversal attempt
- **WHEN** a request references another organization's item, a missing item, or a traversal-like key
- **THEN** the API returns a safe not-found/forbidden response and does not read outside the storage root

#### Scenario: Anonymous request for a known image URL
- **WHEN** a request carries no session but names a real batch and item id
- **THEN** the API returns `401` and reads no file from disk

#### Scenario: Member requests another user's image
- **WHEN** a signed-in member requests an image belonging to a batch another user created
- **THEN** the API returns not-found rather than forbidden, so probing cannot confirm that the target exists

#### Scenario: Administrator reads any image
- **WHEN** an administrator requests an archived image anywhere in the organization
- **THEN** the API serves it, matching the administrator's ability to open that task's history detail

#### Scenario: Legacy placeholder
- **WHEN** a history item has the legacy placeholder key or no usable file
- **THEN** history APIs still return the task and image metadata, omit/unavailable-mark the image, and do not fail the audit result response
