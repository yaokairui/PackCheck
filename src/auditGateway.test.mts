import { readFile } from 'node:fs/promises'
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

it('keeps the React application independent from the concrete audit transport', async () => {
  const appSource = await readFile(new URL('./App.tsx', import.meta.url), 'utf8')

  strictEqual(appSource.includes("from './auditImage'"), false)
  strictEqual(appSource.includes('createLegacyAuditGateway'), true)
  strictEqual(appSource.includes("import.meta.env.VITE_AUDIT_MODE === 'server'"), true)
  strictEqual(appSource.includes("localStorage.removeItem('apiConfig')"), true)
})
