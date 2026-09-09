import { useState } from 'react'
import { Download, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import type { AuditRule } from './auditRules'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { Card } from './components/ui/card'
import { Switch } from './components/ui/switch'
import { RuleFormDialog } from './components/rules/rule-form-dialog'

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
  const [editing, setEditing] = useState<AuditRule | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const updateRule = (id: string, patch: Partial<AuditRule>) => {
    onChange(rules.map(rule => rule.id === id ? { ...rule, ...patch } : rule))
  }

  const addRule = () => {
    setEditing({
      id: nextRuleId(),
      name: '',
      severity: 'required',
      instruction: '',
      enabled: true,
      builtin: false,
    })
    setDialogOpen(true)
  }

  const saveRule = (rule: AuditRule) => onChange(rules.some(item => item.id === rule.id) ? rules.map(item => item.id === rule.id ? rule : item) : [...rules, rule])

  return (
    <div className="space-y-4">
      <Card><div className="flex flex-wrap items-center justify-between gap-3 p-4"><div><h2 className="font-semibold">规则列表</h2><p className="mt-1 text-xs text-slate-500">已启用 {rules.filter(rule => rule.enabled).length} / {rules.length} 条规则</p></div><div className="flex gap-2"><label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"><Upload className="size-4" aria-hidden="true" />导入
            <input className="sr-only"
              type="file"
              accept=".json,application/json"
              onChange={event => {
                const file = event.target.files?.[0]
                if (file) onImport(file)
                event.target.value = ''
              }}
            />
          </label><Button variant="secondary" onClick={onExport}><Download className="size-4" aria-hidden="true" />导出</Button><Button onClick={addRule}><Plus className="size-4" aria-hidden="true" />新建规则</Button></div></div></Card>
      <div className="grid gap-3">
        {rules.map(rule => (
          <Card className={rule.enabled ? '' : 'bg-slate-50 opacity-70'} key={rule.id}><div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 p-4"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-medium text-slate-900">{rule.name || '未命名规则'}</h3><Badge className={rule.severity === 'required' ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-700'}>{rule.severity === 'required' ? '必查项' : '建议项'}</Badge>{rule.builtin && <Badge>内置</Badge>}<span className="text-xs text-slate-500">{rule.enabled ? '已启用' : '已停用'}</span></div><p className="mt-2 text-sm leading-6 text-slate-600">{rule.instruction}</p></div><div className="flex items-start gap-2"><Switch checked={rule.enabled} onCheckedChange={enabled => updateRule(rule.id, { enabled })} aria-label={`${rule.name}启用状态`} />{rule.builtin && !allowBuiltinEditing ? null : <Button variant="ghost" size="icon" aria-label={`编辑规则 ${rule.name}`} onClick={() => { setEditing(rule); setDialogOpen(true) }}><Pencil className="size-4" aria-hidden="true" /></Button>}{!rule.builtin && <button type="button" aria-label={`删除规则 ${rule.name}`} className="inline-flex size-9 items-center justify-center rounded-md text-red-600 hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500" onClick={() => onChange(rules.filter(item => item.id !== rule.id))}><Trash2 className="size-4" aria-hidden="true" /></button>}</div></div></Card>
        ))}
      </div>
      <RuleFormDialog rule={editing} open={dialogOpen} onOpenChange={setDialogOpen} onSave={saveRule} />
    </div>
  )
}

export default RuleEditor
