import { deepStrictEqual, strictEqual, throws } from 'node:assert'
import { describe, it } from 'node:test'
import type { APIConfig } from './apiConfig.ts'
import { parseRuleTemplate, serializeRuleTemplate } from './ruleTransfer.ts'

const config: APIConfig = {
  baseUrl: 'https://private.example/v1',
  apiKey: 'top-secret-key',
  model: 'private-model',
  rules: [{
    id: 'allergen',
    name: '食品过敏原',
    severity: 'required',
    instruction: '检查过敏原名称是否完整标注。',
    enabled: true,
    builtin: false,
  }],
  customInstructions: '额外检查儿童适用年龄。',
}

describe('rule template transfer', () => {
  it('exports only rule data and never includes API connection secrets', () => {
    const serialized = serializeRuleTemplate(config)
    const exported = JSON.parse(serialized)

    deepStrictEqual(Object.keys(exported).sort(), ['customInstructions', 'rules', 'schemaVersion'])
    strictEqual(serialized.includes('top-secret-key'), false)
    strictEqual(serialized.includes('private.example'), false)
    strictEqual(serialized.includes('private-model'), false)
  })

  it('round-trips rules and custom instructions', () => {
    const imported = parseRuleTemplate(serializeRuleTemplate(config))

    deepStrictEqual(imported.rules, config.rules)
    strictEqual(imported.customInstructions, '额外检查儿童适用年龄。')
  })

  it('rejects unsupported template versions', () => {
    throws(
      () => parseRuleTemplate('{"schemaVersion":2,"rules":[],"customInstructions":""}'),
      /版本不受支持/,
    )
  })

  it('rejects incomplete rules instead of silently dropping them', () => {
    throws(
      () => parseRuleTemplate('{"schemaVersion":1,"rules":[{"id":"bad"}],"customInstructions":""}'),
      /第 1 条规则格式无效/,
    )
  })

  it('rejects duplicate rule IDs', () => {
    const duplicate = {
      schemaVersion: 1,
      customInstructions: '',
      rules: [config.rules[0], config.rules[0]],
    }

    throws(() => parseRuleTemplate(JSON.stringify(duplicate)), /规则 ID 重复/)
  })
})
