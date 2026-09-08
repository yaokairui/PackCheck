import { deepStrictEqual, strictEqual } from 'node:assert'
import { describe, it } from 'node:test'
import {
  DEFAULT_API_CONFIG,
  DEFAULT_AUDIT_PROMPT,
  normalizeApiConfig,
} from './apiConfig.ts'

describe('normalizeApiConfig', () => {
  it('adds the default prompt when loading a configuration saved by an older version', () => {
    const result = normalizeApiConfig({
      baseUrl: 'https://example.com/v1',
      apiKey: 'saved-key',
      model: 'vision-model',
    })

    deepStrictEqual(result, {
      baseUrl: 'https://example.com/v1',
      apiKey: 'saved-key',
      model: 'vision-model',
      prompt: DEFAULT_AUDIT_PROMPT,
    })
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

  it('preserves a user-defined prompt', () => {
    const result = normalizeApiConfig({ prompt: '只检查食品标签中的过敏原。' })

    strictEqual(result.prompt, '只检查食品标签中的过敏原。')
  })
})
