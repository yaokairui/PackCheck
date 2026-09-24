import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createTestApp } from './helpers/testApp.mts'
import type { AuditHistoryListOptions, AuditTaskHistoryDetail } from '../src/auditHistory.ts'
import type { AuditScope } from '../src/auditScope.ts'

const createdAt = '2026-01-01T00:00:00.000Z'
const item = {
  id: 'item-1', batchId: 'batch-1', originalFilename: 'user.png', mediaType: 'image/png', fileSize: 16,
  status: 'completed' as const, inputRole: 'package' as const, extraction: {}, createdAt, imageAvailable: true,
}

function taskFor(batchId: string): AuditTaskHistoryDetail {
  return { batchId, status: 'completed', fileCount: 1, salesChannel: 'unspecified', completedCount: 1, failedCount: 0, createdAt, result: {}, items: [item] }
}

/**
 * Simulates row-level ownership: `batch-1` belongs to somebody else, so the store only answers for a
 * caller whose scope is organization-wide. That lets these tests assert the route forwards the scope
 * rather than trusting the SQL, which auditHistoryScope.test.mts covers separately.
 */
function owningHistory(scopes: AuditScope[]) {
  return {
    record: async () => ({ id: 'x', batchId: 'x' }),
    list: async (options: AuditHistoryListOptions) => ({ items: [], total: 0, ...options }),
    get: async () => null,
    getTask: async (batchId: string, scope: AuditScope) => {
      scopes.push(scope)
      if (batchId !== 'batch-1' || scope.mode !== 'org') return null
      return taskFor(batchId)
    },
    getImageKeys: async (itemId: string, scope: AuditScope) => {
      scopes.push(scope)
      return scope.mode === 'org' && itemId === 'item-1'
        ? { storageKey: 'safe-key', thumbnailStorageKey: 'thumb-key' }
        : null
    },
  }
}

test('an anonymous caller cannot read any audit image', async () => {
  const scopes: AuditScope[] = []
  const app = await createTestApp({ checkDatabase: async () => true, auditStorageDir: '/unused', history: owningHistory(scopes) }, { anonymous: true })
  try {
    const response = await app.inject({ method: 'GET', url: '/api/audit-tasks/batch-1/items/item-1/image' })
    strictEqual(response.statusCode, 401)
  } finally { await app.close() }
})

test("a member cannot fetch another user's packaging photo", async () => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-image-'))
  await writeFile(join(root, 'safe-key'), Buffer.from('original-bytes'))
  const scopes: AuditScope[] = []
  const app = await createTestApp({ checkDatabase: async () => true, auditStorageDir: root, history: owningHistory(scopes) }, { privileged: false })
  try {
    const response = await app.inject({ method: 'GET', url: '/api/audit-tasks/batch-1/items/item-1/image' })
    strictEqual(response.statusCode, 404)
    // 404 rather than 403, so probing ids cannot confirm that somebody else's task exists.
    strictEqual(response.json().error, 'Image not found')
    strictEqual(scopes[0]?.mode, 'self')
    strictEqual(scopes[0]?.privileged, false)
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('an administrator can open any task image and the scope is forwarded to both lookups', async () => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-image-'))
  await writeFile(join(root, 'safe-key'), Buffer.from('original-bytes'))
  const scopes: AuditScope[] = []
  const app = await createTestApp({ checkDatabase: async () => true, auditStorageDir: root, history: owningHistory(scopes) }, { privileged: true })
  try {
    const response = await app.inject({ method: 'GET', url: '/api/audit-tasks/batch-1/items/item-1/image' })
    strictEqual(response.statusCode, 200)
    strictEqual(response.body, 'original-bytes')
    strictEqual(scopes.length, 2)
    strictEqual(scopes.every(scope => scope.mode === 'org'), true)
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('task detail and rename forward the caller scope too', async () => {
  const scopes: AuditScope[] = []
  const history = {
    ...owningHistory(scopes),
    patchTaskDisplayName: async (batchId: string, _name: string | null, scope: AuditScope) => {
      scopes.push(scope)
      return scope.mode === 'org' ? taskFor(batchId) : null
    },
  }
  const app = await createTestApp({ checkDatabase: async () => true, history }, { privileged: false })
  try {
    const detail = await app.inject({ method: 'GET', url: '/api/audit-tasks/batch-1' })
    const rename = await app.inject({ method: 'PATCH', url: '/api/audit-tasks/batch-1', payload: { productName: '新名称' } })
    strictEqual(detail.statusCode, 404)
    strictEqual(rename.statusCode, 404)
    strictEqual(scopes.every(scope => scope.mode === 'self'), true)
  } finally { await app.close() }
})
