import { useState } from 'react'
import './App.css'

interface Violation {
  type: string
  text: string
  issue: string
  suggestion: string
}

interface Suggestion {
  type: string
  text: string
  suggestion: string
}

interface AuditResult {
  violations: Violation[]
  suggestions: Suggestion[]
  correctedText?: string
  rawResponse?: string
}

declare global {
  interface Window {
    electronAPI: {
      auditImage: (imageBase64: string) => Promise<{
        success: boolean
        data?: AuditResult
        error?: string
      }>
    }
  }
}

function App() {
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const [isAuditing, setIsAuditing] = useState(false)
  const [auditResult, setAuditResult] = useState<AuditResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = reader.result as string
      setImagePreview(dataUrl)
      setAuditResult(null)
      setError(null)
    }
    reader.readAsDataURL(file)
  }

  const handleAudit = async () => {
    if (!imagePreview) return

    setIsAuditing(true)
    setError(null)

    try {
      const base64 = imagePreview.split(',')[1]
      const response = await window.electronAPI.auditImage(base64)

      if (response.success && response.data) {
        setAuditResult(response.data)
      } else {
        setError(response.error || '审核失败')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '未知错误')
    } finally {
      setIsAuditing(false)
    }
  }

  return (
    <div className="app">
      <header className="header">
        <h1>PackCheck - 包装合规审核</h1>
        <p>大健康行业产品包装文字合规性检测</p>
      </header>

      <main className="main">
        <div className="upload-section">
          <label htmlFor="image-input" className="upload-btn">
            选择包装图片
            <input
              id="image-input"
              type="file"
              accept="image/*"
              onChange={handleImageSelect}
              style={{ display: 'none' }}
            />
          </label>

          {imagePreview && (
            <div className="preview-container">
              <img src={imagePreview} alt="包装预览" className="preview-image" />
              <button
                className="audit-btn"
                onClick={handleAudit}
                disabled={isAuditing}
              >
                {isAuditing ? '审核中...' : '开始审核'}
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="error-box">
            <strong>错误：</strong>{error}
          </div>
        )}

        {auditResult && (
          <div className="result-section">
            <h2>审核结果</h2>

            {auditResult.violations && auditResult.violations.length > 0 && (
              <div className="violations-box">
                <h3>❌ 必须修改的问题（{auditResult.violations.length}）</h3>
                {auditResult.violations.map((v, i) => (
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

            {auditResult.suggestions && auditResult.suggestions.length > 0 && (
              <div className="suggestions-box">
                <h3>💡 优化建议（{auditResult.suggestions.length}）</h3>
                {auditResult.suggestions.map((s, i) => (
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

            {auditResult.correctedText && (
              <div className="corrected-box">
                <h3>✅ 修正后的完整文本</h3>
                <pre className="corrected-text">{auditResult.correctedText}</pre>
                <button
                  className="copy-btn"
                  onClick={() => {
                    navigator.clipboard.writeText(auditResult.correctedText!)
                    alert('已复制到剪贴板')
                  }}
                >
                  复制文本
                </button>
              </div>
            )}

            {auditResult.rawResponse && (
              <details className="raw-response">
                <summary>查看原始返回</summary>
                <pre>{auditResult.rawResponse}</pre>
              </details>
            )}

            {!auditResult.violations?.length &&
             !auditResult.suggestions?.length &&
             !auditResult.rawResponse && (
              <div className="no-issues">
                ✅ 未发现明显问题，包装文字基本符合规范
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  )
}

export default App
