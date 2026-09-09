export interface AiConnectionConfig {
  baseUrl: string
  apiKey: string
  model: string
}

export interface AiConfigValidationResult {
  valid: boolean
  value: AiConnectionConfig
  errors: Partial<Record<keyof AiConnectionConfig, string>>
}

function providerUsesSkKeys(baseUrl: string): boolean {
  try {
    const hostname = new URL(baseUrl).hostname.toLowerCase()
    return hostname === 'api.openai.com' || hostname === 'api.deepseek.com'
  } catch {
    return false
  }
}

export function validateAiConfig(config: AiConnectionConfig): AiConfigValidationResult {
  const value = {
    baseUrl: config.baseUrl.trim(),
    apiKey: config.apiKey.trim(),
    model: config.model.trim(),
  }
  const errors: AiConfigValidationResult['errors'] = {}

  if (!value.apiKey) errors.apiKey = '请输入 API Key'
  else if (value.apiKey.length < 20 || value.apiKey.length > 256) errors.apiKey = 'API Key 长度异常，请检查是否完整'
  else if (providerUsesSkKeys(value.baseUrl) && !value.apiKey.startsWith('sk-')) errors.apiKey = '当前服务的 API Key 应以 sk- 开头'

  if (!value.baseUrl) errors.baseUrl = '请输入 API Base URL'
  else {
    try { new URL(value.baseUrl) } catch { errors.baseUrl = '请输入有效的 API Base URL' }
  }
  if (!value.model) errors.model = '请输入模型名称'

  return { valid: Object.keys(errors).length === 0, value, errors }
}
