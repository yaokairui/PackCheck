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
默认 legacy 模式下，启动应用后点击右上角设置按钮，填写 API Base URL、API Key 和支持视觉能力的模型名称。配置保存在本机 localStorage 中。设置页还可以启停内置规则、添加自定义规则、填写额外审核要求，以及导入或导出规则模板。导出的模板不包含 API Key 等连接配置。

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

### 内部服务端审核模式

内部试用可让 React/Electron 只把图片审核输入发送到 PackCheck API，由 API 服务端读取 AI 配置并调用 OpenAI 兼容服务。AI Key 只放在 API 进程环境变量 `AI_API_KEY` 中；不要把它放入 `VITE_*` 变量、浏览器 localStorage 或 renderer 配置。

该接口要求登录后使用：所有业务路由都在服务端校验会话 Cookie，未登录返回 401。`/api/auth/` 另有基础速率限制。服务默认监听 `0.0.0.0`，对外只应通过 Nginx 发布，不要直接暴露到公网。跨源开发请求只允许 `CORS_ORIGIN`（默认 `http://localhost:5173`），不会启用 wildcard 或 credentials；注意 CORS 不是认证，不带 `Origin` 头的请求会跳过它。

复制 `.env.example` 后启动数据库与 API，再用 server 模式启动前端：

```bash
cp .env.example .env
docker compose -f docker-compose.dev.yml up -d
npm run dev:api

# 另一个终端
VITE_AUDIT_MODE=server VITE_API_URL=/api npm run dev
```

`VITE_API_URL=/api` 是必须的：登录用的是同源 Cookie，Vite 开发服务器已配置把 `/api` 代理到 `http://localhost:4310`（可用 `DEV_API_TARGET` 改端口）。首次启动前在 `.env` 里设置 `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` 引导出第一个管理员账号，本机 http 预览还需要 `COOKIE_SECURE=false`。详见 `INTERNAL_DEPLOYMENT.md`。

服务端审核接口是 `POST /api/audits`，请求体为小型 JSON（无 multipart 依赖）：

```json
{"imageBase64":"<base64>","mimeType":"image/png"}
```

`imageBase64` 必须是非空、合法的 base64 字符串：解码后的单张图片不超过 30 MiB（编码字符串上限 40 MiB），整个 JSON 请求体不超过 48 MiB。任务审核最多 12 个文件，且总请求仍受 48 MiB 限制。当前允许 `image/png`、`image/jpeg`、`image/jpg`、`image/webp` 和 `image/gif`。成功和失败均返回现有 `{success,data,error}` 形状。API 会使用环境变量 `AI_BASE_URL`、`AI_MODEL`、`AI_API_KEY` 及可选的 `AI_CUSTOM_INSTRUCTIONS`，并复用项目内置审核规则与结果解析。legacy gateway 仍保留，供非 server 模式的明确开发回退使用。

server 模式下，每次审核会在 PostgreSQL 中保存一条历史（一个请求对应一个 batch/item），包括文件名、类型、大小、状态、审核结果和错误信息；失败请求也会被记录。`GET /api/audits?page=1&pageSize=20&search=文件名&status=completed` 返回历史列表，`GET /api/audits/:id` 返回详情，客户端的审核历史区域可刷新、按文件名搜索并按状态筛选。历史按登录用户隔离：普通用户只能看到自己提交的记录，管理员可看到全部（列表带提交人）。所有记录仍归属 `.env` 中 `INTERNAL_ORGANIZATION_ID` 指定的那一个组织（内部试用只用一个组织，不做多租户）。新任务接收的原图会持久化到 `AUDIT_STORAGE_DIR`，并尽力生成缩略图；当前没有应用级存储配额或自动清理策略。不要把当前 API 直接暴露到公网。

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
