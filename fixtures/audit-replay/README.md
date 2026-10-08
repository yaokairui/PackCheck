# Audit replay fixtures

`npm run test:api` runs every `expected.json` case under this directory through the real Stage B review service, server-side field validation, final status calculation, and score calculation. Each case supplies mock structured extractions and a mock AI review response; the test never calls an external AI provider.

Add a case directory containing `expected.json`. Include `input` (`auditMode`, `salesChannel`, and `extractions`), `aiReview` (`coreChecksComplete`, `checks`, and optional `summary`), and expected `overallStatus` / `scoreStatus`. Extractions use the normal extraction DTO. This keeps cases deterministic while exercising production review and scoring code.

Optional local `reference/` and `packaging/` directories may hold source images for manual analysis. They are ignored by Git; do not commit real customer or sensitive packaging images. The harness currently replays mock extraction results and does not perform OCR or call a provider. No API key or opt-in live-provider mode is required.
