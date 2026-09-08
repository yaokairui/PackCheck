import { useState } from 'react'
import './Settings.css'
import { DEFAULT_API_CONFIG, type APIConfig } from './apiConfig'
import RuleEditor from './RuleEditor'
import { parseRuleTemplate, serializeRuleTemplate } from './ruleTransfer'

interface SettingsProps {
  onClose: () => void
  onSave: (config: APIConfig) => void
  currentConfig: APIConfig
}

function Settings({ onClose, onSave, currentConfig }: SettingsProps) {
  const [config, setConfig] = useState<APIConfig>(currentConfig)
  const [transferStatus, setTransferStatus] = useState<{
    kind: 'success' | 'error'
    message: string
  } | null>(null)

  const handleSave = () => {
    onSave(config)
    onClose()
  }

  const handleReset = () => {
    setConfig({
      ...DEFAULT_API_CONFIG,
      apiKey: config.apiKey,
      rules: DEFAULT_API_CONFIG.rules.map(rule => ({ ...rule })),
    })
    setTransferStatus(null)
  }

  const handleExport = () => {
    const blob = new Blob([serializeRuleTemplate(config)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    const date = new Date().toISOString().slice(0, 10)
    anchor.href = url
    anchor.download = `packcheck-rules-${date}.json`
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
    setTransferStatus({ kind: 'success', message: '规则模板已导出，文件不包含 API Key。' })
  }

  const handleImport = async (file: File) => {
    try {
      const template = parseRuleTemplate(await file.text())
      setConfig(current => ({ ...current, ...template }))
      setTransferStatus({
        kind: 'success',
        message: `已导入 ${template.rules.length} 条规则；点击“保存配置”后生效。`,
      })
    } catch (error) {
      setTransferStatus({
        kind: 'error',
        message: error instanceof Error ? error.message : '规则模板导入失败',
      })
    }
  }

  const hasIncompleteCustomRule = config.rules.some(rule => (
    !rule.builtin && (!rule.name.trim() || !rule.instruction.trim())
  ))
  const hasAuditInstructions = config.rules.some(rule => rule.enabled) || Boolean(config.customInstructions.trim())

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-panel" onClick={e => e.stopPropagation()}>
        <div className="settings-header">
          <h2>API 设置</h2>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>

        <div className="settings-body">
          <div className="form-group">
            <label htmlFor="baseUrl">
              API Base URL
              <span className="label-tip">（OpenAI 兼容格式）</span>
            </label>
            <input
              id="baseUrl"
              type="text"
              value={config.baseUrl}
              onChange={e => setConfig({ ...config, baseUrl: e.target.value })}
              placeholder="https://api.deepseek.com/v1"
            />
            <small className="help-text">
              推荐使用 DeepSeek（成本低、效果好）
            </small>
          </div>

          <div className="form-group">
            <label htmlFor="apiKey">
              API Key
              <span className="label-required">*</span>
            </label>
            <input
              id="apiKey"
              type="password"
              value={config.apiKey}
              onChange={e => setConfig({ ...config, apiKey: e.target.value })}
              placeholder="sk-..."
            />
            <small className="help-text">
              <a href="https://platform.deepseek.com/" target="_blank" rel="noopener noreferrer">
                获取 DeepSeek API Key
              </a>
            </small>
          </div>

          <RuleEditor
            rules={config.rules}
            onChange={rules => setConfig({ ...config, rules })}
            onExport={handleExport}
            onImport={handleImport}
          />

          {transferStatus && (
            <div className={`rule-transfer-status ${transferStatus.kind}`} role="status">
              {transferStatus.message}
            </div>
          )}

          <div className="form-group custom-instructions">
            <label htmlFor="customInstructions">自定义补充要求</label>
            <textarea
              id="customInstructions"
              value={config.customInstructions}
              onChange={event => setConfig({ ...config, customInstructions: event.target.value })}
              rows={5}
              placeholder="例如：额外检查儿童适用年龄和食品过敏原标识"
            />
            <small className="help-text">
              可选。旧版本保存的自定义 Prompt 会自动迁移到这里。
            </small>
          </div>

          <div className="form-group">
            <label htmlFor="model">
              模型名称
              <span className="label-tip">（支持视觉能力）</span>
            </label>
            <input
              id="model"
              type="text"
              value={config.model}
              onChange={e => setConfig({ ...config, model: e.target.value })}
              placeholder="deepseek-v4-flash-vision-exp"
            />
            <small className="help-text">
              其他兼容模型：gpt-4o、claude-3-5-sonnet 等
            </small>
          </div>

          <div className="settings-tips">
            <h4>💡 配置说明</h4>
            <ul>
              <li><strong>DeepSeek（推荐）：</strong>成本低（¥0.01/次）、国内访问快</li>
              <li><strong>OpenAI：</strong>需修改 Base URL 为 <code>https://api.openai.com/v1</code></li>
              <li><strong>其他供应商：</strong>确保支持 vision 能力的多模态模型</li>
            </ul>
          </div>
        </div>

        <div className="settings-footer">
          <button className="btn-secondary" onClick={handleReset}>
            重置为默认
          </button>
          <div className="footer-actions">
            <button className="btn-cancel" onClick={onClose}>
              取消
            </button>
            <button
              className="btn-primary"
              onClick={handleSave}
              disabled={!config.apiKey.trim() || hasIncompleteCustomRule || !hasAuditInstructions}
            >
              保存配置
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default Settings
