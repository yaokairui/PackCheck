# PackCheck 项目说明

## 项目概述

PackCheck 是一个专为大健康行业设计的产品包装合规审核桌面应用，支持销售人员上传包装图片，自动审核文字合规性，提供违规提示和优化建议。

## 核心功能

1. **图片上传**：拖拽或点击选择产品包装图片
2. **实时审核**：基于 DeepSeek Vision API 的 AI 自动审核
3. **合规检查**：
   - 广告法禁用词（国家级、最高级、最佳等）
   - 虚假宣传（治疗、治愈、根治等医疗承诺）
   - 医疗器械违规（未标注证号、执行标准）
   - 功效夸大（包治百病、药到病除等）
4. **结果展示**：
   - ❌ 必须修改的违规项（原文 + 问题 + 替换建议）
   - 💡 软性优化建议（用词优化、排版建议）
   - ✅ 完整修正后的文本（可直接复制）

## 技术栈

- **前端**：React 18 + TypeScript
- **桌面框架**：Electron 32
- **构建工具**：Vite 5
- **AI 能力**：DeepSeek V4 Flash Vision (视觉理解 + 文本审核)

## 快速开始

### 1. 安装依赖
```bash
npm install
```

### 2. 配置 API Key

复制 `.env.example` 为 `.env`：
```bash
cp .env.example .env
```

编辑 `.env` 文件，替换你的 DeepSeek API Key：
```
DEEPSEEK_API_KEY=sk-your-actual-api-key-here
```

**获取 API Key**：https://platform.deepseek.com/

### 3. 开发模式运行

```bash
npm run dev
```

这会同时启动：
- Vite 开发服务器 (http://localhost:5173)
- Electron 桌面应用窗口

### 4. 构建生产版本

```bash
# 构建前端
npm run build

# 打包桌面应用
npm run build:electron
```

打包产物会生成在 `dist-electron/` 目录。

## 使用说明

1. 启动应用后，点击 **"选择包装图片"** 按钮
2. 选择产品包装的照片文件（支持 JPG、PNG 等格式）
3. 图片加载后，点击 **"开始审核"** 按钮
4. 等待 5-15 秒，AI 分析完成后会展示审核结果：
   - 红色区域：必须修改的违规项
   - 橙色区域：优化建议
   - 绿色区域：修正后的完整文本
5. 点击 **"复制文本"** 可直接复制修正后的内容

## 项目结构

```
PackCheck/
├── electron/              # Electron 主进程
│   ├── main.js           # 窗口创建 + IPC 通信 + DeepSeek API 调用
│   └── preload.js        # 安全的 API 桥接
├── src/                  # React 前端
│   ├── App.tsx           # 主应用组件（上传 + 审核 + 结果展示）
│   ├── App.css           # 应用样式
│   ├── main.tsx          # React 入口
│   └── index.css         # 全局样式
├── package.json          # 依赖管理 + 脚本命令
├── vite.config.ts        # Vite 构建配置
├── tsconfig.json         # TypeScript 配置
└── .env                  # 环境变量（API Key）
```

## API 成本估算

- **模型**：DeepSeek V4 Flash Vision
- **单次审核成本**：约 ¥0.01-0.03（图片 + 文本生成）
- **日均 3-5 次审核**：每月约 ¥2-5
- **100 次审核套餐**：约 ¥2-3

## 后续迭代方向

1. **审核规则自定义**：支持上传自己的合规规则库
2. **批量审核**：一次上传多张图片批量处理
3. **历史记录**：保存审核历史，方便回溯对比
4. **PDF 导出**：将审核报告导出为 PDF 文件
5. **Windows/macOS 安装包**：打包为可双击安装的应用
6. **Prompt 可配置**：在界面中直接编辑审核 Prompt

## 常见问题

### Q1: 提示"未配置 DeepSeek API Key"

检查 `.env` 文件是否存在，且 `DEEPSEEK_API_KEY` 是否填写了有效值。

### Q2: 审核结果为空或只有 rawResponse

DeepSeek 返回的内容未按 JSON 格式解析，说明 Prompt 可能需要调优，或图片中文字过少。

### Q3: 如何调整审核规则？

编辑 `electron/main.js` 中的 `prompt` 变量，添加你需要的行业规则。

### Q4: macOS 打开提示"来自身份不明的开发者"

右键应用 → 打开，或在"系统偏好设置 → 安全性与隐私"中允许。

## 开发团队

- 开发工具：Claude Code (Fable 5)
- 项目类型：MVP 快速原型
- 开发时间：2026-09-07

## License

MIT
