import { useState } from 'react'
import './Settings.css'
import { DEFAULT_API_CONFIG, type APIConfig } from './apiConfig'

interface SettingsProps {
  onClose: () => void
  onSave: (config: APIConfig) => void
  currentConfig: APIConfig
}

function Settings({ onClose, onSave, currentConfig }: SettingsProps) {
  const [config, setConfig] = useState<APIConfig>(currentConfig)

  const handleSave = () => {
    onSave(config)
    onClose()
  }

  const handleReset = () => {
    setConfig({ ...DEFAULT_API_CONFIG, apiKey: config.apiKey })
  }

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
            <label htmlFor="prompt">
              审核 Prompt
              <span className="label-required">*</span>
            </label>
            <textarea
              id="prompt"
              value={config.prompt}
              onChange={e => setConfig({ ...config, prompt: e.target.value })}
              rows={14}
              placeholder="输入审核角色、规则和返回格式"
            />
            <small className="help-text">
              可按品类补充规则；请保留 JSON 返回结构，便于整理审核结果。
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
              disabled={!config.apiKey.trim() || !config.prompt.trim()}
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
