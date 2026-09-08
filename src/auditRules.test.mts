import { strictEqual } from 'node:assert'
import { describe, it } from 'node:test'
import { buildAuditPrompt, type AuditRule } from './auditRules.ts'

const rules: AuditRule[] = [
  {
    id: 'required-on',
    name: '广告法',
    severity: 'required',
    instruction: '不得使用绝对化用语。',
    enabled: true,
    builtin: true,
  },
  {
    id: 'suggestion-on',
    name: '信息完整性',
    severity: 'suggestion',
    instruction: '建议补充安全提示。',
    enabled: true,
    builtin: true,
  },
  {
    id: 'disabled',
    name: '已停用规则',
    severity: 'required',
    instruction: '这段内容不应发送。',
    enabled: false,
    builtin: false,
  },
]

describe('buildAuditPrompt', () => {
  it('groups enabled rules by severity and excludes disabled rules', () => {
    const prompt = buildAuditPrompt(rules, '')

    strictEqual(prompt.includes('【必查项】'), true)
    strictEqual(prompt.includes('广告法：不得使用绝对化用语。'), true)
    strictEqual(prompt.includes('【建议项】'), true)
    strictEqual(prompt.includes('信息完整性：建议补充安全提示。'), true)
    strictEqual(prompt.includes('这段内容不应发送。'), false)
  })

  it('appends custom instructions after the structured rules', () => {
    const prompt = buildAuditPrompt(rules, '额外检查儿童适用年龄。')

    strictEqual(prompt.includes('【自定义补充要求】\n额外检查儿童适用年龄。'), true)
  })
})
