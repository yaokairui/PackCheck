import { match, strictEqual } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const ruleEditorSource = await readFile(new URL('./RuleEditor.tsx', import.meta.url), 'utf8')
const settingsSource = await readFile(new URL('./Settings.tsx', import.meta.url), 'utf8')

test('RuleEditor keeps builtin rules read-only by default and gates editing explicitly', () => {
  match(ruleEditorSource, /allowBuiltinEditing\?: boolean/)
  match(ruleEditorSource, /allowBuiltinEditing = false/)
  match(ruleEditorSource, /rule\.builtin && !allowBuiltinEditing/)
  match(ruleEditorSource, /!rule\.builtin && <button/)
})

test('Settings enables builtin editing only in server mode and protects failed loads', () => {
  match(settingsSource, /allowBuiltinEditing=\{serverMode\}/)
  match(settingsSource, /serverMode && !serverRulesLoaded/)
  match(settingsSource, /共享规则加载失败，请刷新后重试；未加载成功前不能保存/)
  strictEqual(settingsSource.includes('localStorage.setItem'), false)
})
