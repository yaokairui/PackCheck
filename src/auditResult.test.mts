import { deepStrictEqual, strictEqual } from 'node:assert'
import { describe, it } from 'node:test'
import { parseAuditResult } from './auditResult.ts'

describe('parseAuditResult', () => {
  it('normalizes valid audit JSON wrapped in a Markdown code block', () => {
    const result = parseAuditResult(`\`\`\`json
{
  "violations": [{"type":"广告法禁用词","text":"最有效","issue":"使用绝对化用语","suggestion":"有助于改善"}],
  "suggestions": [{"type":"用词优化","text":"效果好","suggestion":"描述具体适用场景"}],
  "correctedText": "有助于改善相关状况"
}
\`\`\``)

    deepStrictEqual(result.violations, [{
      type: '广告法禁用词',
      text: '最有效',
      issue: '使用绝对化用语',
      suggestion: '有助于改善',
    }])
    strictEqual(result.suggestions[0]?.suggestion, '描述具体适用场景')
    strictEqual(result.correctedText, '有助于改善相关状况')
    strictEqual(result.fallbackText, undefined)
  })

  it('recovers structured data from the raw response returned by an API adapter', () => {
    const result = parseAuditResult({
      violations: [],
      suggestions: [],
      rawResponse: '{"violations":[],"suggestions":[],"correctedText":"合规文本"}',
    })

    strictEqual(result.correctedText, '合规文本')
    strictEqual(result.fallbackText, undefined)
  })

  it('returns readable text when the response is not JSON', () => {
    const result = parseAuditResult('未发现明显违规，但建议补充适用人群说明。')

    deepStrictEqual(result.violations, [])
    deepStrictEqual(result.suggestions, [])
    strictEqual(result.fallbackText, '未发现明显违规，但建议补充适用人群说明。')
  })

  it('preserves fallback text when an already parsed result is parsed again', () => {
    const first = parseAuditResult('建议补充适用人群说明。')
    const second = parseAuditResult(first)

    strictEqual(second.fallbackText, '建议补充适用人群说明。')
  })

  it('preserves malformed JSON-looking content for a readable fallback', () => {
    const raw = '{"violations": [{"type": "禁用词"}]'
    const result = parseAuditResult(raw)

    strictEqual(result.fallbackText, raw)
  })

  it('preserves malformed JSON-looking raw responses instead of discarding them', () => {
    const raw = '{"violations": [{"type": "必须修改"}]'
    const result = parseAuditResult({
      violations: [],
      suggestions: [],
      rawResponse: raw,
    })

    strictEqual(result.fallbackText, raw)
  })

  it('preserves a Markdown-formatted non-JSON response', () => {
    const markdown = '## 审核结论\n\n- 建议补充适用人群说明。'
    const result = parseAuditResult(markdown)

    strictEqual(result.fallbackText, markdown)
  })

  it('safely replaces invalid fields with empty sections', () => {
    const result = parseAuditResult('{"violations":"无","suggestions":null,"correctedText":123}')

    deepStrictEqual(result.violations, [])
    deepStrictEqual(result.suggestions, [])
    strictEqual(result.correctedText, undefined)
  })
})
