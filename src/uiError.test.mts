import { strictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import { describeAuditError, friendlyUiError } from './uiError.ts'

test('turns browser network failures into an actionable PackCheck message', () => {
  strictEqual(friendlyUiError(new TypeError('Failed to fetch'), '加载失败'), 'PackCheck 服务器暂时无法连接，请检查公司网络或联系管理员。')
})

test('classifies empty, request, and model failures without exposing provider language', () => {
  strictEqual(describeAuditError('API 返回内容为空').title, '未获取到审核结果')
  strictEqual(describeAuditError('API 调用失败 (500): internal server error').title, '审核服务请求失败')
  strictEqual(describeAuditError('AI provider response was malformed').title, '审核结果无法解析')
  strictEqual(describeAuditError('AI provider response was malformed').message.includes('provider'), false)
})

test('classifies authentication, quota, timeout, empty, and parse failures separately', () => {
  strictEqual(describeAuditError('AI provider request failed (401)').title, 'API Key 无效')
  strictEqual(describeAuditError('API 调用失败 (429)').title, 'AI 服务额度不足')
  strictEqual(describeAuditError('AbortError: request timed out').title, '审核请求超时')
  strictEqual(describeAuditError('API 返回内容为空').title, '未获取到审核结果')
  strictEqual(describeAuditError('AI provider response was malformed').title, '审核结果无法解析')
  strictEqual(describeAuditError('empty_response').title, '未获取到审核结果')
  strictEqual(describeAuditError('output_truncated').title, '审核结果被截断')
  strictEqual(describeAuditError('parse_error').title, '审核结果无法解析')
  strictEqual(describeAuditError('request_error').title, '审核服务请求失败')
  strictEqual(describeAuditError('vision_model_required').title, '当前模型不支持图片审核')
})

test('preserves specific domain errors and falls back for unknown values', () => {
  strictEqual(friendlyUiError(new Error('规则已被其他人修改'), '加载失败'), '规则已被其他人修改')
  strictEqual(friendlyUiError(null, '加载失败'), '加载失败')
})
