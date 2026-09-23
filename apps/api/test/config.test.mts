import { deepStrictEqual, strictEqual, throws } from 'node:assert/strict'
import { test } from 'node:test'

import { loadAiConfig, loadApiConfig, loadCorsOrigin } from '../src/config.ts'

test('loads API port and database URL from environment', () => {
  deepStrictEqual(loadApiConfig({ API_PORT: '4310', DATABASE_URL: 'postgres://local/test' }), {
    port: 4310,
    databaseUrl: 'postgres://local/test',
    internalOrganizationId: '00000000-0000-0000-0000-000000000001',
    internalUserId: '00000000-0000-0000-0000-000000000002',
    auditStorageDir: './data/audit-images',
  })
})

test('defaults API port when it is not configured', () => {
  strictEqual(loadApiConfig({ DATABASE_URL: 'postgres://local/test' }).port, 4310)
})

test('rejects a missing database URL', () => {
  throws(() => loadApiConfig({ API_PORT: '4310' }), /DATABASE_URL/)
})

test('rejects invalid API ports', () => {
  throws(() => loadApiConfig({ API_PORT: 'not-a-port', DATABASE_URL: 'postgres://local/test' }), /API_PORT/)
  throws(() => loadApiConfig({ API_PORT: '0', DATABASE_URL: 'postgres://local/test' }), /API_PORT/)
  throws(() => loadApiConfig({ API_PORT: '65536', DATABASE_URL: 'postgres://local/test' }), /API_PORT/)
})

test('loads AI provider configuration from API environment only', () => {
  deepStrictEqual(loadAiConfig({
    AI_BASE_URL: ' https://provider.example/v1 ',
    AI_MODEL: ' vision-model ',
    AI_API_KEY: ' server-secret ',
    AI_CUSTOM_INSTRUCTIONS: ' extra check ',
  }), {
    baseUrl: 'https://provider.example/v1',
    model: 'vision-model',
    apiKey: 'server-secret',
    customInstructions: 'extra check',
  })
})

test('loads only recognized server-side Stage A thinking modes', () => {
  strictEqual(loadAiConfig({ AI_THINKING_MODE: ' disabled ' }).thinkingMode, 'disabled')
  strictEqual(loadAiConfig({ AI_THINKING_MODE: 'enabled' }).thinkingMode, 'enabled')
  strictEqual(loadAiConfig({}).thinkingMode, undefined)
  strictEqual(loadAiConfig({ AI_THINKING_MODE: 'unset' }).thinkingMode, undefined)
  throws(() => loadAiConfig({ AI_THINKING_MODE: 'automatic' }), /AI_THINKING_MODE/)
})

test('defaults and overrides the narrowly scoped CORS origin', () => {
  strictEqual(loadCorsOrigin({}), 'http://localhost:5173')
  strictEqual(loadCorsOrigin({ CORS_ORIGIN: ' https://internal.example ' }), 'https://internal.example')
})
