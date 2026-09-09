import { Lightbulb, ShieldAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

interface ViolationCardProps {
  type: string
  text: string
  issue?: string
  suggestion: string
}

export function ViolationCard({ type, text, issue, suggestion }: ViolationCardProps) {
  const destructive = type.includes('必须')
  const warning = type.includes('建议')
  const Icon = warning ? Lightbulb : ShieldAlert
  const tone = destructive
    ? 'border-red-200 bg-red-50 text-red-700'
    : warning
      ? 'border-amber-200 bg-amber-50 text-amber-700'
      : 'border-slate-200 bg-slate-50 text-slate-700'

  return <Card>
    <CardHeader className="pb-3">
      <div className="flex items-center gap-2">
        <Icon className={warning ? 'size-4 text-amber-600' : 'size-4 text-red-600'} aria-hidden="true" />
        <Badge className={tone}>{type}</Badge>
      </div>
      <CardTitle className="text-sm">{text}</CardTitle>
    </CardHeader>
    <CardContent className="space-y-3 text-sm">
      {issue && <div><div className="font-medium text-slate-500">问题</div><p className="mt-1 leading-6 text-slate-800">{issue}</p></div>}
      <div className={warning ? 'rounded-md bg-amber-50 p-3' : 'rounded-md bg-slate-50 p-3'}>
        <div className="font-medium text-slate-500">建议</div>
        <p className="mt-1 leading-6 text-slate-800">{suggestion}</p>
      </div>
    </CardContent>
  </Card>
}
