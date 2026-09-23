import { useEffect, useState } from 'react'
import type { ServerTaskHistoryDetail } from '@/serverAuditGateway'
import { parseAuditResult } from '@/auditResult'
import { AuditResultView } from '@/components/audit/AuditResultView'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { taskChannelLabel, taskLifecycleLabel, taskModeLabel, taskReviewLabel } from './task-history-labels'
import { nextImageIndex, shouldHandleImageArrow } from '@/historyImageNavigation'
import { groupHistoryImages, resetHistoryDetailUi, saveHistoryProductName } from '@/historyUiBehavior'

const fields = [['productName', '产品名称'], ['specification', '规格'], ['shelfLife', '保质期'], ['batchCode', '批次'], ['barcodeText', '条码文字']] as const
type ExtractionData = { fields?: Record<string, { status?: string; value?: string }>; fullText?: string; unreadableAreas?: Array<{ location?: string; reason?: string }> }

function extraction(value: unknown): ExtractionData | null {
  if (!value || typeof value !== 'object') return null
  const source = value as ExtractionData
  return source.fields ? source : null
}

function fieldValue(field?: { status?: string; value?: string }): string {
  if (field?.status === 'found') return field.value || '—'
  if (field?.status === 'not_found') return '未发现'
  return '无法确认'
}

function roleLabel(role: string): string { return role === 'reference' ? '审核依据' : '包装图片' }

export function TaskHistoryDetail({ item, loading, error, onOpenChange, onRename }: { item: ServerTaskHistoryDetail | null; loading: boolean; error: string | null; onOpenChange: (open: boolean) => void; onRename?: (name: string | null) => Promise<ServerTaskHistoryDetail> }) {
  const open = Boolean(item) || loading || Boolean(error)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [selected, setSelected] = useState(0)
  const [renameError, setRenameError] = useState<string | null>(null)
  const [imageError, setImageError] = useState(false)
  const [thumbnailErrors, setThumbnailErrors] = useState<Record<string, boolean>>({})
  const images = item?.items.filter(file => file.imageUrl || file.thumbnailUrl) ?? []
  const current = images[selected]
  const groupedImages = groupHistoryImages(images)
  const legacyUnavailable = item?.items.some(file => file.imageAvailable === false && !file.imageUrl && !file.thumbnailUrl) ?? false

  useEffect(() => {
    const reset = resetHistoryDetailUi(item?.productName ?? '')
    setEditing(reset.editing); setName(reset.name); setSaving(reset.saving); setSelected(reset.selected)
    setRenameError(null); setImageError(false); setThumbnailErrors({})
  }, [item?.batchId, open])
  useEffect(() => { setImageError(false) }, [selected])
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (!open || !images.length || !shouldHandleImageArrow(event.target as HTMLElement | null)) return
      if (event.key === 'ArrowLeft') { event.preventDefault(); setSelected(value => nextImageIndex(value, images.length, 'previous')) }
      if (event.key === 'ArrowRight') { event.preventDefault(); setSelected(value => nextImageIndex(value, images.length, 'next')) }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })

  const saveName = async () => {
    if (!onRename) return
    setSaving(true); setRenameError(null)
    try { await saveHistoryProductName(onRename, name); setEditing(false) }
    catch (cause) { setRenameError(cause instanceof Error ? cause.message : '产品名称保存失败') }
    finally { setSaving(false) }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto"><DialogTitle>任务详情</DialogTitle>
    {loading && <p>正在加载任务详情…</p>}{error && <p role="alert">{error}</p>}{item && <>
      <DialogDescription>{item.batchId}</DialogDescription>
      <dl className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
        <div className="flex min-w-0 items-center gap-2 sm:col-span-2"><dt className="shrink-0 text-slate-500">产品名称</dt><dd className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{editing ? <Input value={name} maxLength={200} onChange={event => setName(event.target.value)} aria-label="产品名称" /> : <span className="font-medium text-slate-900">{item.productName || '—'}</span>}{onRename && <Button size="sm" onClick={() => { setName(item.productName ?? ''); setEditing(value => !value); setRenameError(null) }}>{editing ? '取消' : '编辑'}</Button>}{editing && <Button size="sm" onClick={() => void saveName()} disabled={saving}>{saving ? '保存中…' : '保存'}</Button>}{renameError && <span role="alert" className="basis-full text-sm text-red-600">{renameError}</span>}</dd></div>
        <div><dt className="text-slate-500">客户</dt><dd className="font-medium text-slate-900">{item.customerName || '—'}</dd></div><div><dt className="text-slate-500">审核模式</dt><dd className="font-medium text-slate-900">{taskModeLabel(item.auditMode)}</dd></div><div><dt className="text-slate-500">销售渠道</dt><dd className="font-medium text-slate-900">{taskChannelLabel(item.salesChannel)}</dd></div><div><dt className="text-slate-500">系统状态</dt><dd className="font-medium text-slate-900">{taskLifecycleLabel(item.status)}</dd></div><div><dt className="text-slate-500">审核结果</dt><dd className="font-medium text-slate-900">{taskReviewLabel(item.reviewStatus)}</dd></div>
      </dl>

      {(images.length > 0 || legacyUnavailable) && <section aria-label="审核图片" className="space-y-4"><div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold text-slate-900">审核图片</h2>{images.length > 0 ? <div className="flex gap-2"><Button onClick={() => setSelected(value => Math.max(0, value - 1))} disabled={selected === 0}>上一张</Button><Button onClick={() => setSelected(value => Math.min(images.length - 1, value + 1))} disabled={selected === images.length - 1}>下一张</Button></div> : <span role="status" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">历史图片不可用</span>}</div>
        {groupedImages.map(group => <div key={group.role} className="space-y-2"><h3 className="text-sm font-semibold text-slate-700">{roleLabel(group.role)}</h3><div className="flex flex-wrap gap-3">{group.files.map(file => { const index = images.findIndex(value => value.id === file.id); return <button type="button" key={file.id} aria-label={`查看${file.originalFilename}`} onClick={() => setSelected(index)} className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-1 focus:outline-none focus:ring-2 focus:ring-slate-400">{thumbnailErrors[file.id] ? <span className="flex h-20 w-28 items-center justify-center px-2 text-xs text-slate-500">缩略图不可用</span> : <img className="h-20 w-28 object-cover" src={file.thumbnailUrl || file.imageUrl} alt={file.originalFilename} onError={() => setThumbnailErrors(value => ({ ...value, [file.id]: true }))} />}</button> })}</div></div>)}
        {current && <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">{imageError || !current.imageUrl ? <div role="status" className="flex min-h-32 items-center justify-center text-sm text-slate-500">原图不可用</div> : <img className="max-h-80 w-full object-contain" src={current.imageUrl} alt={current.originalFilename} onError={() => setImageError(true)} />}</div>}
      </section>}

      {item.status === 'completed' && item.result && <section aria-label="审核结果" className="space-y-2"><h2 className="text-lg font-semibold text-slate-900">审核结果</h2><AuditResultView result={parseAuditResult(item.result)} filename={item.productName || item.batchId} compact /></section>}
      <section aria-label="文件识别摘要" className="space-y-4"><h2 className="text-lg font-semibold text-slate-900">文件识别摘要</h2>{item.items.map(file => { const data = extraction(file.extraction); return <article key={file.id} className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4"><header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-3"><div><h3 className="font-semibold text-slate-900">{file.originalFilename}</h3><p className="text-sm text-slate-500">{roleLabel(file.inputRole ?? 'package')} · {taskLifecycleLabel(file.status)}</p></div><span className="text-xs text-slate-500">{file.mediaType}</span></header>{file.errorMessage && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{file.errorMessage}</p>}{data && <><dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">{fields.map(([key, label]) => <div key={key}><dt className="text-sm text-slate-500">{label}</dt><dd className="break-words font-medium leading-6 text-slate-900">{fieldValue(data.fields?.[key])}</dd></div>)}</dl>{data.unreadableAreas && data.unreadableAreas.length > 0 && <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"><p className="font-medium">需要人工确认</p>{data.unreadableAreas.map((area, index) => <p key={index}>位置：{area.location || '未标注'}{area.reason ? ` · 原因：${area.reason}` : ''}</p>)}</div>}<details className="rounded-lg border border-slate-200 bg-white px-3 py-2"><summary className="cursor-pointer text-sm font-medium text-slate-600">查看识别原文</summary><div className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{data.fullText || '暂无识别原文'}</div></details></>}</article>})}</section>
    </>}</DialogContent></Dialog>
}
