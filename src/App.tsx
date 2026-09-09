import { useState, useEffect } from 'react'
import Settings from './Settings'
import './App.css'
import { createLegacyAuditGateway } from './auditGateway'
import { createServerAuditGateway, fetchServerHistory, fetchServerHistoryItem, saveServerAuditFeedback, type ServerHistoryItem } from './serverAuditGateway'
import { fileHasPdfHeader, shouldConvertToPng } from './pdfFileDetection'
import { convertPdfFirstPageToPng } from './pdfToPng'
import { parseAuditResult, type AuditResult } from './auditResult'
import { DEFAULT_API_CONFIG, normalizeApiConfig, type APIConfig } from './apiConfig'
import { AppShell, type AppPage } from './components/app-shell'
import { AuditWorkbench, type AuditFileItem } from './components/audit/audit-workbench'
import { HistoryPage } from './components/history/history-page'
import { RulesPage } from './components/rules/rules-page'
import { friendlyUiError } from './uiError'
import { validateAiConfig } from './aiConfigValidation'
import { downloadAuditExport, type AuditFeedbackInput } from './auditFeedback'

interface ImageFile extends AuditFileItem { result?: AuditResult }

const isServerAuditMode = import.meta.env.VITE_AUDIT_MODE === 'server'

function App() {
  const [images, setImages] = useState<ImageFile[]>([])
  const [activePage, setActivePage] = useState<AppPage>('audit')
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null)
  const [isAuditing, setIsAuditing] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [apiConfig, setApiConfig] = useState<APIConfig>(DEFAULT_API_CONFIG)
  const [history, setHistory] = useState<ServerHistoryItem[]>([])
  const [historyDetail, setHistoryDetail] = useState<ServerHistoryItem | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [historySearch, setHistorySearch] = useState('')
  const [historyStatus, setHistoryStatus] = useState<'all' | 'completed' | 'failed'>('all')
  const exportHistory = () => {
    if (history.length === 0) return
    const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`
    const rows = [['文件名', '状态', '类型', '大小（字节）', '审核时间'], ...history.map(item => [item.originalFilename, item.status === 'completed' ? '已完成' : '失败', item.mediaType, item.fileSize, new Date(item.createdAt).toLocaleString()])]
    const blob = new Blob(['\uFEFF' + rows.map(row => row.map(escape).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a'); link.href = url; link.download = `packcheck-history-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(url)
  }

  useEffect(() => {
    if (isServerAuditMode) {
      localStorage.removeItem('apiConfig')
      return
    }

    const saved = localStorage.getItem('apiConfig')
    if (saved) {
      try {
        setApiConfig(normalizeApiConfig(JSON.parse(saved)))
      } catch {
        // 忽略解析错误
      }
    }
  }, [])

  useEffect(() => {
    if (!isServerAuditMode) return
    fetchServerHistory(undefined, 1, 20, { search: historySearch, status: historyStatus === 'all' ? undefined : historyStatus })
      .then(result => setHistory(result.items))
      .catch(error => setHistoryError(friendlyUiError(error, '历史记录加载失败')))
  }, [historySearch, historyStatus])

  const handleSaveConfig = (config: APIConfig) => {
    if (isServerAuditMode) return

    const normalizedConfig = normalizeApiConfig(config)
    setApiConfig(normalizedConfig)
    localStorage.setItem('apiConfig', JSON.stringify(normalizedConfig))
  }

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return

    const newImages: ImageFile[] = []
    const conversionErrors: string[] = []

    for (const originalFile of files) {
      try {
        const hasPdfHeader = await fileHasPdfHeader(originalFile)
        const isAi = originalFile.name.toLowerCase().endsWith('.ai')
        const isPdf = originalFile.name.toLowerCase().endsWith('.pdf') || originalFile.type === 'application/pdf'

        if (isAi && !hasPdfHeader) {
          conversionErrors.push(`${originalFile.name}：无法识别此 AI 文件，请导出 PNG 后重试`)
          continue
        }

        if (isPdf && !hasPdfHeader) {
          conversionErrors.push(`${originalFile.name}：不是有效的 PDF 文件`)
          continue
        }

        const file = shouldConvertToPng(originalFile, hasPdfHeader)
          ? await convertPdfFirstPageToPng(originalFile)
          : originalFile
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`
        newImages.push({
          id,
          file,
          preview: URL.createObjectURL(file),
          status: 'pending',
        })
      } catch (error) {
        const reason = error instanceof Error ? error.message : '转换失败'
        conversionErrors.push(`${originalFile.name}：${reason}`)
      }
    }

    if (newImages.length > 0) {
      setImages(prev => [...prev, ...newImages])
      if (!selectedImageId) {
        setSelectedImageId(newImages[0].id)
      }
    }

    if (conversionErrors.length > 0) {
      alert(conversionErrors.join('\n'))
    }

  }

  const refreshHistory = () => {
    setHistoryError(null)
    fetchServerHistory(undefined, 1, 20, { search: historySearch, status: historyStatus === 'all' ? undefined : historyStatus })
      .then(result => setHistory(result.items))
      .catch(error => setHistoryError(friendlyUiError(error, '历史记录加载失败')))
  }

  useEffect(() => {
    document.getElementById('page-heading')?.focus()
  }, [activePage])

  const handleAudit = async () => {
    if (images.length === 0) return

    const aiValidation = validateAiConfig(apiConfig)
    if (!isServerAuditMode && !aiValidation.valid) {
      alert(aiValidation.errors.apiKey || aiValidation.errors.baseUrl || aiValidation.errors.model || '请先检查 AI 配置')
      setShowSettings(true)
      return
    }

    const auditGateway = isServerAuditMode
      ? createServerAuditGateway()
      : createLegacyAuditGateway(apiConfig)
    setIsAuditing(true)

    const pendingImages = images.filter(img => img.status === 'pending' || img.status === 'error')

    for (const image of pendingImages) {
      setImages(prev => prev.map(img =>
        img.id === image.id ? { ...img, status: 'auditing' as const } : img
      ))

      try {
        const reader = new FileReader()
        const base64 = await new Promise<string>((resolve, reject) => {
          reader.onload = () => {
            const dataUrl = reader.result as string
            resolve(dataUrl.split(',')[1])
          }
          reader.onerror = reject
          reader.readAsDataURL(image.file)
        })

        const response = await auditGateway.audit({
          imageBase64: base64,
          mimeType: image.file.type || 'image/png',
          originalFilename: image.file.name,
        })

        if (response.success && response.data) {
          const result = parseAuditResult(response.data)
          setImages(prev => prev.map(img =>
            img.id === image.id
              ? { ...img, status: 'completed' as const, result, auditId: response.historyId, auditTime: new Date().toISOString(), feedback: null }
              : img
          ))
          if (isServerAuditMode) {
            fetchServerHistory().then(result => setHistory(result.items)).catch(() => undefined)
          }
        } else {
          setImages(prev => prev.map(img =>
            img.id === image.id
              ? { ...img, status: 'error' as const, error: response.error || '审核失败' }
              : img
          ))
        }
      } catch (err) {
        setImages(prev => prev.map(img =>
          img.id === image.id
            ? { ...img, status: 'error' as const, error: err instanceof Error ? err.message : '未知错误' }
            : img
        ))
      }

      await new Promise(resolve => setTimeout(resolve, 500))
    }

    setIsAuditing(false)
  }

  const clearImages = () => { images.forEach(image => URL.revokeObjectURL(image.preview)); setImages([]); setSelectedImageId(null) }

  const handleSaveFeedback = async (auditId: string, input: AuditFeedbackInput) => {
    const feedback = await saveServerAuditFeedback(auditId, input)
    setImages(prev => prev.map(item => item.auditId === auditId ? { ...item, feedback } : item))
    setHistoryDetail(prev => prev?.id === auditId ? { ...prev, feedback } : prev)
  }

  const exportQueueItem = (item: AuditFileItem) => {
    if (!item.result || !item.auditTime) return
    downloadAuditExport({ filename: item.file.name, auditTime: item.auditTime, aiResult: item.result, feedback: item.feedback ?? null })
  }

  const exportHistoryItem = (item: ServerHistoryItem) => {
    downloadAuditExport({ filename: item.originalFilename, auditTime: item.createdAt, aiResult: parseAuditResult(item.result), feedback: item.feedback ?? null })
  }

  return <AppShell activePage={activePage} onPageChange={setActivePage} serverMode={isServerAuditMode} onOpenSettings={() => setShowSettings(true)}>
    {activePage === 'audit' && <AuditWorkbench images={images} selectedId={selectedImageId} isAuditing={isAuditing} onSelectFiles={files => void handleFiles(files)} onSelect={setSelectedImageId} onAudit={() => void handleAudit()} onClear={clearImages} onSaveFeedback={isServerAuditMode ? handleSaveFeedback : undefined} onExport={isServerAuditMode ? exportQueueItem : undefined} />}
    {activePage === 'history' && isServerAuditMode && <HistoryPage items={history} detail={historyDetail} error={historyError} search={historySearch} status={historyStatus} onSearchChange={setHistorySearch} onStatusChange={setHistoryStatus} onRefresh={refreshHistory} onExport={exportHistory} onView={id => void fetchServerHistoryItem(id).then(setHistoryDetail).catch(error => setHistoryError(friendlyUiError(error, '历史记录加载失败')))} onCloseDetail={() => setHistoryDetail(null)} onSaveFeedback={handleSaveFeedback} onExportItem={exportHistoryItem} />}
    {activePage === 'rules' && <RulesPage serverMode={isServerAuditMode} currentConfig={apiConfig} onSave={handleSaveConfig} />}
    {showSettings && !isServerAuditMode && <Settings currentConfig={apiConfig} onSave={handleSaveConfig} onClose={() => setShowSettings(false)} />}
  </AppShell>
}

export default App
