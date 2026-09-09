import { useEffect, useState } from 'react'
import type { AuditFeedback, AuditFeedbackErrorType, AuditFeedbackInput } from '@/auditFeedback'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

const errorTypes: Array<{ value: AuditFeedbackErrorType; label: string }> = [
  { value: 'missed_detection', label: '漏检' },
  { value: 'false_positive', label: '误报' },
  { value: 'suggestion_quality', label: '建议不准确' },
  { value: 'other', label: '其他' },
]

interface AuditFeedbackCardProps {
  feedback?: AuditFeedback | null
  onSave: (input: AuditFeedbackInput) => Promise<void>
}

export function AuditFeedbackCard({ feedback, onSave }: AuditFeedbackCardProps) {
  const [isCorrect, setIsCorrect] = useState<boolean | null>(feedback?.isCorrect ?? null)
  const [errorType, setErrorType] = useState<AuditFeedbackErrorType | null>(feedback?.errorType ?? null)
  const [comment, setComment] = useState(feedback?.comment ?? '')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    setIsCorrect(feedback?.isCorrect ?? null)
    setErrorType(feedback?.errorType ?? null)
    setComment(feedback?.comment ?? '')
  }, [feedback])

  const save = async () => {
    if (isCorrect === null || (!isCorrect && !errorType)) return
    setSaving(true)
    setMessage('')
    try {
      await onSave({ isCorrect, errorType: isCorrect ? null : errorType, comment })
      setMessage('已记录')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '反馈保存失败，请重试。')
    } finally {
      setSaving(false)
    }
  }

  const choiceClass = (selected: boolean) => cn(
    'rounded-md border px-3 py-2 text-sm font-medium transition-colors',
    selected ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
  )

  return <Card>
    <CardHeader><CardTitle>人工反馈</CardTitle><p className="text-sm text-slate-500">AI 结果是否正确？</p></CardHeader>
    <CardContent className="space-y-4">
      <div className="flex gap-2" role="group" aria-label="AI 结果是否正确">
        <button type="button" className={choiceClass(isCorrect === true)} aria-pressed={isCorrect === true} onClick={() => { setIsCorrect(true); setErrorType(null) }}>正确</button>
        <button type="button" className={choiceClass(isCorrect === false)} aria-pressed={isCorrect === false} onClick={() => setIsCorrect(false)}>错误</button>
      </div>
      {isCorrect === false && <fieldset><legend className="mb-2 text-sm font-medium text-slate-700">错误类型</legend><div className="flex flex-wrap gap-2">{errorTypes.map(option => <button key={option.value} type="button" className={choiceClass(errorType === option.value)} aria-pressed={errorType === option.value} onClick={() => setErrorType(option.value)}>{option.label}</button>)}</div></fieldset>}
      <label className="block"><span className="mb-2 block text-sm font-medium text-slate-700">人工备注</span><Textarea value={comment} maxLength={2000} onChange={event => setComment(event.target.value)} placeholder="记录漏检内容、误报原因或建议质量问题" /></label>
      <div className="flex items-center gap-3"><Button onClick={() => void save()} disabled={saving || isCorrect === null || (isCorrect === false && !errorType)}>{saving ? '保存中…' : '保存反馈'}</Button><span className="text-sm text-slate-500" role="status">{message}</span></div>
    </CardContent>
  </Card>
}
