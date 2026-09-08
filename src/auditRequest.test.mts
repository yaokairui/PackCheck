import { deepStrictEqual, strictEqual } from 'node:assert'
import { describe, it } from 'node:test'
import { buildAuditRequest } from './auditRequest.ts'

describe('buildAuditRequest', () => {
  it('sends the user-defined prompt and image MIME type to the configured model', () => {
    const request = buildAuditRequest(
      {
        baseUrl: 'https://example.com/v1/',
        apiKey: 'secret',
        model: 'vision-model',
        rules: [{
          id: 'allergen',
          name: '过敏原',
          severity: 'required',
          instruction: '检查包装中的过敏原标识。',
          enabled: true,
          builtin: false,
        }],
        customInstructions: '同时检查适用年龄。',
      },
      'encoded-image',
      'image/webp',
    )

    strictEqual(request.url, 'https://example.com/v1/chat/completions')
    strictEqual(request.body.model, 'vision-model')
    const content = request.body.messages[0]?.content
    const prompt = content?.[0]?.text
    if (typeof prompt !== 'string') throw new Error('request prompt must be a string')
    strictEqual(prompt.includes('检查包装中的过敏原标识。'), true)
    strictEqual(prompt.includes('同时检查适用年龄。'), true)
    deepStrictEqual(content?.[1], {
      type: 'image_url',
      image_url: { url: 'data:image/webp;base64,encoded-image' },
    })
  })
})
