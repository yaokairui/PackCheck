# PackCheck Compact Enterprise Workbench Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 PackCheck 重构为基于 shadcn/ui 的紧凑型企业桌面工作台，保留所有现有业务能力。

**Architecture:** `App.tsx` 继续持有业务状态与 gateway 调用，页面展示拆到 audit/history/rules 组件。通用控件使用精简 shadcn 组件集和语义化 Tailwind tokens。

**Tech Stack:** React 18, TypeScript, Vite 5, Electron 32, Tailwind CSS, shadcn/ui, Radix UI, Lucide React

**Spec:** `docs/superpowers/specs/2026-09-08-compact-enterprise-workbench-design.md`

## Global Constraints

- 保留所有未提交修改，禁止 `git reset`、`git checkout`、`git clean`。
- 不修改 `apps/api` 业务 API、PostgreSQL schema、AI provider 逻辑、audit contracts 或部署架构。
- 只添加实际使用的 shadcn 组件，server mode 不得渲染 API Key、Model 或 Base URL。
- 优先验收 1200×800 和 1440×900；无大面积渐变、玻璃拟态、emoji 图标或营销页风格。
- 不调用付费 AI；所有新行为按 RED→GREEN→REFACTOR 执行。

---

### Task 1: UI foundation and application shell

**Files:**
- Modify: `package.json`, `package-lock.json`, `vite.config.mts`, `tsconfig.json`, `src/index.css`, `src/App.tsx`
- Create: `components.json`, `src/lib/utils.ts`, `src/components/ui/{button,card,badge,input,select,dialog,table,alert,switch,textarea,progress}.tsx`, `src/components/app-shell.tsx`, `src/uiContracts.test.mts`

**Interfaces:**
- Produces: `AppShell({ activePage, onPageChange, serverMode, children })` and reusable UI primitives.

- [ ] Write `src/uiContracts.test.mts` to render static React markup and assert the shell exposes labelled navigation, active-page semantics, and omits server-only destinations in legacy mode.
- [ ] Run `node --test src/uiContracts.test.mts`; verify RED because `AppShell` does not exist.
- [ ] Install only Tailwind/shadcn/Lucide dependencies required by the selected primitives and configure the `@/*` alias.
- [ ] Implement semantic tokens, visible focus, reduced-motion behavior, desktop sidebar and compact top bar.
- [ ] Run the focused test, type-check, and build; refactor only after GREEN.

### Task 2: Audit workbench and reusable audit result

**Files:**
- Modify: `src/App.tsx`
- Create: `src/components/audit/upload-panel.tsx`, `src/components/audit/audit-queue.tsx`, `src/components/audit/audit-result.tsx`, `src/components/audit/audit-workbench.tsx`
- Test: `src/uiContracts.test.mts`

**Interfaces:**
- Consumes: existing image state and handlers passed from `App.tsx`.
- Produces: `AuditWorkbench` and `AuditResultView({ result, previewUrl, filename, status, error })` reusable by history.

- [ ] Add failing render-contract tests for labelled upload input/drop target, four textual queue states, result section headings, copy action and success empty state.
- [ ] Run the focused test and verify expected RED.
- [ ] Extract presentation without changing file conversion, sequential audit, retry eligibility or gateway selection; add drag/drop as a second entry to the same handler.
- [ ] Replace blocking copy feedback with an accessible live toast and render 1200px two-column results.
- [ ] Run focused and existing audit tests; refactor after GREEN.

### Task 3: Server history page

**Files:**
- Modify: `src/App.tsx`
- Create: `src/components/history/history-page.tsx`, `src/components/history/history-detail.tsx`
- Test: `src/uiContracts.test.mts`

**Interfaces:**
- Consumes: `ServerHistoryItem`, search/status values, refresh/export/detail callbacks.
- Produces: semantic table and `HistoryDetail` Dialog that parses successful stored results and delegates to `AuditResultView`.

- [ ] Add failing tests for table headers, accessible filters, empty/error states and absence of raw JSON output.
- [ ] Run focused test and verify RED.
- [ ] Implement history toolbar/table/detail Dialog while retaining existing fetch and CSV behavior in `App.tsx`.
- [ ] Run focused, gateway and result-parser tests; refactor after GREEN.

### Task 4: Compact rule library and legacy settings

**Files:**
- Modify: `src/App.tsx`, `src/Settings.tsx`, `src/RuleEditor.tsx`, `src/Settings.css`
- Create: `src/components/rules/rules-page.tsx`, `src/components/rules/rule-form-dialog.tsx`
- Test: `src/uiContracts.test.mts`, existing `src/sharedRulesUi.test.mts`

**Interfaces:**
- Consumes: existing rule load/save/import/export callbacks and `AuditRule` values.
- Produces: compact list with Dialog editor; `Settings` remains legacy-only API configuration UI.

- [ ] Add failing tests for compact read state, editor labels, builtin non-delete semantics, server field privacy, enabled switch and 409 recovery copy.
- [ ] Run focused/shared-rule tests and verify expected RED.
- [ ] Move server rule presentation into `RulesPage`; preserve existing POST/PATCH/version/409 and removal-to-disable save logic.
- [ ] Retain legacy API settings Dialog and remove all server-mode credential fields from its render path.
- [ ] Run focused/shared-rule/API config tests; refactor after GREEN.

### Task 5: Integration, responsive polish and verification

**Files:**
- Modify: `src/App.tsx`, `src/App.css`, `src/index.css`; remove legacy CSS only when `rg` confirms it is unused.

**Interfaces:**
- Consumes: all previous components.
- Produces: integrated three-page application with state-preserving internal navigation.

- [ ] Add a failing contract test that covers audit/history/rules navigation availability for both modes.
- [ ] Wire pages into `App.tsx`, retain state across navigation, and focus the destination heading.
- [ ] Run `npm test`, `npm run test:api`, `npm run type-check`, `npm run type-check:api`, `npm run build`, and `git diff --check`.
- [ ] Launch the app without paid AI calls and visually inspect audit/history/rules/Dialog at 1200×800 and 1440×900; verify keyboard focus, reduced motion, no horizontal scroll, and constrained Dialog height.
- [ ] Review `git diff` against the spec and report dependencies, components, UX changes, visual evidence, tests and remaining debt using the requested C2C EXECUTED envelope.

