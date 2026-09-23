# audit-task-progress Specification

## Purpose
为审核任务提供可观察、可恢复且与真实后端处理一致的生命周期进度，让用户知道每张图片和综合审核所处阶段，并能区分完成与失败。

## Requirements

### Requirement: Task creation returns a pollable batch
The task-form `POST /api/audits` SHALL create a batch and its file records before background processing and return HTTP 202 with a `batchId` and `pending` status. The legacy single-image `/api/audits` synchronous contract SHALL remain unchanged.

#### Scenario: Task accepted
- **WHEN** a valid task with one or more files is submitted
- **THEN** the response returns HTTP 202, a `batchId`, status `pending`, total file count, and identifies the existing `GET /api/audit-tasks/:id` resource for polling

#### Scenario: Invalid task input
- **WHEN** task validation fails before a batch can be created
- **THEN** the API returns the existing validation error shape and does not create a partial batch

### Requirement: Task status reports real lifecycle progress
The existing `GET /api/audit-tasks/:id` response SHALL expose `pending`, `processing`, `completed`, `failed`, and interrupted failure semantics, current phase, completed/failed/total file counts, per-file status, and the final result when available; the phase SHALL distinguish creation, image recognition, comprehensive review, completion, and failure.

#### Scenario: Per-image recognition progress
- **WHEN** the batch is processing its files
- **THEN** the status reports the completed and total counts and identifies the current file/role without inventing a percentage unrelated to persisted work

#### Scenario: Comprehensive review
- **WHEN** all required file recognitions finish and the combined review is running
- **THEN** the status reports a distinct comprehensive-review phase while preserving the eventual existing result and review-status fields

#### Scenario: Processing failure
- **WHEN** a file or comprehensive review fails
- **THEN** the batch becomes `failed`, exposes a safe error message and the affected file status, and remains readable from history

#### Scenario: API restart interrupts work
- **WHEN** the API restarts while a batch is `pending` or `processing`
- **THEN** it marks the batch safely as interrupted/failed without automatically invoking AI again, and the history remains readable until the user submits a new audit

### Requirement: Workbench polls and renders progress
The audit workbench SHALL submit once, retain the returned `batchId`, poll the existing task-detail endpoint until completion or failure, and render phase text plus real progress. Image recognition SHALL use determinate `completed/total`; comprehensive review SHALL use an indeterminate indicator unless a real percentage exists; only completed SHALL render 100%.

#### Scenario: Successful polling
- **WHEN** status transitions from pending through processing to completed
- **THEN** the workbench updates progress from server values and renders the unchanged final audit result

#### Scenario: Comprehensive review has no percentage
- **WHEN** image recognition is complete but comprehensive review has no persisted percentage
- **THEN** the workbench displays the comprehensive-review phase with an indeterminate indicator and does not display a fabricated 90% or 95%

#### Scenario: Polling interruption
- **WHEN** a status request temporarily fails
- **THEN** the workbench shows a recoverable connection error and does not replace a previously received audit result with fabricated progress
