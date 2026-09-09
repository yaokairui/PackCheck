import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { validateAiConfig } from './aiConfigValidation.ts'

test('trims a valid DeepSeek key before connection or save', () => {
  const result = validateAiConfig({
    baseUrl: ' https://api.deepseek.com/v1 ',
    apiKey: '  sk-12345678901234567890  ',
    model: ' vision-model ',
  })

  strictEqual(result.valid, true)
  deepStrictEqual(result.value, {
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-12345678901234567890',
    model: 'vision-model',
  })
})

test('requires sk prefix for providers that use that key format', () => {
  const result = validateAiConfig({
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'invalid-key-with-enough-length',
    model: 'gpt-4o',
  })

  strictEqual(result.valid, false)
  strictEqual(result.errors.apiKey, '当前服务的 API Key 应以 sk- 开头')
})

test('accepts a non-sk key for another OpenAI-compatible provider', () => {
  const result = validateAiConfig({
    baseUrl: 'https://example-provider.test/v1',
    apiKey: 'custom-provider-key-1234567890',
    model: 'vision-model',
  })

  strictEqual(result.valid, true)
})

test('reports empty and abnormal-length keys before a request starts', () => {
  strictEqual(validateAiConfig({ baseUrl: 'https://api.deepseek.com/v1', apiKey: '   ', model: 'm' }).errors.apiKey, '请输入 API Key')
  strictEqual(validateAiConfig({ baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-short', model: 'm' }).errors.apiKey, 'API Key 长度异常，请检查是否完整')
})
