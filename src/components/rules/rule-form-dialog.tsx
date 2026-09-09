import { useEffect, useState } from 'react'
import type { AuditRule, RuleSeverity } from '@/auditRules'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

interface RuleFormDialogProps { rule: AuditRule | null; open: boolean; onOpenChange: (open: boolean) => void; onSave: (rule: AuditRule) => void }

export function RuleFormDialog({ rule, open, onOpenChange, onSave }: RuleFormDialogProps) {
  const [draft, setDraft] = useState<AuditRule | null>(rule)
  useEffect(() => setDraft(rule), [rule, open])
  if (!draft) return null
  const valid = Boolean(draft.name.trim() && draft.instruction.trim())
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent><DialogTitle className="text-lg font-semibold">{draft.name ? '编辑规则' : '新建规则'}</DialogTitle><DialogDescription className="mt-1 text-sm text-slate-500">规则将用于组合包装审核要求。</DialogDescription><div className="mt-5 space-y-4"><label className="block text-sm font-medium text-slate-700">规则名称<Input aria-label="规则名称" className="mt-1.5" value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} placeholder="例如：食品过敏原" /></label><label className="block text-sm font-medium text-slate-700">规则内容<Textarea aria-label="规则内容" className="mt-1.5" value={draft.instruction} onChange={event => setDraft({ ...draft, instruction: event.target.value })} placeholder="描述需要检查的内容" /></label><label className="block text-sm font-medium text-slate-700">级别<select className="mt-1.5 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" value={draft.severity} onChange={event => setDraft({ ...draft, severity: event.target.value as RuleSeverity })}><option value="required">必查项</option><option value="suggestion">建议项</option></select></label><div className="flex items-center justify-between rounded-lg border border-slate-200 p-3"><div><div className="text-sm font-medium">启用规则</div><div className="text-xs text-slate-500">关闭后审核时不会使用此规则</div></div><Switch checked={draft.enabled} onCheckedChange={enabled => setDraft({ ...draft, enabled })} aria-label="启用规则" /></div></div><div className="mt-6 flex justify-end gap-2"><Button variant="secondary" onClick={() => onOpenChange(false)}>取消</Button><Button disabled={!valid} onClick={() => { onSave({ ...draft, name: draft.name.trim(), instruction: draft.instruction.trim() }); onOpenChange(false) }}>保存规则</Button></div></DialogContent></Dialog>
}
