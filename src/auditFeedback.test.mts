import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { createAuditExport, normalizeFeedbackInput } from './auditFeedback.ts'

test('normalizes feedback so correct results never carry an error type', () => {
  deepStrictEqual(normalizeFeedbackInput({ isCorrect: true, errorType: 'missed_detection', comment: '  已人工复核  ' }), {
    isCorrect: true, errorType: null, comment: '已人工复核',
  })
  deepStrictEqual(normalizeFeedbackInput({ isCorrect: false, errorType: 'false_positive', comment: '' }), {
    isCorrect: false, errorType: 'false_positive', comment: '',
  })
})

test('serializes one audit with AI findings, suggestions, and human feedback', () => {
  const json = createAuditExport({
    filename: 'box.png',
    auditTime: '2026-09-09T08:00:00.000Z',
    aiResult: {
      violations: [{ type: '必须', text: '第一', issue: '绝对化', suggestion: '领先' }],
      suggestions: [{ type: '建议', text: '说明', suggestion: '补充人群' }],
    },
    feedback: { isCorrect: false, errorType: 'missed_detection', comment: '漏掉医疗宣称' },
  })

  deepStrictEqual(JSON.parse(json), {
    filename: 'box.png',
    auditTime: '2026-09-09T08:00:00.000Z',
    aiResult: {
      violations: [{ type: '必须', text: '第一', issue: '绝对化', suggestion: '领先' }],
      suggestions: [{ type: '建议', text: '说明', suggestion: '补充人群' }],
    },
    feedback: { isCorrect: false, errorType: 'missed_detection', comment: '漏掉医疗宣称' },
  })
  strictEqual(json.endsWith('\n'), true)
})
