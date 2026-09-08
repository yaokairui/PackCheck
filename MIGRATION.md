# PackCheck 项目上下文迁移文档

## 项目概述

**项目名称**: PackCheck - 包装合规审核工具
**当前版本**: v0.2.0
**核心目标**: 为大健康行业提供产品包装文字合规性自动审核的桌面应用，支持批量上传图片、AI 自动审核、违规检测和修改建议

**业务场景**:
- 销售人员上传产品包装图片
- 自动审核广告法、虚假宣传、医疗器械标注等合规性问题
- 提供违规项标注 + 优化建议 + 修正后文本
- 使用频率：每天 3-5 次，支持反复修改审核

## 技术栈

### 前端框架

- React 18 + TypeScript (严格模式)
- Vite 5 构建工具
- CSS Modules 样式方案

### 桌面框架

- Electron 32
- contextIsolation + preload 安全模式
- IPC 通信 (main ↔ renderer)

### AI 能力

- DeepSeek Vision API (deepseek-v4-flash-vision-exp)
- 支持 OpenAI 兼容格式的多模态模型
- 成本约 ¥0.01-0.03/次

### 开发工具

- TypeScript 5.6 (strict mode)
- ESLint 9
- concurrently (并行启动 Vite + Electron)

## 已完成功能 (v0.1.0 → v0.2.0)

### 1. MVP 基础功能 (v0.1.0)

✅ 单图片上传审核
✅ DeepSeek Vision API 集成
✅ 结果展示（违规项 + 建议 + 修正文本）
✅ 类型安全的 TypeScript 实现

**关键实现**:
- `electron/main.js`: IPC handler `audit-image` 调用 DeepSeek API
- `electron/preload.js`: 暴露 `window.electronAPI.auditImage` 方法
- `src/App.tsx`: 主组件，处理图片上传 → 审核 → 结果展示流程

### 2. API 配置灵活化 (v0.2.0)

✅ 支持自定义 Base URL、API Key、模型名称
✅ 默认推荐 DeepSeek（预填充）
✅ localStorage 持久化配置
✅ 设置界面（弹窗式）

**API 配置接口**:
```typescript
interface APIConfig {
  baseUrl: string    // 默认: 'https://api.deepseek.com/v1'
  apiKey: string     // 用户填写
  model: string      // 默认: 'deepseek-v4-flash-vision-exp'
}
```

**实现要点**:
- `src/Settings.tsx`: 独立设置组件，支持编辑 + 重置 + 保存
- `localStorage.setItem('apiConfig', JSON.stringify(config))` 持久化
- `electron/main.js` 的 `performAudit` 函数接收 `apiConfig` 参数，动态构建 API 请求

### 3. 批量审核功能 (v0.2.0)

✅ 多文件选择上传 (`<input multiple>`)
✅ 图片网格展示 (Grid 布局)
✅ 状态管理：pending → auditing → completed / error
✅ 点击图片卡片查看详细审核结果
✅ 顺序处理避免 API 限流（每张图片间隔 500ms）
✅ 清空列表功能

**数据结构**:
```typescript
interface ImageFile {
  id: string                    // 唯一标识
  file: File                    // 原始文件对象
  preview: string               // URL.createObjectURL 预览地址
  status: 'pending' | 'auditing' | 'completed' | 'error'
  result?: AuditResult          // 审核结果
  error?: string                // 错误信息
}
```

**审核流程**:
1. 用户多选图片 → 生成 ImageFile[] 状态
2. 点击「开始批量审核」→ 遍历 pending 和 error 状态图片
3. 逐张转 base64 → 调用 `window.electronAPI.auditImage(base64, apiConfig)`
4. 更新对应图片状态为 completed 或 error
5. 每次审核后 `await sleep(500)` 避免限流

**UI 交互**:
- 左侧：图片网格 + 状态徽章（⏳ 待审核 / 🔄 审核中 / ✅ 已完成 / ❌ 失败）
- 右侧：点击选中图片 → 显示详细审核结果（违规项、建议、修正文本）
- 顶部：统计信息（已选择 X 张，待审核 / 已完成 / 失败数量）

## 项目结构

```
PackCheck/
├── electron/
│   ├── main.js              # Electron 主进程
│   │   └── performAudit()   # DeepSeek API 调用逻辑
│   └── preload.js           # 安全 API 桥接
├── src/
│   ├── App.tsx              # 主组件（批量审核 + 结果展示）
│   ├── App.css              # 主样式（网格、卡片、状态样式）
│   ├── Settings.tsx         # API 设置弹窗
│   ├── Settings.css         # 设置弹窗样式
│   ├── main.tsx             # React 入口
│   └── index.css            # 全局样式重置
├── index.html               # HTML 模板
├── package.json             # 依赖 + 脚本
├── vite.config.ts           # Vite 配置
├── tsconfig.json            # TS 配置（strict mode）
├── .env                     # 环境变量（已弃用，改用 localStorage）
├── TODO.md                  # 迭代开发计划
├── PROJECT.md               # 项目说明文档
└── README.md                # 用户使用说明
```

## 关键技术实现

### 1. Electron IPC 通信

**Main Process (electron/main.js)**:
```javascript
ipcMain.handle('audit-image', async (event, imageBase64, apiConfig) => {
  const result = await performAudit(imageBase64, apiConfig)
  return { success: true, data: result }
})

async function performAudit(imageBase64, apiConfig) {
  const { baseUrl, apiKey, model } = apiConfig
  const apiUrl = `${baseUrl}/chat/completions`

  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: model,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } }
        ]
      }],
      temperature: 0.3,
      max_tokens: 2000
    })
  })

  const data = await response.json()
  return JSON.parse(data.choices[0].message.content)
}
```

**Preload Script (electron/preload.js)**:
```javascript
contextBridge.exposeInMainWorld('electronAPI', {
  auditImage: (imageBase64, apiConfig) => ipcRenderer.invoke('audit-image', imageBase64, apiConfig)
})
```

### 2. React 状态管理

**主要 State**:
```typescript
const [images, setImages] = useState<ImageFile[]>([])           // 批量图片列表
const [selectedImageId, setSelectedImageId] = useState<string | null>(null)  // 选中图片 ID
const [isAuditing, setIsAuditing] = useState(false)              // 审核中标志
const [showSettings, setShowSettings] = useState(false)          // 设置弹窗
const [apiConfig, setApiConfig] = useState<APIConfig>(DEFAULT_CONFIG)  // API 配置
```

**关键操作**:
- `handleImageSelect`: 多文件上传 → 生成 ImageFile[] → 合并到 images 状态
- `handleAudit`: 遍历 pending/error 图片 → 逐个审核 → 更新状态
- `handleSaveConfig`: 保存配置到 localStorage

### 3. 审核 Prompt 设计

**当前 Prompt 包含**:
- 必查项: 广告法禁用词、虚假宣传、医疗器械违规、功效夸大
- 建议项: 用词优化、排版建议、合规加分项
- 返回 JSON 格式：`{ violations: [...], suggestions: [...], correctedText: "..." }`

**返回数据结构**:
```typescript
interface AuditResult {
  violations: Array<{
    type: string        // "必查项-广告法"
    text: string        // 原文
    issue: string       // 问题描述
    suggestion: string  // 建议替换为
  }>
  suggestions: Array<{
    type: string        // "建议项-用词优化"
    text: string        // 原文
    suggestion: string  // 优化建议
  }>
  correctedText?: string  // 完整修正后文本
  rawResponse?: string    // 原始返回（解析失败时）
}
```

## 已解决的问题

### 1. TypeScript 类型错误

**问题**: Settings.tsx 导入了未使用的 useEffect
**解决**: 移除 useEffect 导入（设置组件不需要副作用）

### 2. JSX 语法错误

**问题**: App.tsx 中多余的 `)}` 导致语法错误
**解决**: 删除批量审核重构时遗留的多余闭合括号

### 3. 环境变量 vs localStorage

**问题**: 初始使用 .env 文件存储 API Key，不适合桌面应用
**解决**: 改用 localStorage 持久化用户配置，更符合桌面应用场景

### 4. API 限流风险

**问题**: 批量审核可能触发 API 限流
**解决**: 改为顺序处理 + 每次审核后 `await sleep(500)`

## 当前构建状态

✅ TypeScript 类型检查通过 (`npm run type-check`)
✅ Vite 生产构建成功 (`npm run build`)
✅ 打包产物: `dist/index.html` + `dist/assets/`

**构建产物大小**:
- HTML: 0.38 kB
- CSS: 7.92 kB (gzip: 2.22 kB)
- JS: 150.70 kB (gzip: 48.96 kB)

## 下一步计划 (v0.3.0+)

### 待开发功能 (优先级排序)

1. **审核规则自定义** 🔜
   - 内置规则库管理
   - 自定义 Prompt 模板编辑器
   - 规则分类（必查项/建议项）
   - 规则导入/导出
2. **历史记录** 🔜
   - 本地 SQLite 数据库存储审核历史
   - 审核历史列表展示
   - 历史结果详情查看
   - 搜索/筛选功能
   - 历史数据导出
3. **用户体验优化** 🔜
   - 拖拽上传支持
   - 图片预览缩放/旋转
   - 审核进度动画
   - 结果高亮标注（在图片上直接标记问题位置）
   - 快捷键支持 (Ctrl+V 粘贴图片)
4. **批量导出功能**
   - PDF 报告导出
   - Excel 批量结果导出
   - 图片标注版本生成
5. **技术债务**
   - 添加单元测试 (Vitest)
   - ESLint 配置完善
   - 错误边界处理
   - API 调用重试机制
   - 日志系统

## 重要设计决策

### 1. 为什么选择 Electron？

- 纯本地桌面应用，无需服务器
- 企业内部使用，人数少，直接分发安装包
- 支持跨平台 (Windows / macOS)

### 2. 为什么用 localStorage 而非 .env？

- 桌面应用每个用户配置独立
- 支持运行时动态修改，无需重启
- 避免明文存储 API Key 在代码仓库

### 3. 为什么顺序审核而非并发？

- 避免 API 限流封禁
- 大部分场景每次审核 3-5 张，顺序处理体验可接受
- 未来可优化为「可配置并发数」

### 4. 为什么不用 React Query / Zustand？

- MVP 阶段，状态管理复杂度不高
- 使用 React 内置 useState 足够
- 后续可重构为更复杂状态管理

## 迁移提示

### 给新 AI Agent 的接续指南

**1. 快速启动开发环境**
```bash
cd /Users/huasheng/projects/i/PackCheck
npm install
npm run dev  # 同时启动 Vite + Electron
```

**2. 当前代码状态**
- ✅ 类型检查通过
- ✅ 生产构建成功
- ✅ 所有已实现功能可运行

**3. 下一步建议优先级**

推荐按此顺序开发：
1. **自定义 Prompt 功能** (用户反馈最强烈的需求)
   - 在设置界面增加 Prompt 编辑区
   - localStorage 存储自定义 Prompt
   - 保留默认 Prompt 模板作为起点
2. **历史记录功能** (高频使用场景)
   - 引入 better-sqlite3 或 Electron Store
   - 每次审核自动保存到本地数据库
   - 新增「历史记录」页签
3. **拖拽上传** (体验优化最明显)
   - 使用 react-dropzone 或原生 HTML5 Drag API
   - 全局拖拽区域 + 拖拽时高亮提示

**4. 关键文件说明**
- `electron/main.js:performAudit()`: 修改审核逻辑在此
- `src/App.tsx:handleAudit()`: 修改审核流程在此
- `src/Settings.tsx`: 扩展设置项在此
- `TODO.md`: 查看完整开发计划

**5. 测试建议**
- 配置一个有效的 DeepSeek API Key (或兼容的 OpenAI API)
- 准备几张包装图片测试批量审核
- 测试中断审核、切换图片、清空列表等边界情况

**6. 注意事项**
- `URL.createObjectURL` 生成的 blob URL 需要手动 revoke (已在清空列表时处理)
- Electron 开发工具默认打开，生产构建时记得关闭
- API Key 存储在 localStorage，提醒用户不要在公共电脑使用

**7. Git 仓库**
- 远程仓库: https://github.com/yaokairui/PackCheck.git
- 当前未推送到远程（用户要求先完成功能再手动推送）
- 建议开发完一个模块后 commit 一次

---

**文档版本**: 2026-09-07
**最后更新**: PackCheck v0.2.0 批量审核功能完成后
**生成工具**: Claude Code (Fable 5)
