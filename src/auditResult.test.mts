import { deepStrictEqual, strictEqual } from 'node:assert'
import { describe, it } from 'node:test'
import { calculateOverallStatus, parseAuditResult } from './auditResult.ts'

describe('calculateOverallStatus', () => {
  it('passes only when core checks are explicitly complete', () => {
    strictEqual(calculateOverallStatus({ coreChecksComplete: true, checks: [] }), 'passed')
    strictEqual(calculateOverallStatus({ checks: [] }), 'needs_review')
  })

  it('prioritizes blocking over incomplete coverage', () => {
    strictEqual(calculateOverallStatus({ coreChecksComplete: false, checks: [{ severity: 'blocking', verificationStatus: 'confirmed' }] }), 'blocked')
  })

  it('requires review for review checks and uncertain verification', () => {
    strictEqual(calculateOverallStatus({ coreChecksComplete: true, checks: [{ severity: 'review', verificationStatus: 'confirmed' }] }), 'needs_review')
    strictEqual(calculateOverallStatus({ coreChecksComplete: true, checks: [{ severity: 'suggestion', verificationStatus: 'needs_review' }] }), 'needs_review')
    strictEqual(calculateOverallStatus({ coreChecksComplete: true, checks: [{ severity: 'suggestion', verificationStatus: 'confirmed', unreadable: true }] }), 'needs_review')
  })

  it('never turns an unconfirmed or unreadable blocking label into a blocked result', () => {
    strictEqual(calculateOverallStatus({ coreChecksComplete: true, checks: [{ severity: 'blocking', verificationStatus: 'needs_review' }] }), 'needs_review')
    strictEqual(calculateOverallStatus({ coreChecksComplete: true, checks: [{ severity: 'blocking', verificationStatus: 'confirmed', unreadable: true }] }), 'needs_review')
  })

  it('blocks when a check is blocking even if the model says passed', () => {
    strictEqual(calculateOverallStatus({
      overallStatus: 'passed',
      checks: [{ severity: 'blocking', verificationStatus: 'confirmed' }],
    }), 'blocked')
  })

  it('requires review for unreadable or uncertain checks', () => {
    strictEqual(calculateOverallStatus({
      overallStatus: 'passed',
      checks: [{ severity: 'suggestion', verificationStatus: 'needs_review', unreadable: true }],
    }), 'needs_review')
  })

  it('fails closed when structured check fields are missing or invalid', () => {
    const result = parseAuditResult({ coreChecksComplete: true, checks: [{ issue: 'incomplete' }] })
    strictEqual(result.overallStatus, 'needs_review')
  })
})

describe('parseAuditResult', () => {
  it('preserves structured task checks and summary', () => {
    const result = parseAuditResult({ summary: '名称不一致', overallStatus: 'passed', coreChecksComplete: true, checks: [{ category: 'field_mismatch', severity: 'blocking', verificationStatus: 'confirmed', field: 'productName', expected: '医用冷敷贴', actual: '医用冷敷帖', source: 'front.png', location: '正面', issue: '名称不同', suggestion: '统一名称' }, { category: 'unreadable', severity: 'review', verificationStatus: 'needs_review', issue: '反光', unreadable: true }, { category: 'wording_suggestion', severity: 'suggestion', verificationStatus: 'confirmed', issue: '文案', suggestion: '调整' }] })
    strictEqual(result.summary, '名称不一致'); strictEqual(result.overallStatus, 'blocked'); strictEqual(result.checks?.[0]?.expected, '医用冷敷贴'); strictEqual(result.checks?.[0]?.actual, '医用冷敷帖'); strictEqual(result.checks?.[0]?.source, 'front.png'); strictEqual(result.checks?.[0]?.location, '正面'); strictEqual(result.checks?.[1]?.severity, 'review'); strictEqual(result.checks?.[2]?.category, 'wording_suggestion')
  })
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

  it('parses legacy checks without verification metadata and preserves legacy score payloads', () => {
    const result = parseAuditResult({
      overallStatus: 'blocked',
      coreChecksComplete: true,
      checks: [{ category: 'field_mismatch', field: 'specification', severity: 'blocking', issue: '旧版规格差异' }],
      score: { scoreVersion: 'v1', score: 55 },
    })

    strictEqual(result.checks?.[0]?.verificationStatus, 'needs_review')
    strictEqual(result.overallStatus, 'needs_review')
    strictEqual((result.score as { scoreVersion?: string })?.scoreVersion, 'v1')
  })
})
