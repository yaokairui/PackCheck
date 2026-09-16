export const taskModeLabel = (value?: string) => value === 'comparison' ? '对照审核' : value === 'document' ? '文档审核' : '—'
export const taskChannelLabel = (value?: string) => value === 'online' ? '线上' : value === 'offline' ? '线下' : '未指定'
export const taskLifecycleLabel = (value?: string) => ({ pending: '待处理', processing: '审核中', completed: '已完成', failed: '系统失败' }[value ?? ''] ?? '—')
export const taskReviewLabel = (value?: string) => ({ passed: '通过', needs_review: '人工确认', blocked: '阻断' }[value ?? ''] ?? '—')
export const extractionStatusLabel = (value?: string) => ({ found: '已识别', not_found: '未发现', unreadable: '无法确认' }[value ?? ''] ?? '—')
