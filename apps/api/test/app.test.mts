import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import sharp from 'sharp'

import { MAX_AUDIT_IMAGE_BYTES, MAX_IMAGE_BASE64_LENGTH } from '../src/app.ts'
import { createTestApp } from './helpers/testApp.mts'
import { readAuditImage } from '../src/auditImageStorage.ts'
import { evidenceSourceKey } from '../src/auditFieldValidation.ts'

const successfulAudit = {
  success: true,
  data: {
    violations: [],
    suggestions: [],
  },
}

const taskFile = (name = 'reference.png') => ({ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: name })

test('internal Docker compose always allows localhost and preserves additional configured CORS origins', async () => {
  const compose = await readFile(new URL('../../../docker-compose.internal.yml', import.meta.url), 'utf8')
  strictEqual(/^\s+CORS_ORIGIN:\s*"http:\/\/localhost,\$\{CORS_ORIGIN:-http:\/\/localhost:5173\}"\s*$/m.test(compose), true)
})

test('nginx rate-limits auth requests before the general API proxy', async () => {
  const nginx = await readFile(new URL('../../../nginx/web.conf', import.meta.url), 'utf8')
  strictEqual(/^limit_req_zone \$binary_remote_addr zone=packcheck_auth:10m rate=10r\/m;$/m.test(nginx), true)
  strictEqual(/location \/api\/auth\/ \{[\s\S]*?limit_req zone=packcheck_auth burst=5 nodelay;[\s\S]*?proxy_pass http:\/\/packcheck-api:4310;/.test(nginx), true)
  strictEqual(nginx.indexOf('location /api/auth/') < nginx.indexOf('location /api/ {'), true)
})

test('validates task mode and file roles before creating a task', async () => {
  const recorded: unknown[] = []
  const events: string[] = []
  const app = await createTestApp({
    checkDatabase: async () => true,
    audit: { audit: async () => successfulAudit, extractAuditImage: async input => { events.push(`extract:${input.originalFilename}`); return { source: input.originalFilename, role: input.role, fields: { productName: { status: 'found', value: 'x' }, specification: { status: 'not_found' }, shelfLife: { status: 'not_found' }, batchCode: { status: 'not_found' }, barcodeText: { status: 'not_found' } }, fullText: 'x', unreadableAreas: [] } }, reviewAuditExtractions: async () => ({ violations: [], suggestions: [], overallStatus: 'passed', coreChecksComplete: true, checks: [], summary: 'ok' }) },
    history: {
      record: async () => ({ id: 'legacy', batchId: 'legacy-batch' }),
      recordTask: async input => { recorded.push(input); return { id: 'batch-1', batchId: 'batch-1', items: input.files.map((file, inputIndex) => ({ id: `item-${inputIndex}`, inputRole: file.inputRole, inputIndex })) } },
      markTaskProcessing: async () => { events.push('processing') }, markItemProcessing: async id => { events.push(`item:${id}`) }, saveItemExtraction: async id => { events.push(`save:${id}`) }, completeTask: async (_id, _result, status) => { events.push(`complete:${status}`) }, failTask: async () => {}, failTaskAndRemainingItems: async () => {},
      list: async options => ({ items: [], total: 0, ...options }), get: async () => null,
    },
  })
  try {
    const missingReference = await app.inject({ method: 'POST', url: '/api/audits', payload: { auditMode: 'comparison', salesChannel: 'online', referenceFiles: [], packageFiles: [taskFile('front.png')] } })
    const accepted = await app.inject({ method: 'POST', url: '/api/audits', payload: { auditMode: 'document', salesChannel: 'unspecified', referenceFiles: [taskFile()], packageFiles: [] } })
    strictEqual(missingReference.statusCode, 400)
    strictEqual(accepted.statusCode, 202)
    strictEqual(accepted.json().batchId, 'batch-1')
    strictEqual(accepted.json().status, 'pending')
    strictEqual(accepted.json().fileCount, 1)
    strictEqual((recorded[0] as { files: unknown[] }).files.length, 1)
    await new Promise(resolve => setTimeout(resolve, 0)); strictEqual(events.at(-1), 'complete:passed')
  } finally { await app.close() }
})

test('task uploads mark byte-identical images as the same evidence source without changing extraction DTOs', async () => {
  let observedKeys: string[] = []
  let serializedExtraction = ''
  const app = await createTestApp({
    checkDatabase: async () => true,
    audit: {
      audit: async () => successfulAudit,
      extractAuditImage: async input => ({ source: input.originalFilename, role: input.role, fields: { productName: { status: 'not_found' }, specification: { status: 'not_found' }, shelfLife: { status: 'not_found' }, batchCode: { status: 'not_found' }, barcodeText: { status: 'not_found' } }, fullText: '', unreadableAreas: [] }),
      reviewAuditExtractions: async input => {
        observedKeys = input.extractions.map((item, index) => evidenceSourceKey(item, index))
        serializedExtraction = JSON.stringify(input.extractions[0])
        return { violations: [], suggestions: [], overallStatus: 'passed', coreChecksComplete: true, checks: [], summary: 'ok' }
      },
    },
    history: {
      record: async () => ({ id: 'legacy', batchId: 'legacy' }),
      recordTask: async input => ({ id: 'batch-fingerprint', batchId: 'batch-fingerprint', items: input.files.map((file, inputIndex) => ({ id: `item-${inputIndex}`, inputRole: file.inputRole, inputIndex })) }),
      markTaskProcessing: async () => {}, markItemProcessing: async () => {}, saveItemExtraction: async () => {}, completeTask: async () => {}, failTask: async () => {}, failTaskAndRemainingItems: async () => {},
      list: async options => ({ items: [], total: 0, ...options }), get: async () => null,
    },
  })
  try {
    const identical = taskFile('front.png')
    const response = await app.inject({ method: 'POST', url: '/api/audits', payload: { auditMode: 'document', salesChannel: 'unspecified', referenceFiles: [identical, { ...identical, originalFilename: 'renamed-copy.png' }], packageFiles: [] } })
    strictEqual(response.statusCode, 202)
    await new Promise(resolve => setTimeout(resolve, 0))
    strictEqual(observedKeys.length, 2)
    strictEqual(observedKeys[0], observedKeys[1])
    strictEqual(serializedExtraction.includes('contentFingerprint'), false)
  } finally { await app.close() }
})

test('serves original and thumbnail routes safely while keeping legacy and cross-batch images unavailable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-route-'))
  await writeFile(join(root, 'safe-key'), Buffer.from('original-bytes')); await writeFile(join(root, 'thumb-key'), Buffer.from('thumb-bytes'))
  const item = { id: 'item-1', batchId: 'batch-1', originalFilename: 'user.png', mediaType: 'image/png', fileSize: 13, status: 'completed' as const, inputRole: 'reference' as const, extraction: {}, createdAt: new Date().toISOString(), imageAvailable: true }
  const app = await createTestApp({ checkDatabase: async () => true, auditStorageDir: root, history: { record: async () => ({ id: 'x', batchId: 'x' }), list: async options => ({ items: [], total: 0, ...options }), get: async () => null, getTask: async batchId => batchId === 'batch-1' ? { batchId, status: 'completed', fileCount: 1, salesChannel: 'unspecified', completedCount: 1, failedCount: 0, createdAt: item.createdAt, result: {}, items: [item] } : null, getImageKeys: async id => id === 'item-1' ? { storageKey: 'safe-key', thumbnailStorageKey: 'thumb-key' } : null } })
  try {
    const original = await app.inject({ method: 'GET', url: '/api/audit-tasks/batch-1/items/item-1/image' }); const thumbnail = await app.inject({ method: 'GET', url: '/api/audit-tasks/batch-1/items/item-1/thumbnail' }); const legacy = await app.inject({ method: 'GET', url: '/api/audit-tasks/batch-1/items/missing/thumbnail' }); const wrongBatch = await app.inject({ method: 'GET', url: '/api/audit-tasks/other/items/item-1/image' }); const traversal = await app.inject({ method: 'GET', url: '/api/audit-tasks/batch-1/items/item-1/other' })
    strictEqual(original.statusCode, 200); strictEqual(original.headers['content-type'], 'image/png'); strictEqual(original.body, 'original-bytes'); strictEqual(thumbnail.statusCode, 200); strictEqual(thumbnail.headers['content-type'], 'image/jpeg'); strictEqual(thumbnail.body, 'thumb-bytes'); strictEqual(legacy.statusCode, 404); strictEqual(wrongBatch.statusCode, 404); strictEqual(traversal.statusCode, 404)
  } finally { await app.close(); await rm(root, { recursive: true, force: true }) }
})

test('returns 404 for missing image files and storage keys that escape the configured directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-route-invalid-'))
  const item = { id: 'item-1', batchId: 'batch-1', originalFilename: 'user.png', mediaType: 'image/png', fileSize: 13, status: 'completed' as const, inputRole: 'reference' as const, extraction: {}, createdAt: new Date().toISOString(), imageAvailable: true }
  const app = await createTestApp({ checkDatabase: async () => true, auditStorageDir: root, history: { record: async () => ({ id: 'x', batchId: 'x' }), list: async options => ({ items: [], total: 0, ...options }), get: async () => null, getTask: async () => ({ batchId: 'batch-1', status: 'completed', fileCount: 1, salesChannel: 'unspecified', completedCount: 1, failedCount: 0, createdAt: item.createdAt, result: {}, items: [item] }), getImageKeys: async () => ({ storageKey: '../outside.png', thumbnailStorageKey: null }) } })
  try {
    strictEqual((await app.inject({ method: 'GET', url: '/api/audit-tasks/batch-1/items/item-1/image' })).statusCode, 404)
  } finally { await app.close(); await rm(root, { recursive: true, force: true }) }

  const missingRoot = await mkdtemp(join(tmpdir(), 'packcheck-route-missing-'))
  const missingApp = await createTestApp({ checkDatabase: async () => true, auditStorageDir: missingRoot, history: { record: async () => ({ id: 'x', batchId: 'x' }), list: async options => ({ items: [], total: 0, ...options }), get: async () => null, getTask: async () => ({ batchId: 'batch-1', status: 'completed', fileCount: 1, salesChannel: 'unspecified', completedCount: 1, failedCount: 0, createdAt: item.createdAt, result: {}, items: [item] }), getImageKeys: async () => ({ storageKey: 'missing.png', thumbnailStorageKey: null }) } })
  try { strictEqual((await missingApp.inject({ method: 'GET', url: '/api/audit-tasks/batch-1/items/item-1/image' })).statusCode, 404) } finally { await missingApp.close(); await rm(missingRoot, { recursive: true, force: true }) }
})

test('stores multiple task images against their matching file metadata in input order', async () => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-multi-image-'))
  const pngA = await sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 250, g: 10, b: 20 } } }).png().toBuffer()
  const pngB = await sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 5, g: 200, b: 30 } } }).png().toBuffer()
  let recordedFiles: Array<{ originalFilename: string; storageKey?: string }> = []
  const app = await createTestApp({
    checkDatabase: async () => true, auditStorageDir: root,
    audit: {
      audit: async () => successfulAudit,
      extractAuditImage: async input => ({ source: input.originalFilename, role: input.role, fields: { productName: { status: 'not_found' }, specification: { status: 'not_found' }, shelfLife: { status: 'not_found' }, batchCode: { status: 'not_found' }, barcodeText: { status: 'not_found' } }, fullText: '', unreadableAreas: [] }),
      reviewAuditExtractions: async () => ({ violations: [], suggestions: [], overallStatus: 'passed', coreChecksComplete: true, checks: [], summary: 'ok' }),
    },
    history: {
      record: async () => ({ id: 'legacy', batchId: 'legacy' }),
      recordTask: async input => { recordedFiles = input.files; return { id: 'batch-multi', batchId: 'batch-multi', items: input.files.map((file, inputIndex) => ({ id: `item-${inputIndex}`, inputRole: file.inputRole, inputIndex })) } },
      markTaskProcessing: async () => {}, markItemProcessing: async () => {}, saveItemExtraction: async () => {}, completeTask: async () => {}, failTask: async () => {}, failTaskAndRemainingItems: async () => {},
      list: async options => ({ items: [], total: 0, ...options }), get: async () => null,
    },
  })
  try {
    const response = await app.inject({ method: 'POST', url: '/api/audits', payload: { auditMode: 'document', salesChannel: 'unspecified', referenceFiles: [{ ...taskFile('front.png'), imageBase64: pngA.toString('base64') }, { ...taskFile('back.png'), imageBase64: pngB.toString('base64') }], packageFiles: [] } })
    strictEqual(response.statusCode, 202)
    strictEqual(recordedFiles[0]?.originalFilename, 'front.png')
    strictEqual(recordedFiles[1]?.originalFilename, 'back.png')
    deepStrictEqual(await readAuditImage(root, recordedFiles[0]!.storageKey!), pngA)
    deepStrictEqual(await readAuditImage(root, recordedFiles[1]!.storageKey!), pngB)
  } finally { await app.close(); await rm(root, { recursive: true, force: true }) }
})

test('serves every persisted audit task lifecycle payload through the detail API', async () => {
  const cases = [
    { status: 'pending' as const, phase: 'created' as const, completedCount: 0, failedCount: 0, itemStatuses: ['pending' as const, 'pending' as const] },
    { status: 'processing' as const, phase: 'recognition' as const, completedCount: 1, failedCount: 0, itemStatuses: ['completed' as const, 'processing' as const] },
    { status: 'processing' as const, phase: 'review' as const, completedCount: 2, failedCount: 0, itemStatuses: ['completed' as const, 'completed' as const] },
    { status: 'completed' as const, phase: 'completed' as const, completedCount: 2, failedCount: 0, itemStatuses: ['completed' as const, 'completed' as const], reviewStatus: 'passed' as const, result: { summary: 'ok' } },
    { status: 'failed' as const, phase: 'failed' as const, completedCount: 1, failedCount: 1, itemStatuses: ['completed' as const, 'failed' as const] },
    { status: 'failed' as const, phase: 'interrupted' as const, completedCount: 1, failedCount: 1, itemStatuses: ['completed' as const, 'failed' as const] },
  ]
  for (const [index, expected] of cases.entries()) {
    const createdAt = '2026-01-01T00:00:00.000Z'
    const app = await createTestApp({ checkDatabase: async () => true, history: { record: async () => ({ id: 'x', batchId: 'x' }), list: async options => ({ items: [], total: 0, ...options }), get: async () => null, getTask: async () => ({ batchId: `batch-${index}`, status: expected.status, phase: expected.phase, salesChannel: 'unspecified', fileCount: 2, completedCount: expected.completedCount, failedCount: expected.failedCount, ...(expected.reviewStatus ? { reviewStatus: expected.reviewStatus } : {}), result: expected.result ?? {}, createdAt, items: expected.itemStatuses.map((status, itemIndex) => ({ id: `item-${itemIndex}`, batchId: `batch-${index}`, originalFilename: `file-${itemIndex}.png`, mediaType: 'image/png', fileSize: 1, status, extraction: null, createdAt, inputRole: itemIndex === 0 ? 'reference' as const : 'package' as const })) }) } })
    try {
      const response = await app.inject({ method: 'GET', url: `/api/audit-tasks/batch-${index}` }); const payload = response.json() as { success: boolean; data: { status: string; phase?: string; fileCount: number; completedCount: number; failedCount: number; reviewStatus?: string; result?: unknown; items: Array<{ status: string }> } }
      strictEqual(response.statusCode, 200); strictEqual(payload.success, true); strictEqual(payload.data.status, expected.status); strictEqual(payload.data.phase, expected.phase); strictEqual(payload.data.fileCount, 2); strictEqual(payload.data.completedCount, expected.completedCount); strictEqual(payload.data.failedCount, expected.failedCount); deepStrictEqual(payload.data.items.map(item => item.status), expected.itemStatuses); strictEqual(payload.data.reviewStatus, expected.reviewStatus); deepStrictEqual(payload.data.result, expected.result ?? {})
    } finally { await app.close() }
  }
})

test('integrates task creation, polling, history rename/search/clear, and image reads without re-running AI', async () => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-integration-')); const original = Buffer.from('original-integration-image'); const thumbnail = Buffer.from('thumbnail-integration-image'); await writeFile(join(root, 'original-key'), original); await writeFile(join(root, 'thumbnail-key'), thumbnail)
  const batchId = 'integration-batch'; const itemId = 'integration-item'; let aiCalls = 0; let productName: string | null = '原始集成名称'; let phase: 'created' | 'recognition' | 'review' | 'completed' = 'created'; let status: 'pending' | 'processing' | 'completed' = 'pending'; let result: unknown = {}; let reviewStatus: 'passed' | undefined; let extraction: unknown = null
  const task = () => ({ batchId, auditMode: 'document' as const, productName: productName ?? undefined, salesChannel: 'unspecified' as const, status, phase, completedCount: status === 'completed' ? 1 : 0, failedCount: 0, fileCount: 1, ...(reviewStatus ? { reviewStatus } : {}), result, createdAt: '2026-01-01T00:00:00.000Z', items: [{ id: itemId, batchId, originalFilename: 'integration.png', mediaType: 'image/png', fileSize: original.length, status: status === 'completed' ? 'completed' as const : 'pending' as const, inputRole: 'reference' as const, extraction, createdAt: '2026-01-01T00:00:00.000Z', imageAvailable: true, imageUrl: `/api/audit-tasks/${batchId}/items/${itemId}/image`, thumbnailUrl: `/api/audit-tasks/${batchId}/items/${itemId}/thumbnail` }] })
  const history = { record: async () => ({ id: 'legacy', batchId: 'legacy' }), recordTask: async () => ({ id: batchId, batchId, items: [{ id: itemId, inputRole: 'reference' as const, inputIndex: 0 }] }), list: async (options: { page: number; pageSize: number }) => ({ items: [], total: 0, ...options }), get: async () => null, listTasks: async (options: { page: number; pageSize: number }) => ({ items: [task()], total: 1, ...options }), getTask: async (id: string) => id === batchId ? task() : null, markTaskProcessing: async () => { status = 'processing'; phase = 'recognition' }, markItemProcessing: async () => {}, saveItemExtraction: async (_id: string, value: unknown) => { extraction = value }, completeTask: async (_id: string, value: unknown, review: 'passed' | 'needs_review' | 'blocked') => { phase = 'completed'; status = 'completed'; result = value; reviewStatus = review as 'passed' }, failTask: async () => {}, failTaskAndRemainingItems: async () => {}, patchTaskDisplayName: async (id: string, value: string | null) => { if (id !== batchId) return null; productName = value || '原始集成名称'; return task() }, getImageKeys: async () => ({ storageKey: 'original-key', thumbnailStorageKey: 'thumbnail-key' }) }
  const app = await createTestApp({ checkDatabase: async () => true, auditStorageDir: root, history, audit: { audit: async () => { aiCalls += 1; return successfulAudit }, extractAuditImage: async input => { aiCalls += 1; return { source: input.originalFilename, role: input.role, fields: { productName: { status: 'found', value: 'x' }, specification: { status: 'not_found' }, shelfLife: { status: 'not_found' }, batchCode: { status: 'not_found' }, barcodeText: { status: 'not_found' } }, fullText: 'x', unreadableAreas: [] } }, reviewAuditExtractions: async () => { aiCalls += 1; return { violations: [], suggestions: [], overallStatus: 'passed', coreChecksComplete: true, checks: [], summary: 'ok' } } } })
  try {
    const created = await app.inject({ method: 'POST', url: '/api/audits', payload: { auditMode: 'document', productName, salesChannel: 'unspecified', referenceFiles: [taskFile('integration.png')], packageFiles: [] } }); strictEqual(created.statusCode, 202); await new Promise(resolve => setTimeout(resolve, 0)); const detail = await app.inject({ method: 'GET', url: `/api/audit-tasks/${batchId}` }); strictEqual(detail.statusCode, 200); strictEqual(detail.json().data.items[0].inputRole, 'reference')
    const beforeMetadataEdit = aiCalls; const renamed = await app.inject({ method: 'PATCH', url: `/api/audit-tasks/${batchId}`, payload: { productName: '重命名集成任务' } }); strictEqual(renamed.json().data.productName, '重命名集成任务'); strictEqual((await app.inject({ method: 'GET', url: '/api/audit-tasks?search=重命名集成任务' })).json().data.items[0].productName, '重命名集成任务'); const cleared = await app.inject({ method: 'PATCH', url: `/api/audit-tasks/${batchId}`, payload: { productName: null } }); strictEqual(cleared.json().data.productName, '原始集成名称'); strictEqual((await app.inject({ method: 'PATCH', url: '/api/audit-tasks/missing-batch', payload: { productName: '失败测试' } })).statusCode, 404); strictEqual(aiCalls, beforeMetadataEdit)
    const image = await app.inject({ method: 'GET', url: `/api/audit-tasks/${batchId}/items/${itemId}/image` }); const thumb = await app.inject({ method: 'GET', url: `/api/audit-tasks/${batchId}/items/${itemId}/thumbnail` }); strictEqual(image.statusCode, 200); strictEqual(thumb.statusCode, 200); strictEqual(image.body, original.toString()); strictEqual(thumb.body, thumbnail.toString())
  } finally { await app.close(); await rm(root, { recursive: true, force: true }) }
})

test('keeps legacy placeholder history readable without invoking AI or exposing image URLs', async () => {
  let aiCalls = 0
  const batchId = 'legacy-placeholder-batch'; const itemId = 'legacy-placeholder-item'
  const app = await createTestApp({ checkDatabase: async () => true, auditStorageDir: await mkdtemp(join(tmpdir(), 'packcheck-legacy-')), history: { record: async () => ({ id: 'x', batchId: 'x' }), list: async options => ({ items: [], total: 0, ...options }), get: async () => null, getTask: async id => id === batchId ? { batchId, status: 'completed', phase: 'completed', salesChannel: 'unspecified', reviewStatus: 'passed', fileCount: 1, completedCount: 1, failedCount: 0, result: { summary: '历史结果仍可读', checks: [] }, createdAt: '2026-01-01T00:00:00.000Z', items: [{ id: itemId, batchId, originalFilename: 'old.png', mediaType: 'image/png', fileSize: 10, status: 'completed', inputRole: 'reference', extraction: { fields: { productName: { status: 'found', value: '旧产品' } }, unreadableAreas: [] }, createdAt: '2026-01-01T00:00:00.000Z', imageAvailable: false }] } : null, getImageKeys: async () => ({ storageKey: 'not-stored-internal-pilot', thumbnailStorageKey: null }) }, audit: { audit: async () => { aiCalls += 1; return successfulAudit }, extractAuditImage: async () => { aiCalls += 1; throw new Error('should not run') }, reviewAuditExtractions: async () => { aiCalls += 1; throw new Error('should not run') } } })
  try { const detail = await app.inject({ method: 'GET', url: `/api/audit-tasks/${batchId}` }); const payload = detail.json(); strictEqual(detail.statusCode, 200); strictEqual(payload.data.result.summary, '历史结果仍可读'); strictEqual(payload.data.items[0].imageAvailable, false); strictEqual(payload.data.items[0].imageUrl, undefined); strictEqual(payload.data.items[0].thumbnailUrl, undefined); strictEqual((await app.inject({ method: 'GET', url: `/api/audit-tasks/${batchId}/items/${itemId}/image` })).statusCode, 404); strictEqual(aiCalls, 0) } finally { await app.close() }
})

test('rejects an invalid second task file instead of partially accepting the request', async () => {
  let recorded = false
  const app = await createTestApp({ checkDatabase: async () => true, history: { record: async () => ({ id: 'x', batchId: 'x' }), recordTask: async () => { recorded = true; return { id: 'x', batchId: 'x', items: [] } }, list: async options => ({ items: [], total: 0, ...options }), get: async () => null } })
  try {
    const response = await app.inject({ method: 'POST', url: '/api/audits', payload: { auditMode: 'comparison', salesChannel: 'online', referenceFiles: [taskFile()], packageFiles: [{ ...taskFile('back.png'), imageBase64: 'aGVsbG8=' }] } })
    strictEqual(response.statusCode, 400)
    strictEqual(recorded, false)
  } finally { await app.close() }
})

test('task orchestration finalizes Stage A and Stage B failures without continuing', async () => {
  const calls: string[] = []
  const history = { record: async () => ({ id: 'legacy', batchId: 'legacy' }), recordTask: async () => ({ id: 'batch', batchId: 'batch', items: [{ id: 'item-0', inputRole: 'reference' as const, inputIndex: 0 }, { id: 'item-1', inputRole: 'package' as const, inputIndex: 1 }] }), list: async () => ({ items: [], total: 0, page: 1, pageSize: 20 }), get: async () => null, markTaskProcessing: async () => { calls.push('processing') }, markItemProcessing: async (id: string) => { calls.push(`item:${id}`) }, saveItemExtraction: async (id: string) => { calls.push(`save:${id}`) }, completeTask: async () => { calls.push('complete') }, failTask: async (_id: string, error: string) => { calls.push(`fail:${error}`) }, failTaskAndRemainingItems: async (_id: string, item: string, error: string) => { calls.push(`abort:${item}:${error}`) } }
  const extraction = { source: 'x.png', role: 'reference' as const, fields: { productName: { status: 'found' as const, value: 'x' }, specification: { status: 'not_found' as const }, shelfLife: { status: 'not_found' as const }, batchCode: { status: 'not_found' as const }, barcodeText: { status: 'not_found' as const } }, fullText: 'x', unreadableAreas: [] }
  const app = await createTestApp({ checkDatabase: async () => true, history, audit: { audit: async () => successfulAudit, extractAuditImage: async input => { if (input.role === 'package') throw new Error('request_error'); return extraction }, reviewAuditExtractions: async () => { calls.push('review'); throw new Error('audit_result_parse_error') } } })
  try { const response = await app.inject({ method: 'POST', url: '/api/audits', payload: { auditMode: 'comparison', salesChannel: 'online', referenceFiles: [taskFile('front.png')], packageFiles: [taskFile('front.png')] } }); await new Promise(resolve => setTimeout(resolve, 0)); strictEqual(response.statusCode, 202); strictEqual(calls.includes('save:item-0'), true); strictEqual(calls.includes('abort:item-1:request_error'), true); strictEqual(calls.includes('review'), false); strictEqual(calls.includes('complete'), false) } finally { await app.close() }
})

test('task orchestration fails the batch when Stage B fails after all extractions', async () => {
  const calls: string[] = []; const extraction = { source: 'x', role: 'reference' as const, fields: { productName: { status: 'found' as const, value: 'x' }, specification: { status: 'not_found' as const }, shelfLife: { status: 'not_found' as const }, batchCode: { status: 'not_found' as const }, barcodeText: { status: 'not_found' as const } }, fullText: 'x', unreadableAreas: [] }
  const history = { record: async () => ({ id: 'x', batchId: 'x' }), recordTask: async () => ({ id: 'batch', batchId: 'batch', items: [0, 1, 2].map(inputIndex => ({ id: `item-${inputIndex}`, inputRole: inputIndex ? 'package' as const : 'reference' as const, inputIndex })) }), list: async () => ({ items: [], total: 0, page: 1, pageSize: 20 }), get: async () => null, markTaskProcessing: async () => {}, markItemProcessing: async () => {}, saveItemExtraction: async (id: string) => { calls.push(`save:${id}`) }, completeTask: async () => { calls.push('complete') }, failTask: async (_id: string, error: string) => { calls.push(`fail:${error}`) }, failTaskAndRemainingItems: async () => { calls.push('abort') } }
  const app = await createTestApp({ checkDatabase: async () => true, history, audit: { audit: async () => successfulAudit, extractAuditImage: async () => extraction, reviewAuditExtractions: async () => { throw new Error('audit_result_parse_error') } } })
  try { const response = await app.inject({ method: 'POST', url: '/api/audits', payload: { auditMode: 'comparison', salesChannel: 'online', referenceFiles: [taskFile('front.png')], packageFiles: [taskFile('front.png'), taskFile('front.png')] } }); await new Promise(resolve => setTimeout(resolve, 0)); strictEqual(response.statusCode, 202); strictEqual(calls.filter(value => value.startsWith('save:')).length, 3); strictEqual(calls.includes('fail:audit_result_parse_error'), true); strictEqual(calls.includes('abort'), false); strictEqual(calls.includes('complete'), false) } finally { await app.close() }
})

test('task orchestration uses inputIndex for same-name files and completes business statuses', async () => {
  for (const status of ['blocked', 'needs_review'] as const) {
    const inputs: string[] = []; const calls: string[] = []
    const extraction = { source: 'front.png', role: 'reference' as const, fields: { productName: { status: 'found' as const, value: 'x' }, specification: { status: 'not_found' as const }, shelfLife: { status: 'not_found' as const }, batchCode: { status: 'not_found' as const }, barcodeText: { status: 'not_found' as const } }, fullText: 'x', unreadableAreas: [] }
    const history = { record: async () => ({ id: 'x', batchId: 'x' }), recordTask: async () => ({ id: 'batch', batchId: 'batch', items: [0, 1, 2].map(inputIndex => ({ id: `item-${inputIndex}`, inputRole: inputIndex ? 'package' as const : 'reference' as const, inputIndex })) }), list: async () => ({ items: [], total: 0, page: 1, pageSize: 20 }), get: async () => null, markTaskProcessing: async () => {}, markItemProcessing: async () => {}, saveItemExtraction: async () => {}, completeTask: async (_id: string, _result: unknown, review: string) => { calls.push(`complete:${review}`) }, failTask: async () => { calls.push('fail') }, failTaskAndRemainingItems: async () => { calls.push('abort') } }
    const app = await createTestApp({ checkDatabase: async () => true, history, audit: { audit: async () => successfulAudit, extractAuditImage: async input => { inputs.push(input.imageBase64); return { ...extraction, role: input.role } }, reviewAuditExtractions: async () => ({ violations: [], suggestions: [], overallStatus: status, coreChecksComplete: true, checks: [], summary: 'ok' }) } })
    try { const variants = ['iVBORw0KGgo=', 'iVBORw0KGgox', 'iVBORw0KGgoy']; const response = await app.inject({ method: 'POST', url: '/api/audits', payload: { auditMode: 'comparison', salesChannel: 'online', referenceFiles: [{ ...taskFile('front.png'), imageBase64: variants[0] }], packageFiles: [{ ...taskFile('front.png'), imageBase64: variants[1] }, { ...taskFile('front.png'), imageBase64: variants[2] }] } }); await new Promise(resolve => setTimeout(resolve, 0)); strictEqual(response.statusCode, 202); deepStrictEqual(inputs, variants); strictEqual(calls.includes(`complete:${status}`), true); strictEqual(calls.includes('fail'), false); strictEqual(calls.includes('abort'), false) } finally { await app.close() }
  }
})

test('reports database health through the HTTP route', async () => {
  const app = await createTestApp({ checkDatabase: async () => true })

  try {
    const response = await app.inject({ method: 'GET', url: '/api/health' })

    strictEqual(response.statusCode, 200)
    deepStrictEqual(response.json(), { status: 'ok', database: 'ok' })
  } finally {
    await app.close()
  }
})

test('reports a degraded database through the HTTP route', async () => {
  const app = await createTestApp({ checkDatabase: async () => false })

  try {
    const response = await app.inject({ method: 'GET', url: '/api/health' })

    strictEqual(response.statusCode, 503)
    deepStrictEqual(response.json(), { status: 'degraded', database: 'error' })
  } finally {
    await app.close()
  }
})

test('reports a degraded database when the health check fails', async () => {
  const app = await createTestApp({ checkDatabase: async () => {
    throw new Error('database unavailable')
  } })

  try {
    const response = await app.inject({ method: 'GET', url: '/api/health' })

    strictEqual(response.statusCode, 503)
    deepStrictEqual(response.json(), { status: 'degraded', database: 'error' })
  } finally {
    await app.close()
  }
})

test('exposes a lightweight AI connection test without running an audit', async () => {
  let audits = 0
  let connectionTests = 0
  const app = await createTestApp({
    checkDatabase: async () => true,
    audit: {
      audit: async () => { audits += 1; return successfulAudit },
      testConnection: async () => {
        connectionTests += 1
        return { success: true, data: { apiKeyValid: true, providerReachable: true } }
      },
    },
  })

  try {
    const response = await app.inject({ method: 'POST', url: '/api/ai/test' })
    strictEqual(response.statusCode, 200)
    deepStrictEqual(response.json(), { success: true, data: { apiKeyValid: true, providerReachable: true } })
    strictEqual(connectionTests, 1)
    strictEqual(audits, 0)
  } finally {
    await app.close()
  }
})

test('accepts an audit request and returns the parsed provider result', async () => {
  const received: unknown[] = []
  const app = await createTestApp({
    checkDatabase: async () => true,
    audit: {
      audit: async input => {
        received.push(input)
        return successfulAudit
      },
    },
  })

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png' },
    })

    strictEqual(response.statusCode, 200)
    deepStrictEqual(response.json(), successfulAudit)
    deepStrictEqual(received, [{ imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png' }])
  } finally {
    await app.close()
  }
})

test('persists successful audits and serves shared history routes', async () => {
  const recorded: unknown[] = []
  const item = {
    id: 'item-1',
    batchId: 'batch-1',
    originalFilename: 'box.png',
    mediaType: 'image/png',
    fileSize: 5,
    status: 'completed' as const,
    result: successfulAudit.data,
    createdAt: '2026-09-08T00:00:00.000Z',
  }
  const app = await createTestApp({
    checkDatabase: async () => true,
    audit: { audit: async () => successfulAudit },
    history: {
      record: async input => { recorded.push(input); return { id: item.id, batchId: item.batchId } },
      list: async options => ({ items: [item], total: 1, ...options }),
      get: async id => id === item.id ? item : null,
    },
  })

  try {
    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png', originalFilename: 'box.png' },
    })
    strictEqual(createResponse.statusCode, 200)
    strictEqual(createResponse.json().historyId, item.id)
    strictEqual((recorded[0] as { originalFilename: string }).originalFilename, 'box.png')

    const listResponse = await app.inject({ method: 'GET', url: '/api/audits?page=1&pageSize=10' })
    strictEqual(listResponse.statusCode, 200)
    deepStrictEqual(listResponse.json().data.items, [item])
    const detailResponse = await app.inject({ method: 'GET', url: `/api/audits/${item.id}` })
    strictEqual(detailResponse.statusCode, 200)
    deepStrictEqual(detailResponse.json().data, { ...item, feedback: null })
  } finally {
    await app.close()
  }
})

test('uses the detected JPEG MIME type for both the audit and audit history', async () => {
  let auditInput: unknown
  let historyInput: unknown
  const app = await createTestApp({
    checkDatabase: async () => true,
    audit: {
      audit: async input => {
        auditInput = input
        return successfulAudit
      },
    },
    history: {
      record: async input => {
        historyInput = input
        return { id: 'item-1', batchId: 'batch-1' }
      },
      list: async options => ({ items: [], total: 0, ...options }),
      get: async () => null,
    },
  })

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: '/9j/', mimeType: 'image/png', originalFilename: 'box.png' },
    })

    strictEqual(response.statusCode, 200)
    deepStrictEqual(auditInput, {
      imageBase64: '/9j/',
      mimeType: 'image/jpeg',
      originalFilename: 'box.png',
    })
    strictEqual((historyInput as { mediaType: string }).mediaType, 'image/jpeg')
  } finally {
    await app.close()
  }
})

test('recognizes PNG, JPEG, GIF, and WebP image headers before auditing', async () => {
  const received: unknown[] = []
  const app = await createTestApp({
    checkDatabase: async () => true,
    audit: { audit: async input => { received.push(input); return successfulAudit } },
  })

  try {
    const cases = [
      { imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png' },
      { imageBase64: '/9j/', mimeType: 'image/jpeg' },
      { imageBase64: 'R0lGODlh', mimeType: 'image/gif' },
      { imageBase64: 'UklGRgAAAABXRUJQ', mimeType: 'image/webp' },
    ]

    for (const payload of cases) {
      const response = await app.inject({ method: 'POST', url: '/api/audits', payload })
      strictEqual(response.statusCode, 200)
    }
    deepStrictEqual(received, cases)
  } finally {
    await app.close()
  }
})

test('rejects unrecognized image bytes before invoking the audit service', async () => {
  let called = false
  const app = await createTestApp({
    checkDatabase: async () => true,
    audit: { audit: async () => { called = true; return successfulAudit } },
  })

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: 'aGVsbG8=', mimeType: 'image/png' },
    })

    strictEqual(response.statusCode, 400)
    deepStrictEqual(response.json(), { success: false, error: 'Invalid audit input' })
    strictEqual(called, false)
  } finally {
    await app.close()
  }
})

test('accepts Base64 representing a 30 MiB image at the audit route', async () => {
  let receivedLength = 0
  const app = await createTestApp({
    checkDatabase: async () => true,
    audit: { audit: async input => { receivedLength = input.imageBase64.length; return successfulAudit } },
  })

  try {
    const pngPrefix = 'iVBORw0KGgo'
    const imageBase64 = `${pngPrefix}${'A'.repeat(MAX_IMAGE_BASE64_LENGTH - pngPrefix.length)}`
    const response = await app.inject({ method: 'POST', url: '/api/audits', payload: { imageBase64, mimeType: 'image/png' } })
    strictEqual(response.statusCode, 200)
    strictEqual(receivedLength, MAX_IMAGE_BASE64_LENGTH)
    strictEqual(Math.floor((receivedLength * 3) / 4), MAX_AUDIT_IMAGE_BYTES)
  } finally {
    await app.close()
  }
})

test('saves audit feedback and includes it in the existing audit detail response', async () => {
  const item = {
    id: 'item-1', batchId: 'batch-1', originalFilename: 'box.png', mediaType: 'image/png',
    fileSize: 5, status: 'completed' as const, result: successfulAudit.data,
    createdAt: '2026-09-08T00:00:00.000Z',
  }
  let saved: unknown
  const feedback = {
    id: 'feedback-1', auditId: item.id, isCorrect: false as const,
    errorType: 'missed_detection' as const, comment: '漏掉医疗宣称',
    createdAt: '2026-09-09T00:00:00.000Z', updatedAt: '2026-09-09T00:00:00.000Z',
  }
  const app = await createTestApp({
    checkDatabase: async () => true,
    history: {
      record: async () => ({ id: item.id, batchId: item.batchId }),
      list: async options => ({ items: [item], total: 1, ...options }),
      get: async id => id === item.id ? item : null,
    },
    feedback: {
      get: async id => id === item.id ? feedback : null,
      upsert: async (id, input) => { saved = { id, input }; return id === item.id ? feedback : null },
    },
  })

  try {
    const saveResponse = await app.inject({
      method: 'PUT', url: `/api/audits/${item.id}/feedback`,
      payload: { isCorrect: false, errorType: 'missed_detection', comment: '漏掉医疗宣称' },
    })
    strictEqual(saveResponse.statusCode, 200)
    deepStrictEqual(saved, {
      id: item.id,
      input: { isCorrect: false, errorType: 'missed_detection', comment: '漏掉医疗宣称' },
    })

    const detailResponse = await app.inject({ method: 'GET', url: `/api/audits/${item.id}` })
    deepStrictEqual(detailResponse.json().data, { ...item, feedback })
  } finally {
    await app.close()
  }
})

test('validates feedback consistency and returns 404 for an unknown audit', async () => {
  let calls = 0
  const app = await createTestApp({
    checkDatabase: async () => true,
    feedback: {
      get: async () => null,
      upsert: async () => { calls += 1; return null },
    },
  })

  try {
    const invalidPayloads = [
      { isCorrect: 'yes' },
      { isCorrect: true, errorType: 'missed_detection' },
      { isCorrect: false, errorType: null },
      { isCorrect: false, errorType: 'unknown' },
      { isCorrect: true, comment: 'x'.repeat(2001) },
    ]
    for (const payload of invalidPayloads) {
      const response = await app.inject({ method: 'PUT', url: '/api/audits/item-1/feedback', payload })
      strictEqual(response.statusCode, 400)
    }
    strictEqual(calls, 0)

    const missing = await app.inject({
      method: 'PUT', url: '/api/audits/missing/feedback',
      payload: { isCorrect: true, errorType: null, comment: '' },
    })
    strictEqual(missing.statusCode, 404)
    strictEqual(calls, 1)
  } finally {
    await app.close()
  }
})

test('passes safe history search and status filters to the history store', async () => {
  let received: unknown
  const app = await createTestApp({
    checkDatabase: async () => true,
    history: {
      record: async () => ({ id: 'item-1', batchId: 'batch-1' }),
      list: async options => {
        received = options
        return { items: [], total: 0, ...options }
      },
      get: async () => null,
    },
  })

  try {
    const response = await app.inject({
      method: 'GET',
      url: '/api/audits?page=2&pageSize=10&search=box%20%25%27%20name&status=failed',
    })

    strictEqual(response.statusCode, 200)
    deepStrictEqual(received, {
      page: 2,
      pageSize: 10,
      search: "box %' name",
      status: 'failed',
    })
  } finally {
    await app.close()
  }
})

test('rejects invalid history status and oversized search values', async () => {
  const app = await createTestApp({
    checkDatabase: async () => true,
    history: {
      record: async () => ({ id: 'item-1', batchId: 'batch-1' }),
      list: async options => ({ items: [], total: 0, ...options }),
      get: async () => null,
    },
  })

  try {
    const invalidStatus = await app.inject({ method: 'GET', url: '/api/audits?status=processing' })
    const oversizedSearch = await app.inject({
      method: 'GET',
      url: `/api/audits?search=${'a'.repeat(101)}`,
    })

    strictEqual(invalidStatus.statusCode, 400)
    strictEqual(oversizedSearch.statusCode, 400)
  } finally {
    await app.close()
  }
})

test('rejects an audit request with missing image input', async () => {
  let called = false
  const app = await createTestApp({
    checkDatabase: async () => true,
    audit: {
      audit: async () => {
        called = true
        return successfulAudit
      },
    },
  })

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { mimeType: 'image/png' },
    })

    strictEqual(response.statusCode, 400)
    strictEqual(called, false)
  } finally {
    await app.close()
  }
})

test('allows the configured development origin to preflight the audit route', async () => {
  const app = await createTestApp({ checkDatabase: async () => true })

  try {
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/api/audits',
      headers: { origin: 'http://localhost:5173' },
    })

    strictEqual(response.statusCode, 204)
    strictEqual(response.headers['access-control-allow-origin'], 'http://localhost:5173')
    strictEqual(response.headers['access-control-allow-methods'], 'GET, POST, PUT, PATCH, OPTIONS')
    strictEqual(response.headers['access-control-allow-headers'], 'Content-Type')
  } finally {
    await app.close()
  }
})

test('allows the packaged Electron null origin to preflight the audit route', async () => {
  const app = await createTestApp({ checkDatabase: async () => true })

  try {
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/api/audits',
      headers: { origin: 'null' },
    })

    strictEqual(response.statusCode, 204)
    strictEqual(response.headers['access-control-allow-origin'], 'null')
  } finally {
    await app.close()
  }
})

test('rejects an unexpected web origin on API requests', async () => {
  const app = await createTestApp({ checkDatabase: async () => true })

  try {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://unexpected.example' },
    })

    strictEqual(response.statusCode, 403)
    strictEqual(response.headers['access-control-allow-origin'], undefined)
  } finally {
    await app.close()
  }
})

test('rejects preflight from an unconfigured origin without wildcard CORS', async () => {
  const app = await createTestApp({ checkDatabase: async () => true })

  try {
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/api/audits',
      headers: { origin: 'https://unexpected.example' },
    })

    strictEqual(response.statusCode, 403)
    strictEqual(response.headers['access-control-allow-origin'], undefined)
  } finally {
    await app.close()
  }
})

test('rejects invalid MIME types, malformed base64, and oversized image payloads', async () => {
  let called = false
  const app = await createTestApp({
    checkDatabase: async () => true,
    audit: {
      audit: async () => {
        called = true
        return successfulAudit
      },
    },
  })

  try {
    const invalidMime = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: 'aGVsbG8=', mimeType: 'text/plain' },
    })
    const invalidBase64 = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: 'not-base64!', mimeType: 'image/png' },
    })
    const oversized = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: 'A'.repeat(10 * 1024 * 1024 + 4), mimeType: 'image/png' },
    })
    const oversizedBody = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { imageBase64: 'A'.repeat(12 * 1024 * 1024), mimeType: 'image/png' },
    })

    strictEqual(invalidMime.statusCode, 400)
    strictEqual(invalidBase64.statusCode, 400)
    strictEqual(oversized.statusCode, 400)
    strictEqual(oversizedBody.statusCode, 400)
    strictEqual(called, false)
  } finally {
    await app.close()
  }
})
