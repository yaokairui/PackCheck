# PackCheck - 包装合规审核工具

大健康行业产品包装文字合规性自动审核桌面应用。

## 功能

- 上传包装图片进行合规审核
- 自动识别广告法禁用词、虚假宣传、医疗器械违规等问题
- 提供修改建议和优化方案
- 生成修正后的完整文本

## 技术栈

- Electron + React + TypeScript
- DeepSeek Vision API（视觉理解 + 合规判断）
- Vite 构建

### 审核服务边界

界面通过 `AuditGateway` 提交审核，不直接依赖 Electron IPC 或浏览器请求实现。当前 `createLegacyAuditGateway` 继续复用既有内部版传输；后续服务端迭代将在同一边界下接入 PackCheck API，并移除浏览器中的 AI 密钥与直连路径。

## 安装与运行

1. 安装依赖：
```bash
npm install
```

2. 配置审核服务：
启动应用后点击右上角设置按钮，填写 API Base URL、API Key 和支持视觉能力的模型名称。配置保存在本机 localStorage 中。设置页还可以启停内置规则、添加自定义规则、填写额外审核要求，以及导入或导出规则模板。导出的模板不包含 API Key 等连接配置。

3. 开发模式：
```bash
npm run dev
```

4. 构建：
```bash
npm run build
npm run build:electron
```

### API 与本地 PostgreSQL

复制 `.env.example` 为 `.env`，并按需修改本地数据库密码。启动本地 PostgreSQL 和 API：

```bash
cp .env.example .env
docker compose -f docker-compose.dev.yml up -d
npm run dev:api
```

API 启动时会在有限重试窗口内等待 PostgreSQL 就绪（默认最多 10 次、每次间隔 1 秒），并在成功后执行数据库迁移；若数据库仍不可用，API 会以简洁错误退出。健康检查只返回 API 和数据库状态，不返回连接字符串或其他密钥。可通过以下地址检查服务：

```bash
curl http://localhost:4310/api/health
```

当前 React/Electron 界面仍使用 legacy gateway，尚未接入 PackCheck API；共享审核历史和登录也尚未接线。

## 使用说明

1. 点击“选择包装图片（可多选）”上传常见图片、PDF，或保存了 PDF 兼容数据的 AI 文件
2. 点击“开始批量审核”等待 AI 分析
3. 查看审核结果：
   - ❌ 必须修改的问题（违规项）
   - 💡 优化建议（非强制）
   - ✅ 修正后的完整文本（可直接复制）

## 合规审核范围

### 必查项
- 广告法禁用词
- 虚假宣传
- 医疗器械标注规范
- 功效夸大

### 建议项
- 用词优化
- 排版改进
- 安全提示补充

## 开发

项目结构：
```
PackCheck/
├── electron/          # Electron 主进程
│   ├── main.js       # 主进程入口（含 DeepSeek API 调用）
│   └── preload.js    # 预加载脚本
├── src/              # React 前端
│   ├── App.tsx       # 主组件
│   ├── App.css       # 样式
│   ├── Settings.tsx  # API 与规则设置
│   ├── RuleEditor.tsx # 审核规则编辑器
│   ├── main.tsx      # 入口
│   └── index.css     # 全局样式
├── package.json
├── vite.config.mts
└── tsconfig.json
```
