# API and PostgreSQL Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a locally runnable TypeScript API service with a health endpoint, PostgreSQL connection boundary, and initial organization/user/audit schema without changing the existing Electron user flow.

**Architecture:** Add `apps/api` as a small Fastify service. Configuration, HTTP bootstrapping, and database access are separate modules. PostgreSQL is the shared source of truth; the first migration establishes organization, user, membership, session, audit batch, and audit item tables. Existing React/Electron remains the active client until a later task switches `AuditGateway` to HTTP.

**Tech Stack:** Node.js, TypeScript strict mode, Fastify, `pg`, PostgreSQL, Node built-in test runner, Docker Compose for local PostgreSQL.

**Spec:** `docs/superpowers/specs/2026-09-08-internal-web-foundation-design.md`

## Global Constraints

- Preserve the existing Electron audit path and UI behavior.
- Do not implement login, payments, invitations, AI calls, file uploads, or history UI in this milestone.
- Do not put AI keys in API responses or client configuration.
- Keep PostgreSQL access behind a repository/pool boundary; routes must not construct SQL connections directly.
- Keep migrations forward-only and idempotent where PostgreSQL permits it.
- Follow test-first development for new runtime behavior.
- Do not modify unrelated rule-library behavior.

---

## File Map

- Create `apps/api/package.json`: API-local scripts and runtime dependencies.
- Create `apps/api/src/config.ts`: validated environment configuration.
- Create `apps/api/src/db.ts`: PostgreSQL pool factory and health query.
- Create `apps/api/src/app.ts`: Fastify app factory and `/api/health` route.
- Create `apps/api/src/server.ts`: process entrypoint and graceful shutdown.
- Create `apps/api/test/config.test.mts`: configuration behavior tests.
- Create `apps/api/test/app.test.mts`: health route tests.
- Create `apps/api/migrations/001_initial.sql`: initial shared schema.
- Create `docker-compose.dev.yml`: local PostgreSQL only.
- Modify `package.json`: root scripts for API development and API tests.
- Modify `README.md` and `TODO.md`: local API setup and progress.

### Task 1: Create the API runtime and health endpoint

**Files:**
- Create: `apps/api/package.json`, `apps/api/src/config.ts`, `apps/api/src/db.ts`, `apps/api/src/app.ts`, `apps/api/src/server.ts`
- Create: `apps/api/test/config.test.mts`, `apps/api/test/app.test.mts`
- Modify: root `package.json`

**Interfaces:**
- Produces `loadApiConfig(env)`, `createDbPool(config)`, `createApp(deps)`, and `startServer()`.
- `GET /api/health` returns `{ "status": "ok", "database": "ok" }` when the injected database health check succeeds and HTTP 503 with `{ "status": "degraded", "database": "error" }` when it fails.

- [ ] **Step 1: Write failing config and health tests**

Test these exact behaviors:

```typescript
it('loads API port and database URL from environment', () => {
  deepStrictEqual(loadApiConfig({ API_PORT: '4310', DATABASE_URL: 'postgres://local/test' }), {
    port: 4310,
    databaseUrl: 'postgres://local/test',
  })
})

it('rejects a missing database URL', () => {
  assert.throws(() => loadApiConfig({ API_PORT: '4310' }), /DATABASE_URL/)
})

it('reports database health through the HTTP route', async () => {
  const app = await createApp({ checkDatabase: async () => true })
  const response = await app.inject({ method: 'GET', url: '/api/health' })
  strictEqual(response.statusCode, 200)
  deepStrictEqual(response.json(), { status: 'ok', database: 'ok' })
})
```

- [ ] **Step 2: Run the focused tests and verify RED**

Run `npm run test:api -- --test-name-pattern='config|health'`.

Expected: FAIL because the API modules and scripts do not exist.

- [ ] **Step 3: Implement minimal config, DB boundary, app factory, and server entrypoint**

Use Fastify's `inject` for route tests. `loadApiConfig` defaults `API_PORT` to `4310`, requires a non-empty `DATABASE_URL`, and rejects non-integer or out-of-range ports. `createDbPool` owns the `pg.Pool`; expose only `checkDatabase()` to the app factory. Register Fastify's `onClose` hook to end the pool. `server.ts` listens on `0.0.0.0` and handles `SIGTERM`/`SIGINT` by closing Fastify.

The health route must not include environment values, connection strings, or secrets in its response.

- [ ] **Step 4: Run focused tests and verify GREEN**

Run `npm run test:api -- --test-name-pattern='config|health'`.

Expected: all config and health tests pass with no warnings.

- [ ] **Step 5: Run type-check and commit**

Run `npm run type-check:api` and `npm run test:api`.

```bash
git add apps/api package.json package-lock.json
git commit -m "feat: add PackCheck API health service"
```

### Task 2: Add PostgreSQL schema and local database bootstrap

**Files:**
- Create: `apps/api/migrations/001_initial.sql`
- Create: `docker-compose.dev.yml`
- Create: `apps/api/src/migrations.ts`, `apps/api/test/migrations.test.mts`
- Modify: `apps/api/src/server.ts`, `README.md`

**Interfaces:**
- Consumes: `createDbPool` from Task 1.
- Produces: `runMigrations(pool)` and a local PostgreSQL service reachable through `DATABASE_URL`.

- [ ] **Step 1: Write failing migration tests**

Test that the migration file contains one each of `organizations`, `users`, `memberships`, `sessions`, `audit_batches`, and `audit_items`; every tenant-owned table contains `organization_id`; `memberships` has a composite uniqueness constraint; and `audit_items.result`/`rule_snapshot` use JSONB.

- [ ] **Step 2: Run migration tests and verify RED**

Run `npm run test:api -- migrations.test.mts`.

Expected: FAIL because the migration and runner do not exist.

- [ ] **Step 3: Implement the forward-only migration**

Create `001_initial.sql` with UUID primary keys, UTC timestamps, foreign keys, status checks for audit batches/items, indexes for organization/date history queries, and `CREATE TABLE IF NOT EXISTS` guards. Do not create future credit/payment/invitation tables in this milestone.

Implement `runMigrations(pool)` using a transaction and a small `schema_migrations` table keyed by filename. A migration is recorded only after its SQL succeeds.

- [ ] **Step 4: Add Docker Compose and startup migration hook**

Add a PostgreSQL 16 service with a named volume, health check, non-default database/user/password supplied through `.env`, and no published host port beyond localhost development access. `server.ts` runs migrations before listening and exits with a concise error if the database is unavailable.

- [ ] **Step 5: Run tests and type-check**

Run `npm run test:api`, `npm run type-check:api`, and `docker compose -f docker-compose.dev.yml config`.

Expected: tests and type-check pass; Compose configuration validates. If Docker is unavailable, record that as an environment limitation without weakening the SQL tests.

- [ ] **Step 6: Commit the database foundation**

```bash
git add apps/api docker-compose.dev.yml README.md
git commit -m "feat: add initial PostgreSQL schema"
```

### Task 3: Verify integration and record progress

**Files:**
- Modify: `README.md`, `TODO.md`
- Test: existing root suite plus API suite

- [ ] **Step 1: Add local API instructions**

Document copying `.env.example` to `.env`, starting PostgreSQL with `docker compose -f docker-compose.dev.yml up -d`, running `npm run dev:api`, and checking `curl http://localhost:4310/api/health`. State clearly that the current React/Electron UI still uses the legacy gateway and that shared history is not yet wired.

- [ ] **Step 2: Run the complete verification set**

Run:

```bash
npm test
npm run type-check
npm run build
npm run test:api
npm run type-check:api
```

- [ ] **Step 3: Commit progress documentation**

```bash
git add README.md TODO.md
git commit -m "docs: record API foundation progress"
```

## Completion Check

- API starts locally with a configured PostgreSQL URL.
- `/api/health` accurately reports API and database state without leaking secrets.
- Migrations create the approved shared schema and are tracked transactionally.
- Existing 21 root tests and all API tests pass.
- No UI behavior, Electron audit path, login, payment, AI provider call, or history screen is claimed complete.
