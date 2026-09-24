import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createTestApp } from './helpers/testApp.mts'
import type { RuleRecord, RuleStore } from '../src/rules.ts'

const rule: RuleRecord = {
  id: 'absolute-claims', name: '广告法禁用词', severity: 'required',
  instruction: '检查绝对化用语。', enabled: true, builtin: true, version: 1,
  createdAt: '2026-09-08T00:00:00.000Z', updatedAt: '2026-09-08T00:00:00.000Z',
}

function createStore(): RuleStore {
  return {
    list: async () => [rule],
    create: async input => ({ ...rule, ...input, id: 'new-rule', builtin: false }),
    update: async (id, input) => id === rule.id
      ? { ...rule, ...input, id, version: rule.version + 1, updatedAt: '2026-09-08T00:01:00.000Z' }
      : null,
  }
}

test('serves, creates and updates shared rules with optimistic concurrency', async () => {
  const app = await createTestApp({ checkDatabase: async () => true, rules: createStore() })
  try {
    const list = await app.inject({ method: 'GET', url: '/api/rules' })
    strictEqual(list.statusCode, 200)
    deepStrictEqual(list.json(), { success: true, data: { items: [rule] } })

    const created = await app.inject({ method: 'POST', url: '/api/rules', payload: { name: '食品过敏原', instruction: '检查过敏原信息。', severity: 'required' } })
    strictEqual(created.statusCode, 201)
    strictEqual(created.json().data.id, 'new-rule')

    const updated = await app.inject({ method: 'PATCH', url: '/api/rules/absolute-claims', payload: { enabled: false, version: 1 } })
    strictEqual(updated.statusCode, 200)
    strictEqual(updated.json().data.enabled, false)

    for (const payload of [
      { name: '', instruction: 'x', severity: 'required' },
      { name: 'x', instruction: '', severity: 'required' },
      { name: 'x', instruction: 'y', severity: 'invalid' },
    ]) {
      const invalid = await app.inject({ method: 'POST', url: '/api/rules', payload })
      strictEqual(invalid.statusCode, 400)
    }
  } finally {
    await app.close()
  }
})

test('returns 409 when the rule version is stale', async () => {
  const app = await createTestApp({
    checkDatabase: async () => true,
    rules: { ...createStore(), update: async () => ({ conflict: true as const }) },
  })
  try {
    const response = await app.inject({ method: 'PATCH', url: '/api/rules/absolute-claims', payload: { enabled: false, version: 1 } })
    strictEqual(response.statusCode, 409)
  } finally {
    await app.close()
  }
})
