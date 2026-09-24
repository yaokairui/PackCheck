## MODIFIED Requirements

### Requirement: Historical display name is editable through a restricted patch

The system SHALL provide a PATCH operation that permits changing only a display-name override (persisted separately from `product_name`), enforces the existing 200-character limit, and rejects unsupported fields. The access boundary is an authenticated session plus organization **and per-user** scoping: a member may rename only a batch they created, while an administrator may rename any batch in the organization. The earlier statement that this capability must not add login or session handling described the scope of that change only and is superseded by the `account-auth` capability.

#### Scenario: Rename a completed task
- **WHEN** an authenticated user patches a completed batch they own with a valid display name
- **THEN** only the display override changes and the response returns the effective history name without invoking AI or changing the original `product_name`, audit result, review status, or extraction

#### Scenario: Rename a non-completed task
- **WHEN** an authenticated user patches a pending, processing, or failed batch they own with a valid display name
- **THEN** the API applies the same display-only update without changing task processing state or result data

#### Scenario: Invalid or unauthorized patch
- **WHEN** the name exceeds 200 characters, the body contains another field, the batch belongs to another organization, or a member targets a batch another user created
- **THEN** the API returns a validation/not-found or authorization-safe error and leaves the record unchanged

#### Scenario: Clear display override
- **WHEN** the patch explicitly clears the display name
- **THEN** the override becomes null/empty and list, detail, and search fall back to the original `product_name`

### Requirement: Updated metadata is consistent in history views

The history list, detail response, search, and detail UI SHALL display the effective name `COALESCE(display_product_name, product_name)`, including an empty-name state, without requiring a new audit. For an administrator browsing the whole organization the list SHALL also identify the submitting user, so a shared view remains attributable.

#### Scenario: List reflects rename
- **WHEN** a renamed batch is loaded or searched in history
- **THEN** the list shows and searches the updated product name

#### Scenario: Administrator sees ownership
- **WHEN** an administrator lists history without the "只看自己" filter
- **THEN** each row carries the submitting user's display name, and selecting the filter returns to an owner-only list
