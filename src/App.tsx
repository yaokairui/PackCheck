import { useState, useEffect } from 'react'
import Settings from './Settings'
import './App.css'
import { createLegacyAuditGateway } from './auditGateway'
import { createServerAuditGateway, fetchServerHistory, fetchServerHistoryItem, type ServerHistoryItem } from './serverAuditGateway'
import { fileHasPdfHeader, shouldConvertToPng } from './pdfFileDetection'
import { convertPdfFirstPageToPng } from './pdfToPng'
import { parseAuditResult, type AuditResult } from './auditResult'
import { DEFAULT_API_CONFIG, normalizeApiConfig, type APIConfig } from './apiConfig'

interface ImageFile {
  id: string
  file: File
  preview: string
  status: 'pending' | 'auditing' | 'completed' | 'error'
  result?: AuditResult
  error?: string
}

const isServerAuditMode = import.meta.env.VITE_AUDIT_MODE === 'server'

function App() {
  const [images, setImages] = useState<ImageFile[]>([])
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
    fetchServerHistory('', 1, 20, { search: historySearch, status: historyStatus === 'all' ? undefined : historyStatus })
      .then(result => setHistory(result.items))
      .catch(error => setHistoryError(error instanceof Error ? error.message : '历史记录加载失败'))
  }, [historySearch, historyStatus])

  const handleSaveConfig = (config: APIConfig) => {
    if (isServerAuditMode) return

    const normalizedConfig = normalizeApiConfig(config)
    setApiConfig(normalizedConfig)
    localStorage.setItem('apiConfig', JSON.stringify(normalizedConfig))
  }

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return

    const newImages: ImageFile[] = []
    const conversionErrors: string[] = []

    for (const originalFile of Array.from(files)) {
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

    e.target.value = ''
  }

  const handleAudit = async () => {
    if (images.length === 0) return

    if (!isServerAuditMode && !apiConfig.apiKey) {
      alert('未配置 API Key，请先点击右上角设置按钮')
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
              ? { ...img, status: 'completed' as const, result }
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

  return (
    <div className="app">
      <header className="header">
        <div className="header-content">
          <div>
            <h1>PackCheck - 包装合规审核</h1>
            <p>大健康行业产品包装文字合规性检测</p>
          </div>
          {!isServerAuditMode && (
            <button
              className="settings-icon-btn"
              onClick={() => setShowSettings(true)}
              title="API 设置"
            >
              ⚙️
            </button>
          )}
        </div>
      </header>

      {showSettings && !isServerAuditMode && (
        <Settings
          currentConfig={apiConfig}
          onSave={handleSaveConfig}
          onClose={() => setShowSettings(false)}
        />
      )}

      <main className="main">
        {isServerAuditMode && (
          <section className="history-section">
            <div className="result-header">
              <h2>共享审核历史</h2>
              <button
                className="clear-btn"
                onClick={() => fetchServerHistory().then(result => setHistory(result.items)).catch(error => setHistoryError(error instanceof Error ? error.message : '历史记录加载失败'))}
              >刷新</button>
              <button className="clear-btn" onClick={exportHistory} disabled={history.length === 0}>导出 CSV</button>
            </div>
            <div className="history-filters">
              <input value={historySearch} onChange={e => setHistorySearch(e.target.value)} placeholder="按文件名搜索" />
              <select value={historyStatus} onChange={e => setHistoryStatus(e.target.value as typeof historyStatus)}>
                <option value="all">全部状态</option>
                <option value="completed">已完成</option>
                <option value="failed">失败</option>
              </select>
            </div>
            {historyError && <div className="error-box">{historyError}</div>}
            {history.length === 0 && !historyError && <p className="history-empty">暂无共享审核记录</p>}
            {history.length > 0 && (
              <div className="history-list">
                {history.map(item => (
                  <button
                    key={item.id}
                    className="history-item"
                    onClick={() => fetchServerHistoryItem(item.id).then(setHistoryDetail).catch(error => setHistoryError(error instanceof Error ? error.message : '历史记录加载失败'))}
                  >
                    <span>{item.originalFilename}</span>
                    <span>{item.status === 'completed' ? '✅ 已完成' : '❌ 失败'} · {new Date(item.createdAt).toLocaleString()}</span>
                  </button>
                ))}
              </div>
            )}
            {historyDetail && (
              <div className="history-detail">
                <h3>历史结果：{historyDetail.originalFilename}</h3>
                {historyDetail.errorMessage
                  ? <div className="error-box">{historyDetail.errorMessage}</div>
                  : <pre className="corrected-text">{JSON.stringify(historyDetail.result, null, 2)}</pre>}
              </div>
            )}
          </section>
        )}

        <div className="upload-section">
          <label htmlFor="image-input" className="upload-btn">
            选择包装图片（可多选）
            <input
              id="image-input"
              type="file"
              accept="image/*,.ai,.pdf,application/pdf"
              multiple
              onChange={handleImageSelect}
              style={{ display: 'none' }}
            />
          </label>

          {images.length > 0 && (
            <div className="batch-actions">
              <div className="image-count">
                已选择 {images.length} 张图片
                <span className="status-summary">
                  （待审核: {images.filter(img => img.status === 'pending').length}
                  、已完成: {images.filter(img => img.status === 'completed').length}
                  、失败: {images.filter(img => img.status === 'error').length}）
                </span>
              </div>
              <div className="batch-btn-group">
                <button
                  className="audit-btn"
                  onClick={handleAudit}
                  disabled={isAuditing || images.filter(img => img.status === 'pending' || img.status === 'error').length === 0}
                >
                  {isAuditing ? '审核中...' : '开始批量审核'}
                </button>
                <button
                  className="clear-btn"
                  onClick={() => {
                    images.forEach(img => URL.revokeObjectURL(img.preview))
                    setImages([])
                    setSelectedImageId(null)
                  }}
                  disabled={isAuditing}
                >
                  清空列表
                </button>
              </div>
            </div>
          )}

          {images.length > 0 && (
            <div className="image-grid">
              {images.map(image => (
                <div
                  key={image.id}
                  className={`image-card ${selectedImageId === image.id ? 'selected' : ''} status-${image.status}`}
                  onClick={() => setSelectedImageId(image.id)}
                >
                  <img src={image.preview} alt="包装图片" />
                  <div className="image-status">
                    {image.status === 'pending' && '⏳ 待审核'}
                    {image.status === 'auditing' && '🔄 审核中'}
                    {image.status === 'completed' && '✅ 已完成'}
                    {image.status === 'error' && '❌ 失败'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {selectedImageId && (() => {
          const selectedImage = images.find(img => img.id === selectedImageId)
          if (!selectedImage) return null

          return (
            <div className="result-section">
              <div className="result-header">
                <h2>审核结果</h2>
                <p className="filename">{selectedImage.file.name}</p>
              </div>

              <div className="preview-container">
                <img src={selectedImage.preview} alt="包装预览" className="preview-image" />
              </div>

              {selectedImage.status === 'error' && (
                <div className="error-box">
                  <strong>错误：</strong>{selectedImage.error}
                </div>
              )}

              {selectedImage.result && (
                <>
                  {selectedImage.result.violations && selectedImage.result.violations.length > 0 && (
                    <div className="violations-box">
                      <h3>❌ 必须修改的问题（{selectedImage.result.violations.length}）</h3>
                      {selectedImage.result.violations.map((v, i) => (
                        <div key={i} className="violation-item">
                          <div className="item-type">{v.type}</div>
                          <div className="item-content">
                            <p><strong>原文：</strong>{v.text}</p>
                            <p><strong>问题：</strong>{v.issue}</p>
                            <p className="suggestion"><strong>建议替换为：</strong>{v.suggestion}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {selectedImage.result.suggestions && selectedImage.result.suggestions.length > 0 && (
                    <div className="suggestions-box">
                      <h3>💡 优化建议（{selectedImage.result.suggestions.length}）</h3>
                      {selectedImage.result.suggestions.map((s, i) => (
                        <div key={i} className="suggestion-item">
                          <div className="item-type">{s.type}</div>
                          <div className="item-content">
                            <p><strong>原文：</strong>{s.text}</p>
                            <p className="suggestion"><strong>建议：</strong>{s.suggestion}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {selectedImage.result.correctedText && (
                    <div className="corrected-box">
                      <h3>✅ 修正后的完整文本</h3>
                      <pre className="corrected-text">{selectedImage.result.correctedText}</pre>
                      <button
                        className="copy-btn"
                        onClick={() => {
                          navigator.clipboard.writeText(selectedImage.result!.correctedText!)
                          alert('已复制到剪贴板')
                        }}
                      >
                        复制文本
                      </button>
                    </div>
                  )}

                  {selectedImage.result.fallbackText && (
                    <div className="readable-response" role="status">
                      <h3>📋 审核说明</h3>
                      <p>{selectedImage.result.fallbackText}</p>
                    </div>
                  )}

                  {!selectedImage.result.violations?.length &&
                   !selectedImage.result.suggestions?.length &&
                   !selectedImage.result.correctedText &&
                   !selectedImage.result.fallbackText && (
                    <div className="no-issues">
                      ✅ 未发现明显问题，包装文字基本符合规范
                    </div>
                  )}
                </>
              )}
            </div>
          )
        })()}
      </main>
    </div>
  )
}

export default App
