import { deepStrictEqual, strictEqual } from 'node:assert'
import { describe, it } from 'node:test'
import {
  DEFAULT_API_CONFIG,
  DEFAULT_AUDIT_PROMPT,
  normalizeApiConfig,
} from './apiConfig.ts'
import { buildAuditPrompt } from './auditRules.ts'

describe('normalizeApiConfig', () => {
  it('migrates the old default prompt without duplicating built-in rules', () => {
    const result = normalizeApiConfig({
      baseUrl: 'https://example.com/v1',
      apiKey: 'saved-key',
      model: 'vision-model',
      prompt: DEFAULT_AUDIT_PROMPT,
    })

    strictEqual(result.baseUrl, 'https://example.com/v1')
    strictEqual(result.apiKey, 'saved-key')
    strictEqual(result.model, 'vision-model')
    strictEqual(result.customInstructions, '')
    strictEqual(buildAuditPrompt(result.rules, result.customInstructions).match(/广告法禁用词/g)?.length, 1)
  })

  it('falls back to safe defaults for blank or invalid saved fields', () => {
    const result = normalizeApiConfig({
      baseUrl: '  ',
      apiKey: 123,
      model: '',
      prompt: '\n\t',
    })

    deepStrictEqual(result, DEFAULT_API_CONFIG)
  })

  it('preserves a legacy user-defined prompt as custom instructions', () => {
    const result = normalizeApiConfig({ prompt: '只检查食品标签中的过敏原。' })

    strictEqual(result.customInstructions, '只检查食品标签中的过敏原。')
  })
})
