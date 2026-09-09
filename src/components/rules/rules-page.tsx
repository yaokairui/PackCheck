import Settings from '@/Settings'
import type { APIConfig } from '@/apiConfig'

interface RulesPageProps { serverMode: boolean; currentConfig: APIConfig; onSave: (config: APIConfig) => void }

export function RulesPage(props: RulesPageProps) {
  return <div className="space-y-5"><div><h1 id="page-heading" tabIndex={-1} className="text-2xl font-semibold tracking-tight">{props.serverMode ? '共享规则库' : '审核规则'}</h1><p className="mt-1 text-sm text-slate-500">{props.serverMode ? '团队所有审核都会使用这里启用的规则。' : '管理本地审核所使用的检查规则。'}</p></div><Settings currentConfig={props.currentConfig} onSave={props.onSave} onClose={() => undefined} serverMode={props.serverMode} embedded rulesOnly /></div>
}
