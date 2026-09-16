import { doesNotMatch, match, strictEqual } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

async function source(path: string): Promise<string> {
  return readFile(new URL(path, import.meta.url), 'utf8').catch(() => '')
}

test('application shell exposes labelled desktop navigation for each available page', async () => {
  const text = await source('./components/app-shell.tsx')
  match(text, /aria-label="主导航"/)
  match(text, /审核工作台/)
  match(text, /审核历史/)
  match(text, /共享规则/)
  match(text, /aria-current/)
})

test('audit workbench keeps upload, queue states, and result actions understandable without icons', async () => {
  const workbench = await source('./components/audit/audit-workbench.tsx')
  const result = await source('./components/audit/AuditResultView.tsx')
  const violation = await source('./components/audit/ViolationCard.tsx')
  match(workbench, /拖拽包装文件到这里/)
  match(workbench, /待审核/)
  match(workbench, /审核中/)
  match(workbench, /已完成/)
  match(workbench, /失败/)
  match(result, /必须修改/)
  match(result, /优化建议/)
  match(result, /复制文本/)
  match(result, /审核通过/)
  match(result, /未发现明显违规内容/)
  match(result, /!result\.fallbackText/)
  match(violation, /includes\('必须'\)/)
  match(violation, /includes\('建议'\)/)
  strictEqual(result.includes('JSON.stringify'), false)
})

test('legacy feedback and export remain available without coupling them to the server task history path', async () => {
  const app = await source('./App.tsx')
  const result = await source('./components/audit/AuditResultView.tsx')
  const feedback = await source('./components/audit/AuditFeedbackCard.tsx')
  const gateway = await source('./serverAuditGateway.ts')
  match(app, /isServerAuditMode/)
  doesNotMatch(app, /saveServerAuditFeedback/)
  match(gateway, /saveServerAuditFeedback/)
  match(result, /AuditFeedbackCard/)
  match(result, /导出 JSON/)
  match(feedback, /AI 结果是否正确/)
  match(feedback, /漏检/)
  match(feedback, /误报/)
  match(feedback, /建议不准确/)
  match(feedback, /人工备注/)
})

test('history uses a semantic table and structured result rather than raw JSON', async () => {
  const page = await source('./components/history/history-page.tsx')
  const detail = await source('./components/history/history-detail.tsx')
  match(page, /<Table/)
  match(page, /文件名/)
  match(page, /审核时间/)
  match(detail, /AuditResultView/)
  strictEqual(detail.includes('JSON.stringify'), false)
})

test('task history refresh clears a stale error before requesting fresh items', async () => {
  const app = await source('./App.tsx')
  match(app, /const refreshTaskHistory = \(\) => \{\s*setHistoryError\(null\)\s*setTaskHistoryLoading\(true\)/)
  match(app, /onRefresh=\{refreshTaskHistory\}/)
})

test('rule library is compact by default and edits through a labelled dialog', async () => {
  const page = await source('./components/rules/rules-page.tsx') + await source('./RuleEditor.tsx')
  const dialog = await source('./components/rules/rule-form-dialog.tsx')
  match(page, /新建规则/)
  match(page, /编辑规则/)
  match(page, /已启用/)
  match(page, /已停用/)
  match(dialog, /aria-label="规则名称"/)
  match(dialog, /aria-label="规则内容"/)
})
