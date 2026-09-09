import { useEffect, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import './Settings.css'
import { DEFAULT_API_CONFIG, type APIConfig } from './apiConfig'
import RuleEditor from './RuleEditor'
import { parseRuleTemplate, serializeRuleTemplate } from './ruleTransfer'
import {
  createServerRule,
  fetchServerRules,
  SharedRuleApiError,
  updateServerRule,
  type ServerRule,
} from './serverAuditGateway'
import { friendlyUiError } from './uiError'
import { validateAiConfig } from './aiConfigValidation'
import { testConfiguredAiConnection, type AiConnectionError } from './aiConnection'

interface SettingsProps {
  onClose: () => void
  onSave: (config: APIConfig) => void
  currentConfig: APIConfig
  serverMode?: boolean
  embedded?: boolean
  rulesOnly?: boolean
}

function Settings({ onClose, onSave, currentConfig, serverMode = false, embedded = false, rulesOnly = false }: SettingsProps) {
  const [config, setConfig] = useState<APIConfig>(currentConfig)
  const [serverRules, setServerRules] = useState<ServerRule[]>([])
  const [serverRulesLoading, setServerRulesLoading] = useState(serverMode)
  const [serverRulesSaving, setServerRulesSaving] = useState(false)
  const [serverRulesLoaded, setServerRulesLoaded] = useState(!serverMode)
  const [transferStatus, setTransferStatus] = useState<{
    kind: 'success' | 'error'
    message: string
  } | null>(null)
  const [showApiKey, setShowApiKey] = useState(false)
  const [apiKeyError, setApiKeyError] = useState<string | null>(null)
  const [connectionTesting, setConnectionTesting] = useState(false)
  const [connectionStatus, setConnectionStatus] = useState<{ kind: 'success' | 'error'; message: string } | null>(null)

  useEffect(() => {
    if (!serverMode) return
    let active = true
    setServerRulesLoading(true)
    fetchServerRules()
      .then(rules => {
        if (!active) return
        setServerRules(rules)
        setConfig(current => ({ ...current, rules }))
        setServerRulesLoaded(true)
      })
      .catch(error => {
        if (!active) return
        setTransferStatus({
          kind: 'error',
          message: friendlyUiError(error, '共享规则加载失败'),
        })
      })
      .finally(() => {
        if (active) setServerRulesLoading(false)
      })
    return () => { active = false }
  }, [serverMode])

  const handleSave = async () => {
    if (serverMode) {
      if (serverRulesLoading) return
      if (!serverRulesLoaded) {
        setTransferStatus({ kind: 'error', message: '共享规则加载失败，请刷新后重试；未加载成功前不能保存。' })
        return
      }
      setServerRulesSaving(true)
      setTransferStatus(null)
      try {
        const originalById = new Map(serverRules.map(rule => [rule.id, rule]))
        const currentById = new Map(config.rules.map(rule => [rule.id, rule]))

        for (const rule of config.rules) {
          const original = originalById.get(rule.id)
          if (!original) {
            const created = await createServerRule({
              name: rule.name.trim(),
              instruction: rule.instruction.trim(),
              severity: rule.severity,
              enabled: rule.enabled,
            })
            currentById.set(created.id, created)
            continue
          }

          const changed = rule.name !== original.name ||
            rule.instruction !== original.instruction ||
            rule.severity !== original.severity ||
            rule.enabled !== original.enabled
          if (changed) {
            await updateServerRule(original.id, {
              version: original.version,
              name: rule.name.trim(),
              instruction: rule.instruction.trim(),
              severity: rule.severity,
              enabled: rule.enabled,
            })
          }
        }

        // RuleEditor uses removal for custom rules. The shared API deliberately has
        // no physical delete, so preserve the record and disable it instead.
        for (const original of serverRules) {
          if (!currentById.has(original.id) && original.enabled) {
            await updateServerRule(original.id, { version: original.version, enabled: false })
          }
        }

        const refreshed = await fetchServerRules()
        setServerRules(refreshed)
        setConfig(current => ({ ...current, rules: refreshed }))
        setTransferStatus({ kind: 'success', message: '共享规则已保存，其他同事刷新后即可使用最新规则。' })
      } catch (error) {
        if (error instanceof SharedRuleApiError && error.status === 409) {
          setTransferStatus({ kind: 'error', message: '规则已被其他人修改，请刷新后重试' })
        } else {
          setTransferStatus({
            kind: 'error',
            message: friendlyUiError(error, '共享规则保存失败'),
          })
        }
      } finally {
        setServerRulesSaving(false)
      }
      return
    }

    const validation = validateAiConfig(config)
    if (!validation.valid) {
      setApiKeyError(validation.errors.apiKey ?? null)
      setConnectionStatus({ kind: 'error', message: validation.errors.apiKey || validation.errors.baseUrl || validation.errors.model || '请检查 AI 配置。' })
      return
    }
    onSave({ ...config, ...validation.value })
    onClose()
  }

  const handleTestConnection = async () => {
    const validation = validateAiConfig(config)
    setApiKeyError(validation.errors.apiKey ?? null)
    if (!validation.valid) {
      setConnectionStatus({ kind: 'error', message: validation.errors.apiKey || validation.errors.baseUrl || validation.errors.model || '请检查 AI 配置。' })
      return
    }
    setConnectionTesting(true)
    setConnectionStatus(null)
    const result = await testConfiguredAiConnection(validation.value)
    setConnectionTesting(false)
    if (result.success) {
      setConfig(current => ({ ...current, ...validation.value }))
      setConnectionStatus({ kind: 'success', message: '连接成功，API Key 有效且 AI 服务可访问。' })
      return
    }
    const messages: Record<AiConnectionError, string> = {
      authentication_error: 'API Key 未通过认证，请检查后重试。',
      quota_error: 'API Key 有效，但账号额度或计费状态不可用。',
      timeout_error: 'AI 服务响应超时，请稍后重试。',
      empty_response: 'AI 服务已连接，但未返回有效内容。',
      parse_error: 'AI 服务返回了无法识别的内容。',
      request_error: '无法连接 AI 服务，请检查 Base URL 和网络。',
    }
    setConnectionStatus({ kind: 'error', message: messages[result.error] })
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
  const aiConfigValid = validateAiConfig(config).valid

  return (
    <div className={embedded ? 'settings-embedded' : 'settings-overlay'} onClick={embedded ? undefined : onClose}>
      <div className={embedded ? 'settings-panel embedded' : 'settings-panel'} onClick={e => e.stopPropagation()}>
        {!embedded && <div className="settings-header">
          <h2>{serverMode ? '共享规则库' : 'API 设置'}</h2>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>}

        <div className="settings-body">
          {!serverMode && !rulesOnly && <div className="form-group">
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
          </div>}

          {!serverMode && !rulesOnly && <div className="form-group">
            <label htmlFor="apiKey">
              API Key
              <span className="label-required">*</span>
            </label>
            <div className="api-key-field">
              <input
                id="apiKey"
                type={showApiKey ? 'text' : 'password'}
                value={config.apiKey}
                onChange={e => { setConfig({ ...config, apiKey: e.target.value }); setApiKeyError(null); setConnectionStatus(null) }}
                onBlur={() => setApiKeyError(validateAiConfig(config).errors.apiKey ?? null)}
                placeholder="sk-..."
                aria-invalid={Boolean(apiKeyError)}
                aria-describedby={apiKeyError ? 'apiKey-error' : undefined}
              />
              <button type="button" className="api-key-toggle" onClick={() => setShowApiKey(value => !value)} aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}>
                {showApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {apiKeyError && <small id="apiKey-error" className="field-error">{apiKeyError}</small>}
            <small className="help-text">
              <a href="https://platform.deepseek.com/" target="_blank" rel="noopener noreferrer">
                获取 DeepSeek API Key
              </a>
            </small>
            <div className="connection-test-row">
              <button type="button" className="btn-secondary" disabled={connectionTesting} onClick={() => { void handleTestConnection() }}>
                {connectionTesting ? '测试中...' : '测试连接'}
              </button>
              {connectionStatus && <span className={`connection-status ${connectionStatus.kind}`} role="status">{connectionStatus.message}</span>}
            </div>
          </div>}

          {serverMode && (
            <div className="rule-transfer-status success">
              当前使用公司共享规则库。规则保存在服务器 PostgreSQL 中，修改后其他同事刷新即可看到。
            </div>
          )}

          <RuleEditor
            rules={config.rules}
            onChange={rules => setConfig({ ...config, rules })}
            onExport={handleExport}
            onImport={handleImport}
            allowBuiltinEditing={serverMode}
          />

          {transferStatus && (
            <div className={`rule-transfer-status ${transferStatus.kind}`} role="status">
              {transferStatus.message}
            </div>
          )}

          {!serverMode && !rulesOnly && <div className="form-group custom-instructions">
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
          </div>}

          {!serverMode && !rulesOnly && <div className="form-group">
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
          </div>}

          {!serverMode && !rulesOnly && <div className="settings-tips">
            <h4>配置说明</h4>
            <ul>
              <li><strong>DeepSeek（推荐）：</strong>成本低（¥0.01/次）、国内访问快</li>
              <li><strong>OpenAI：</strong>需修改 Base URL 为 <code>https://api.openai.com/v1</code></li>
              <li><strong>其他供应商：</strong>确保支持 vision 能力的多模态模型</li>
            </ul>
          </div>}
        </div>

        <div className="settings-footer">
          {!serverMode && !rulesOnly && <button className="btn-secondary" onClick={handleReset}>
            重置为默认
          </button>}
          <div className="footer-actions">
            {!embedded && <button className="btn-cancel" onClick={onClose}>
              取消
            </button>}
            <button
              className="btn-primary"
              onClick={() => { void handleSave() }}
              disabled={serverRulesLoading || serverRulesSaving || (serverMode && !serverRulesLoaded) || (!serverMode && (!aiConfigValid || !hasAuditInstructions)) || hasIncompleteCustomRule}
            >
              {serverRulesSaving ? '保存中...' : serverMode ? '保存共享规则' : rulesOnly ? '保存审核规则' : '保存配置'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default Settings
