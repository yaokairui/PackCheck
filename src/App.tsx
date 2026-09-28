import { useState, useEffect } from 'react'
import Settings from './Settings'
import './App.css'
import { createLegacyAuditGateway } from './auditGateway'
import { createServerAuditGateway, fetchServerTaskHistory, fetchServerTaskHistoryItem, updateServerTaskProductName, type ServerTaskHistoryDetail, type ServerTaskHistoryItem } from './serverAuditGateway'
import { fileHasPdfHeader, shouldConvertToPng } from './pdfFileDetection'
import { convertPdfFirstPageToPng } from './pdfToPng'
import { parseAuditResult, type AuditResult } from './auditResult'
import { DEFAULT_API_CONFIG, normalizeApiConfig, type APIConfig } from './apiConfig'
import { AppShell, type AppPage } from './components/app-shell'
import { AuditWorkbench, type AuditFileItem } from './components/audit/audit-workbench'
import { TaskAuditWorkbench } from './components/audit/task-audit-workbench'
import { TaskHistoryPage } from './components/history/task-history-page'
import { TaskHistoryDetail } from './components/history/task-history-detail'
import { RulesPage } from './components/rules/rules-page'
import { AdminPage } from './components/admin/admin-page'
import { SessionSplash, SessionUnavailable, useAuthSession } from './components/auth/auth-gate'
import { LoginScreen } from './components/auth/login-screen'
import { ChangePasswordDialog } from './components/auth/change-password-dialog'
import { friendlyUiError } from './uiError'
import { validateAiConfig } from './aiConfigValidation'

interface ImageFile extends AuditFileItem { result?: AuditResult }

const isServerAuditMode = import.meta.env.VITE_AUDIT_MODE === 'server'

function App() {
  const [images, setImages] = useState<ImageFile[]>([])
  const [activePage, setActivePage] = useState<AppPage>('audit')
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null)
  const [isAuditing, setIsAuditing] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showPasswordDialog, setShowPasswordDialog] = useState(false)
  const [apiConfig, setApiConfig] = useState<APIConfig>(DEFAULT_API_CONFIG)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [historySearch, setHistorySearch] = useState('')
  const [taskHistory, setTaskHistory] = useState<ServerTaskHistoryItem[]>([])
  const [taskHistoryStatus, setTaskHistoryStatus] = useState<'all' | 'pending' | 'processing' | 'completed' | 'failed'>('all')
  // Administrators default to the whole team's history; members are narrowed by the API regardless.
  const [taskHistoryScope, setTaskHistoryScope] = useState<'all' | 'mine'>('all')
  const [taskHistoryLoading, setTaskHistoryLoading] = useState(false)
  const [taskHistoryDetail, setTaskHistoryDetail] = useState<ServerTaskHistoryDetail | null>(null)
  const [taskHistoryDetailError, setTaskHistoryDetailError] = useState<string | null>(null)
  const [taskHistoryDetailLoading, setTaskHistoryDetailLoading] = useState(false)
  const auth = useAuthSession(isServerAuditMode)
  const isAdmin = auth.user?.role === 'admin' || auth.user?.role === 'owner'

  const refreshTaskHistory = () => {
    setHistoryError(null)
    setTaskHistoryLoading(true)
    fetchServerTaskHistory(undefined, 1, 20, { search: historySearch, ...(taskHistoryStatus === 'all' ? {} : { status: taskHistoryStatus }), scope: taskHistoryScope })
      .then(result => setTaskHistory(result.items))
      .catch(error => setHistoryError(friendlyUiError(error, '任务历史加载失败')))
      .finally(() => setTaskHistoryLoading(false))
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
    if (!isServerAuditMode || activePage !== 'history') return
    refreshTaskHistory()
  }, [activePage, historySearch, taskHistoryStatus, taskHistoryScope])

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

  if (isServerAuditMode && auth.status === 'loading') return <SessionSplash />
  if (isServerAuditMode && auth.status === 'unavailable') return <SessionUnavailable onRetry={auth.retry} />
  if (isServerAuditMode && auth.status === 'unauthenticated') return <LoginScreen onSignedIn={auth.signedIn} />

  // A member who somehow ends up on an admin-only page is shown the workbench rather than a blank
  // screen; the nav already hides the entry and the API refuses the calls regardless.
  const page = isServerAuditMode && !isAdmin && (activePage === 'rules' || activePage === 'admin') ? 'audit' : activePage

  return <AppShell activePage={page} onPageChange={setActivePage} serverMode={isServerAuditMode} onOpenSettings={() => setShowSettings(true)} onChangePassword={() => setShowPasswordDialog(true)} user={auth.user} onSignOut={() => void auth.signOut()}>
    {page === 'audit' && (isServerAuditMode ? <TaskAuditWorkbench /> : <AuditWorkbench images={images} selectedId={selectedImageId} isAuditing={isAuditing} onSelectFiles={files => void handleFiles(files)} onSelect={setSelectedImageId} onAudit={() => void handleAudit()} onClear={clearImages} onSaveFeedback={undefined} onExport={undefined} />)}
    {page === 'history' && isServerAuditMode && <><TaskHistoryPage items={taskHistory} error={historyError} search={historySearch} status={taskHistoryStatus} loading={taskHistoryLoading} isAdmin={isAdmin} scope={taskHistoryScope} onScopeChange={setTaskHistoryScope} onSearchChange={setHistorySearch} onStatusChange={setTaskHistoryStatus} onRefresh={refreshTaskHistory} onView={batchId => { setTaskHistoryDetail(null); setTaskHistoryDetailError(null); setTaskHistoryDetailLoading(true); fetchServerTaskHistoryItem(batchId).then(setTaskHistoryDetail).catch(error => setTaskHistoryDetailError(friendlyUiError(error, '任务详情加载失败'))).finally(() => setTaskHistoryDetailLoading(false)) }} /><TaskHistoryDetail item={taskHistoryDetail} loading={taskHistoryDetailLoading} error={taskHistoryDetailError} onRename={taskHistoryDetail ? name => updateServerTaskProductName(taskHistoryDetail.batchId, name).then(updated => { setTaskHistoryDetail(updated); setTaskHistory(prev => prev.map(row => row.batchId === updated.batchId ? { ...row, productName: updated.productName } : row)); return updated }) : undefined} onOpenChange={open => { if (!open) { setTaskHistoryDetail(null); setTaskHistoryDetailError(null) } }} /></>}
    {page === 'rules' && <RulesPage serverMode={isServerAuditMode} currentConfig={apiConfig} onSave={handleSaveConfig} />}
    {page === 'admin' && isServerAuditMode && <AdminPage currentUser={auth.user} />}
    {showSettings && !isServerAuditMode && <Settings currentConfig={apiConfig} onSave={handleSaveConfig} onClose={() => setShowSettings(false)} />}
    {isServerAuditMode && <ChangePasswordDialog open={showPasswordDialog} onOpenChange={setShowPasswordDialog} />}
  </AppShell>
}

export default App
