import type { AuditRule, RuleSeverity } from './auditRules'

interface RuleEditorProps {
  rules: AuditRule[]
  onChange: (rules: AuditRule[]) => void
  onExport: () => void
  onImport: (file: File) => void
  allowBuiltinEditing?: boolean
}

function nextRuleId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `custom-${Date.now()}`
}

function RuleEditor({ rules, onChange, onExport, onImport, allowBuiltinEditing = false }: RuleEditorProps) {
  const updateRule = (id: string, patch: Partial<AuditRule>) => {
    onChange(rules.map(rule => rule.id === id ? { ...rule, ...patch } : rule))
  }

  const addRule = () => {
    onChange([...rules, {
      id: nextRuleId(),
      name: '',
      severity: 'required',
      instruction: '',
      enabled: true,
      builtin: false,
    }])
  }

  return (
    <div className="rule-editor">
      <div className="rule-editor-heading">
        <div>
          <h3>审核规则库</h3>
          <p>启用的规则会自动组合到审核 Prompt 中。</p>
        </div>
        <div className="rule-editor-actions">
          <label className="rule-transfer-btn">
            导入 JSON
            <input
              type="file"
              accept=".json,application/json"
              onChange={event => {
                const file = event.target.files?.[0]
                if (file) onImport(file)
                event.target.value = ''
              }}
            />
          </label>
          <button type="button" className="rule-transfer-btn" onClick={onExport}>导出 JSON</button>
          <button type="button" className="add-rule-btn" onClick={addRule}>＋ 添加规则</button>
        </div>
      </div>

      <div className="rule-list">
        {rules.map(rule => (
          <div className={`rule-card ${rule.enabled ? '' : 'disabled'}`} key={rule.id}>
            <div className="rule-card-header">
              <label className="rule-toggle">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={event => updateRule(rule.id, { enabled: event.target.checked })}
                />
                <span>{rule.enabled ? '已启用' : '已停用'}</span>
              </label>
              {rule.builtin && !allowBuiltinEditing ? (
                <span className={`severity-badge ${rule.severity}`}>
                  {rule.severity === 'required' ? '必查项' : '建议项'}
                </span>
              ) : (
                <select
                  aria-label={`${rule.name || '新规则'}的级别`}
                  value={rule.severity}
                  onChange={event => updateRule(rule.id, { severity: event.target.value as RuleSeverity })}
                >
                  <option value="required">必查项</option>
                  <option value="suggestion">建议项</option>
                </select>
              )}
            </div>

            {rule.builtin && !allowBuiltinEditing ? (
              <>
                <strong>{rule.name}</strong>
                <p>{rule.instruction}</p>
              </>
            ) : (
              <div className="custom-rule-fields">
                <input
                  aria-label="规则名称"
                  value={rule.name}
                  onChange={event => updateRule(rule.id, { name: event.target.value })}
                  placeholder="规则名称，例如：食品过敏原"
                />
                <textarea
                  aria-label="规则内容"
                  value={rule.instruction}
                  onChange={event => updateRule(rule.id, { instruction: event.target.value })}
                  placeholder="描述需要检查的内容"
                  rows={3}
                />
                {!rule.builtin && <button
                  type="button"
                  className="delete-rule-btn"
                  onClick={() => onChange(rules.filter(item => item.id !== rule.id))}
                >
                  删除自定义规则
                </button>}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

export default RuleEditor
