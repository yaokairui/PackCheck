# audit-history-metadata Specification

## Purpose
允许用户在不重新审核的前提下修正历史任务的产品名称，并确保列表、详情和搜索使用同一份已保存的历史元数据。

## Requirements

### Requirement: Historical display name is editable through a restricted patch
The system SHALL provide a PATCH operation within the existing history API access boundary and organization-scoped lookup that permits changing only a display-name override (persisted separately from `product_name`), enforces the existing 200-character limit, and rejects unsupported fields. This change SHALL NOT add login, session, or a new authentication system.

#### Scenario: Rename a completed task
- **WHEN** an existing-context user patches a completed batch with a valid display name
- **THEN** only the display override changes and the response returns the effective history name without invoking AI or changing the original `product_name`, audit result, review status, or extraction

#### Scenario: Rename a non-completed task
- **WHEN** an existing-context user patches a pending, processing, or failed batch with a valid display name
- **THEN** the API applies the same display-only update without changing task processing state or result data

#### Scenario: Invalid or unauthorized patch
- **WHEN** the name exceeds 200 characters, the body contains another field, or the batch belongs to another organization
- **THEN** the API returns a validation/not-found or authorization-safe error and leaves the record unchanged

#### Scenario: Clear display override
- **WHEN** the patch explicitly clears the display name
- **THEN** the override becomes null/empty and list, detail, and search fall back to the original `product_name`

### Requirement: Updated metadata is consistent in history views
The history list, detail response, search, and detail UI SHALL display the effective name `COALESCE(display_product_name, product_name)`, including an empty-name state, without requiring a new audit.

#### Scenario: List reflects rename
- **WHEN** a renamed batch is loaded or searched in history
- **THEN** the list shows and searches the updated product name

#### Scenario: Detail reflects rename
- **WHEN** a renamed batch is opened
- **THEN** the detail shows the updated product name and the original result remains byte-for-byte semantically unchanged
