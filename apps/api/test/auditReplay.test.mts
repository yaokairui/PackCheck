import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createOpenAiAuditService } from '../src/auditService.ts'
import type { AuditExtraction } from '../src/auditExtraction.ts'

interface ReplayCase {
  input: { auditMode: 'comparison' | 'document'; salesChannel: 'online' | 'offline' | 'unspecified'; extractions: AuditExtraction[] }
  aiReview: { coreChecksComplete: boolean; checks: unknown[]; summary?: string }
  expected: { overallStatus: 'passed' | 'needs_review' | 'blocked'; scoreStatus: 'passed' | 'needs_review' | 'blocked' }
}

test('mock audit replay fixtures exercise review, deterministic checks, status, and score', async () => {
  const fixtureRoot = new URL('../../../fixtures/audit-replay/', import.meta.url)
  const cases = await readdir(fixtureRoot, { withFileTypes: true })
  const fixtureDirs = cases.filter(item => item.isDirectory())
  strictEqual(fixtureDirs.length > 0, true, 'at least one audit replay fixture is required')

  for (const directory of fixtureDirs) {
    const fixtureUrl = new URL(`${directory.name}/expected.json`, fixtureRoot)
    const replay = JSON.parse(await readFile(fixtureUrl, 'utf8')) as ReplayCase
    const service = createOpenAiAuditService({ baseUrl: 'https://fixture.invalid', model: 'fixture', apiKey: 'fixture-only', customInstructions: '' }, async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(replay.aiReview) } }] })), async () => [])
    const result = await service.reviewAuditExtractions(replay.input)
    strictEqual(result.overallStatus, replay.expected.overallStatus, `${directory.name}: overall status`)
    strictEqual(result.score?.overallStatus, replay.expected.scoreStatus, `${directory.name}: score status`)
    deepStrictEqual(result.score?.overallStatus, result.overallStatus, `${directory.name}: status and score stay aligned`)
  }
})
