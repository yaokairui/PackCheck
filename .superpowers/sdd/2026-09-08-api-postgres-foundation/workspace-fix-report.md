# API workspace install fix

## Status

Implemented and committed as `f28905b` (`fix: install API dependencies from root workspace`).

The root `package.json` now declares `apps/api` as an npm workspace. The generated `package-lock.json` records the workspace package and the `@packcheck/api` link, so one root install includes the API package dependency graph. Existing root API scripts and UI configuration are unchanged.

## Verification

- Clean checkout-style install: moved the existing root `node_modules` aside, ran `npm install` at the repository root, then ran `npm run test:api`: 24/24 API tests passed.
- `npm test`: 21/21 tests passed.
- `npm run test:api`: 24/24 tests passed.
- `npm run type-check`: passed.
- `npm run type-check:api`: passed.
- `npm run build`: passed (`vite build`).
- `npm ls fastify pg --depth=0`: resolved `fastify@5.12.3` and `pg@8.23.0` for both the root and linked `@packcheck/api` workspace.
- `git diff --check`: passed.

## Concerns

`npm install` reports the repository's existing 16 audit findings (1 moderate, 14 high, 1 critical) and several upstream deprecation warnings. They are unrelated to this workspace configuration change and were not altered.
