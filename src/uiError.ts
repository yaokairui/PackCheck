export function friendlyUiError(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback
  if (/failed to fetch|networkerror|network request failed/i.test(error.message)) {
    return 'PackCheck 服务器暂时无法连接，请检查公司网络或联系管理员。'
  }
  return error.message.trim() || fallback
}

export interface AuditErrorDescription {
  title: string
  message: string
}

export function describeAuditError(error?: string): AuditErrorDescription {
  const value = error?.trim() ?? ''
  if (/vision_model_required|does not support image|不支持.*(?:图片|视觉)/i.test(value)) {
    return { title: '当前模型不支持图片审核', message: '请在 AI 设置中选择支持视觉输入的模型后重试。' }
  }
  if (/authentication_error|\b401\b|\b403\b|unauthorized|invalid.*(?:api.?key|key)|鉴权|认证/i.test(value)) {
    return { title: 'API Key 无效', message: '当前 API Key 未通过认证，请在设置中检查后重试。' }
  }
  if (/quota_error|\b402\b|\b429\b|quota|billing|余额|额度/i.test(value)) {
    return { title: 'AI 服务额度不足', message: '当前账号额度或计费状态不可用，请检查服务商账户。' }
  }
  if (/timeout_error|timed?\s*out|timeout|\b408\b|\b504\b|超时/i.test(value)) {
    return { title: '审核请求超时', message: 'AI 服务响应时间过长，请稍后重试。' }
  }
  if (/output_truncated|finish_reason.*length|截断/i.test(value)) {
    return { title: '审核结果被截断', message: 'AI 服务未能完整返回审核结果，请重新审核该文件。' }
  }
  if (/empty_response|\bempty\b|内容为空|返回内容为空/i.test(value)) {
    return { title: '未获取到审核结果', message: '本次审核没有返回可用内容，请重试该文件。' }
  }
  if (/parse_error|malformed|parse|invalid.*response|模型|解析|格式异常/i.test(value)) {
    return { title: '审核结果无法解析', message: '已收到审核结果，但内容格式不完整。请重试；如果持续出现，请联系管理员。' }
  }
  if (/request_error|request failed|failed to fetch|network|API 调用失败|无法连接|请求失败/i.test(value)) {
    return { title: '审核服务请求失败', message: '未能完成本次审核。请检查网络后重试，或联系管理员。' }
  }
  return { title: '审核未完成', message: '本次审核未能完成，请重试该文件。' }
}
