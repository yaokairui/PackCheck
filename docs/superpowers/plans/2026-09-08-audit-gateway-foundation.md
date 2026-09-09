# Audit Gateway Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Decouple the current React audit flow from its Electron/browser transport behind a small tested `AuditGateway`, without changing existing user-visible behavior.

**Architecture:** Keep the current `auditImage` implementation as a temporary transport, but stop importing it from the UI. Bind the current API configuration when creating a legacy gateway, expose only image audit input to consumers, and move transport-neutral response types into a contract module that the future server gateway can reuse.

**Tech Stack:** React 18, TypeScript 5.6 strict mode, Vite 5, Electron 32, Node built-in test runner.

**Spec:** `docs/superpowers/specs/2026-09-08-internal-web-foundation-design.md`

## Global Constraints

- Keep React, TypeScript, and Vite; do not rewrite the frontend.
- Preserve the current Electron audit path until the internal web version is stable.
- Do not add backend, PostgreSQL, authentication, payments, Redis, queues, or object storage in this milestone.
- Do not change the current rule-library behavior or its persisted configuration format.
- Do not expose any new API-key path; the existing browser fallback remains temporary and must stay isolated behind the gateway.
- Follow test-first development for every new runtime behavior.
- Verify and commit the completed rule-library work as an isolated baseline before gateway files overlap it.

---

## File Map

- Create `src/auditContract.ts`: transport-neutral audit input, response, and gateway types.
- Create `src/auditGateway.ts`: legacy gateway factory that binds `APIConfig` and delegates to a transport.
- Create `src/auditGateway.test.mts`: behavior tests for configuration binding, input forwarding, and response preservation.
- Modify `src/auditImage.ts`: import and re-export the shared `AuditResponse` type; keep transport behavior unchanged.
- Modify `src/App.tsx`: depend on `createLegacyAuditGateway` rather than importing `auditImage` directly.
- Modify `README.md`: document the new boundary and its temporary legacy implementation.
- Modify `TODO.md`: record completion of the shared contract/gateway foundation milestone.

### Task 0: Establish the verified rule-library baseline

**Files:**
- Commit existing changes only: `README.md`, `TODO.md`, `src/Settings.css`, `src/Settings.tsx`, `src/apiConfig.test.mts`, `src/apiConfig.ts`, `src/auditImage.ts`, `src/auditRequest.test.mts`, `src/auditRequest.ts`, `src/pdfToPng.ts`, `src/RuleEditor.tsx`, `src/auditRules.test.mts`, `src/auditRules.ts`, `src/package.json`, `src/ruleTransfer.test.mts`, `src/ruleTransfer.ts`, `tsconfig.node.json`, `vite.config.mts`
- Remove already-recorded rename source: `vite.config.ts`

**Interfaces:**
- Consumes: the completed but uncommitted rule-library implementation already present on `codex/rule-library`.
- Produces: a clean, tested baseline commit so later gateway commits contain only gateway work.

- [ ] **Step 1: Verify the existing rule-library work without modifying it**

Run:

```bash
node --test --experimental-strip-types src/*.test.mts
npx tsc --noEmit
npx vite build
node --check electron/main.js
node --check electron/preload.js
git diff --check
```

Expected: all tests pass; TypeScript, Vite, and Electron syntax checks exit with code 0; no whitespace errors are reported.

- [ ] **Step 2: Review the exact baseline scope**

Run:

```bash
git status --short
git diff --stat
```

Expected: only the previously completed rule-library, request construction, PDF lazy-loading, module-warning cleanup, README, and iteration-log changes are present. The design and plan documents are separate commits or untracked planning artifacts.

- [ ] **Step 3: Commit the existing feature baseline**

```bash
git add README.md TODO.md src/Settings.css src/Settings.tsx src/apiConfig.test.mts src/apiConfig.ts src/auditImage.ts src/auditRequest.test.mts src/auditRequest.ts src/pdfToPng.ts src/RuleEditor.tsx src/auditRules.test.mts src/auditRules.ts src/package.json src/ruleTransfer.test.mts src/ruleTransfer.ts tsconfig.node.json vite.config.ts vite.config.mts
git commit -m "feat: add configurable audit rule library"
```

Expected: the implementation baseline is committed without including the audit-gateway plan document.

### Task 1: Define the transport-neutral audit gateway and legacy adapter

**Files:**
- Create: `src/auditContract.ts`
- Create: `src/auditGateway.ts`
- Create: `src/auditGateway.test.mts`
- Modify: `src/auditImage.ts`

**Interfaces:**
- Consumes: `APIConfig` from `src/apiConfig.ts`; existing `auditImage(imageBase64, apiConfig, mimeType)` transport.
- Produces: `AuditInput`, `AuditResponse`, `AuditGateway`, `AuditTransport`, and `createLegacyAuditGateway(config, transport?)`.

- [ ] **Step 1: Write the failing legacy gateway tests**

Create `src/auditGateway.test.mts`:

```typescript
import { deepStrictEqual, strictEqual } from 'node:assert'
import { describe, it } from 'node:test'
import type { APIConfig } from './apiConfig.ts'
import { createLegacyAuditGateway, type AuditTransport } from './auditGateway.ts'

const config: APIConfig = {
  baseUrl: 'https://example.com/v1',
  apiKey: 'secret',
  model: 'vision-model',
  rules: [{
    id: 'required-label',
    name: '标签检查',
    severity: 'required',
    instruction: '检查标签内容。',
    enabled: true,
    builtin: false,
  }],
  customInstructions: '检查适用人群。',
}

describe('createLegacyAuditGateway', () => {
  it('binds API configuration and forwards only audit input to the transport', async () => {
    let received: Parameters<AuditTransport> | undefined
    const transport: AuditTransport = async (...args) => {
      received = args
      return { success: true, data: { violations: [], suggestions: [] } }
    }

    const response = await createLegacyAuditGateway(config, transport).audit({
      imageBase64: 'encoded-image',
      mimeType: 'image/webp',
    })

    deepStrictEqual(received, ['encoded-image', config, 'image/webp'])
    strictEqual(response.success, true)
  })

  it('preserves transport failures for the UI to display', async () => {
    const transport: AuditTransport = async () => ({
      success: false,
      error: '模型服务暂时不可用',
    })

    const response = await createLegacyAuditGateway(config, transport).audit({
      imageBase64: 'encoded-image',
      mimeType: 'image/png',
    })

    deepStrictEqual(response, { success: false, error: '模型服务暂时不可用' })
  })
})
```

- [ ] **Step 2: Run the focused test and verify the missing module failure**

Run:

```bash
node --test --experimental-strip-types src/auditGateway.test.mts
```

Expected: FAIL because `src/auditGateway.ts` does not exist.

- [ ] **Step 3: Add the shared contracts**

Create `src/auditContract.ts`:

```typescript
export interface AuditInput {
  imageBase64: string
  mimeType: string
}

export interface AuditResponse {
  success: boolean
  data?: unknown
  error?: string
}

export interface AuditGateway {
  audit(input: AuditInput): Promise<AuditResponse>
}
```

- [ ] **Step 4: Implement the minimal legacy gateway**

Create `src/auditGateway.ts`:

```typescript
import type { APIConfig } from './apiConfig.ts'
import type { AuditGateway, AuditResponse } from './auditContract.ts'
import { auditImage } from './auditImage.ts'

export type AuditTransport = (
  imageBase64: string,
  config: APIConfig,
  mimeType: string,
) => Promise<AuditResponse>

export function createLegacyAuditGateway(
  config: APIConfig,
  transport: AuditTransport = auditImage,
): AuditGateway {
  return {
    audit: ({ imageBase64, mimeType }) => transport(imageBase64, config, mimeType),
  }
}
```

Modify `src/auditImage.ts` so the local response declaration is replaced by the shared type:

```typescript
import type { AuditResponse } from './auditContract.ts'

export type { AuditResponse } from './auditContract.ts'
```

Keep the current Electron bridge and browser fallback behavior unchanged.

- [ ] **Step 5: Run the focused test and verify it passes**

Run `node --test --experimental-strip-types src/auditGateway.test.mts`.

Expected: 2 tests pass.

- [ ] **Step 6: Run all current unit tests and type-check**

Run:

```bash
node --test --experimental-strip-types src/*.test.mts
npx tsc --noEmit
```

Expected: all tests pass and TypeScript exits with code 0.

- [ ] **Step 7: Commit the contract and adapter**

```bash
git add src/auditContract.ts src/auditGateway.ts src/auditGateway.test.mts src/auditImage.ts
git commit -m "refactor: add audit gateway boundary"
```

### Task 2: Route the React audit flow through the gateway

**Files:**
- Modify: `src/App.tsx`
- Test: `src/auditGateway.test.mts`

**Interfaces:**
- Consumes: `createLegacyAuditGateway(config)` from Task 1.
- Produces: React audit execution that calls `gateway.audit({ imageBase64, mimeType })` and no longer imports the concrete transport.

- [ ] **Step 1: Add a source-boundary regression test**

Append to `src/auditGateway.test.mts` and add the `readFile` import at the top:

```typescript
import { readFile } from 'node:fs/promises'

it('keeps the React application independent from the concrete audit transport', async () => {
  const appSource = await readFile(new URL('./App.tsx', import.meta.url), 'utf8')

  strictEqual(appSource.includes("from './auditImage'"), false)
  strictEqual(appSource.includes('createLegacyAuditGateway'), true)
})
```

This assertion protects the architecture boundary rather than React rendering behavior.

- [ ] **Step 2: Run the focused test and verify the boundary failure**

Run `node --test --experimental-strip-types src/auditGateway.test.mts`.

Expected: FAIL because `App.tsx` still imports `auditImage` and does not use `createLegacyAuditGateway`.

- [ ] **Step 3: Replace the concrete transport dependency in `App.tsx`**

Replace:

```typescript
import { auditImage } from './auditImage'
```

with:

```typescript
import { createLegacyAuditGateway } from './auditGateway'
```

At the beginning of `handleAudit`, after the API-key guard and before the pending-image loop, bind the current configuration:

```typescript
const auditGateway = createLegacyAuditGateway(apiConfig)
```

Replace the direct call with:

```typescript
const response = await auditGateway.audit({
  imageBase64: base64,
  mimeType: image.file.type || 'image/png',
})
```

Keep status transitions, result parsing, error display, and the 500 ms sequential delay unchanged.

- [ ] **Step 4: Run the focused test and verify it passes**

Run `node --test --experimental-strip-types src/auditGateway.test.mts`.

Expected: 3 tests pass.

- [ ] **Step 5: Run the complete verification set**

Run:

```bash
node --test --experimental-strip-types src/*.test.mts
npx tsc --noEmit
npx vite build
node --check electron/main.js
node --check electron/preload.js
```

Expected: all tests pass; TypeScript, Vite build, and Electron syntax checks exit with code 0.

- [ ] **Step 6: Commit the UI boundary change**

```bash
git add src/App.tsx src/auditGateway.test.mts
git commit -m "refactor: route audits through gateway"
```

### Task 3: Document and verify the first architecture milestone

**Files:**
- Modify: `README.md`
- Modify: `TODO.md`

**Interfaces:**
- Consumes: the gateway boundary completed in Tasks 1 and 2.
- Produces: documentation that identifies the current legacy gateway and the next server-gateway milestone.

- [ ] **Step 1: Update architecture documentation**

Add to `README.md`:

```markdown
### 审核服务边界

界面通过 `AuditGateway` 提交审核，不直接依赖 Electron IPC 或浏览器请求实现。当前 `createLegacyAuditGateway` 继续复用既有内部版传输；后续服务端迭代将在同一边界下接入 PackCheck API，并移除浏览器中的 AI 密钥与直连路径。
```

In `TODO.md`, add a completed internal-web foundation item for the transport-neutral audit contract and gateway, and add the next incomplete item for the server API/PostgreSQL milestone. Do not mark server persistence, shared history, login, or deployment complete.

- [ ] **Step 2: Check documentation and working-tree integrity**

Run:

```bash
rg -n "AuditGateway|服务端 API|PostgreSQL" README.md TODO.md
git diff --check
git status --short
```

Expected: the new boundary and next milestone are visible; no whitespace errors; unrelated rule-library files remain present and unaltered by this task.

- [ ] **Step 3: Run final milestone verification**

Run:

```bash
node --test --experimental-strip-types src/*.test.mts
npx tsc --noEmit
npx vite build
node --check electron/main.js
node --check electron/preload.js
```

Expected: all tests pass and all build/syntax checks exit with code 0.

- [ ] **Step 4: Commit documentation**

```bash
git add README.md TODO.md
git commit -m "docs: record audit gateway foundation"
```

## Milestone Completion Check

The milestone is complete only when:

- `App.tsx` has no direct import from `auditImage.ts`.
- Existing Electron and Vite browser audit behavior remains unchanged.
- API configuration is bound inside the temporary legacy adapter rather than exposed by the UI-facing gateway call.
- All current and new unit tests pass.
- TypeScript, Vite, and Electron syntax verification pass.
- Documentation identifies the gateway as a temporary compatibility boundary and does not claim that server security or shared history is already complete.
