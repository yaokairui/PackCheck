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
        prompt: '检查包装中的过敏原标识。',
      },
      'encoded-image',
      'image/webp',
    )

    strictEqual(request.url, 'https://example.com/v1/chat/completions')
    strictEqual(request.body.model, 'vision-model')
    deepStrictEqual(request.body.messages[0]?.content, [
      { type: 'text', text: '检查包装中的过敏原标识。' },
      { type: 'image_url', image_url: { url: 'data:image/webp;base64,encoded-image' } },
    ])
  })
})
