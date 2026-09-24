# PackCheck 内部网页版基础架构设计

日期：2026-09-08

## 1. 背景与决策

PackCheck 当前是 React、TypeScript、Vite 与 Electron 组成的本地桌面 MVP。审核由客户端携带 AI 配置发起，审核结果只存在于当前页面状态，无法让多名内部成员共享历史。

本阶段决定将主要交付形态调整为部署在现有云服务器上的内部网页版。所有内部用户通过统一域名访问，共享服务端审核能力和历史记录。Electron 代码保留，但不再作为内部版的主要发布方式。

商业化所需的邀请码、购买次数和完整多租户能力不在本阶段实现；本阶段只建立不会阻碍这些能力的服务边界和数据模型。

## 2. 目标

- 内部成员通过浏览器访问统一域名，无需安装或逐台升级客户端。
- AI 密钥只存在于服务端，浏览器无法读取。
- 多名内部成员共享审核任务、结果和历史记录。
- 继续复用现有 React/Vite 页面、规则库、PDF/AI 文件处理和结果解析能力。
- 使用 PostgreSQL 作为共享主数据库。
- 原始上传文件保存在服务端受控目录，并通过存储接口隔离，便于以后迁移到对象存储。
- 为未来的企业、成员、额度账本和支付能力预留清晰边界，但不提前实现相关业务。
- 可在 2 核 2G 的低并发云服务器上以保守资源配置运行。

## 3. 非目标

- 公开注册、邀请码注册和找回密码。
- 微信支付、支付宝、套餐购买、退款和发票。
- 识别次数扣费或额度账本。
- 多企业数据隔离的完整商业化实现。
- 离线审核与多设备离线同步。
- Redis、消息队列和独立审核 Worker。
- 对象存储、CDN和复杂图片标注。
- 将现有前端重写为其他框架。

## 4. 方案比较

### 方案 A：云服务器网页版 + PostgreSQL（采用）

浏览器只访问 PackCheck 服务端，服务端统一调用 AI 并保存历史。它增加一次性的部署和运维工作，但从一开始解决共享、密钥安全、统一升级和未来商业化的问题。

### 方案 B：云服务器网页版 + 服务端 SQLite

所有浏览器通过单个服务端进程访问同一 SQLite 文件，内部低并发可以工作。但未来增加并发、企业数据和支付后仍需迁移数据库，因此不作为当前方向。

### 方案 C：每台电脑本地 SQLite

开发最少，但历史天然分散。使用网盘或共享目录同步数据库存在覆盖、锁冲突和损坏风险，不满足多人共享目标。

## 5. 总体架构

```text
Browser
  |
  | HTTPS
  v
Nginx
  |-- /           -> Web 静态资源
  `-- /api/*      -> PackCheck API
                         |
                         |-- PostgreSQL
                         |-- 受控文件目录
                         `-- AI Provider API
```

部署单元由 Docker Compose 管理：

- `web`：构建后的 React/Vite 静态文件，可由 Nginx 或轻量静态容器提供。
- `api`：Node.js + TypeScript 服务，负责认证、审核、历史和服务端配置。
- `postgres`：共享主数据库，使用持久化卷和保守内存配置。
- 宿主机现有 Nginx：负责域名、HTTPS 和反向代理，继续承载已有企业官网。

内部低并发阶段不引入 Redis。审核接口先采用同步请求；API 结构使用“创建审核任务并查询状态”的语义，为以后替换为异步队列保留空间。

## 6. 代码边界

仓库逐步调整为以下逻辑结构：

```text
apps/
  web/                 React/Vite 前端
  api/                 Node/TypeScript API
packages/
  audit-domain/        审核结果、规则和任务等共享类型
  api-contract/        请求/响应契约
deploy/
  docker-compose.yml
  nginx.example.conf
```

迁移采用渐进方式，不先进行纯目录重排：

1. 新增 API 与共享契约模块。
2. 前端通过 `AuditGateway` 接口调用审核和历史能力。
3. 现有浏览器直连 AI 的实现退出生产路径。
4. 现有 Electron IPC 实现继续保留，直到网页版验证稳定。
5. 稳定后再机械地整理为上述工作区结构，避免一次改动同时承担架构迁移和功能开发风险。

关键接口：

- `AuditGateway`：提交审核、查询任务、列出历史、读取详情。
- `AuditRepository`：API 内部对 PostgreSQL 审核数据的访问边界。
- `FileStorage`：保存、读取和删除上传文件；首个实现为服务器磁盘。
- `AIProvider`：调用 OpenAI 兼容模型；密钥与模型配置仅来自服务端环境。

## 7. 身份与权限

第一阶段不开放注册。管理员通过命令行或受保护的初始化脚本创建内部账号。

最小身份模型：

- `organizations`：预置一个内部组织。
- `users`：内部用户身份，邮箱唯一，密码只存强哈希。
- `memberships`：用户与组织的成员关系，角色为 `owner`、`admin` 或 `member`。
- `sessions`：服务端会话元数据。

浏览器使用服务端会话 Cookie：`HttpOnly`、`Secure`、`SameSite=Lax`。业务接口从会话解析当前用户和组织，客户端提交的 `organization_id` 不作为授权依据。

本阶段所有成员可以创建审核并查看内部组织的全部历史；管理员可以管理账号。该策略满足共享需求，并为以后细化权限留出 `membership.role`。

## 8. 数据模型

### `organizations`

- `id`
- `name`
- `created_at`

### `users`

- `id`
- `email`
- `display_name`
- `password_hash`
- `status`
- `created_at`
- `updated_at`

### `memberships`

- `organization_id`
- `user_id`
- `role`
- `created_at`

`organization_id + user_id` 唯一。

### `sessions`

- `id`
- `user_id`
- `token_hash`
- `expires_at`
- `created_at`
- `revoked_at`

### `audit_batches`

- `id`
- `organization_id`
- `created_by_user_id`
- `status`
- `file_count`
- `completed_count`
- `failed_count`
- `created_at`
- `completed_at`

一次批量提交对应一个批次。

### `audit_items`

- `id`
- `batch_id`
- `organization_id`
- `created_by_user_id`
- `original_filename`
- `media_type`
- `file_size`
- `storage_key`
- `status`
- `error_code`
- `error_message`
- `rule_snapshot`（JSONB）
- `prompt_version`
- `provider`
- `model`
- `result`（JSONB）
- `raw_response`（仅在受控诊断策略允许时保存）
- `duration_ms`
- `created_at`
- `started_at`
- `completed_at`

每条业务记录从第一天携带 `organization_id`。规则以快照随审核保存，确保规则后来修改后仍能解释历史结果。

未来的 `credit_accounts`、`credit_ledger`、`payment_orders` 和 `invitations` 将使用同一个 `organization_id`，但本阶段不建空表。

## 9. 审核数据流

1. 用户登录后选择图片、PDF或兼容 AI 文件。
2. 前端完成现有的文件类型校验和必要预览转换。
3. 前端创建批次并逐项上传文件。
4. API 校验会话、文件类型、大小和组织权限，将原文件写入受控目录并创建 `pending` 记录。
5. API 读取服务端规则和 AI 配置，将任务置为 `processing`。
6. `AIProvider` 调用模型并验证结构化返回。
7. API 在事务中保存结果和模型元数据，将任务置为 `completed`；失败则记录稳定错误码和可展示消息。
8. 前端展示当前批次，也可以从历史列表重新进入详情。

每个提交请求携带客户端生成的幂等键。相同用户重复提交相同幂等键时返回已有任务，防止浏览器重试产生重复审核。

## 10. API 范围

第一阶段只提供：

- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `POST /api/audit-batches`
- `POST /api/audit-batches/:batchId/items`
- `POST /api/audit-items/:itemId/run`
- `GET /api/audit-batches`
- `GET /api/audit-batches/:batchId`
- `GET /api/audit-items/:itemId`

历史列表支持服务端分页，并可按创建人、状态、文件名和日期范围筛选。首版不提供任意字段排序和全文检索。

## 11. 文件存储与保留

首版文件保存在 API 容器挂载的持久化目录，文件名使用不可预测的存储键，不直接使用用户文件名。数据库保存原始显示名称和存储键。

- 上传目录不暴露为公共静态目录。
- 下载或预览必须经过会话与组织权限校验。
- 限制允许的文件类型和大小。
- 删除批次时采用数据库标记与后台清理相分离的方式，避免部分失败造成记录与文件不一致。
- 默认保留原文件和结果，正式对外前再根据隐私与客户合同定义保留周期。

`FileStorage` 接口保证以后迁移到 S3、OSS 或 R2 时不影响审核领域逻辑。

## 12. 安全要求

- 删除生产网页版直连 AI 的路径；AI Base URL、Key 和模型只存在于 API 环境变量或服务器密钥配置。
- 不把密钥、密码、会话令牌、完整模型响应写入普通日志。
- 密码使用成熟的密钥派生函数哈希，不自行实现密码学：当前采用 Node 内置 `crypto.scrypt`（自描述格式 `scrypt$N$r$p$salt$hash`，便于日后增加 Argon2id 分支）。不选 Argon2id/bcrypt 库的原因是二者都需要原生编译，会让 `node:24-alpine` 的 `npm ci` 和以 `--ignore-scripts` 安装依赖的开发机失败，而本项目的登录频次用不到更硬的内存参数。
- 所有生产请求使用 HTTPS。
- 对登录和审核接口进行基础速率限制。
- API 校验请求体、文件签名、大小和数据库枚举值。
- Nginx 与 API 设置合理的上传大小、请求和上游超时。
- 数据库不直接暴露公网端口。
- 上传目录不可执行，并与应用代码目录分离。
- 为账号、规则和未来额度变更预留管理审计日志边界。

## 13. 错误处理

API 返回稳定错误码和安全的用户消息，内部异常细节只进入服务端结构化日志。

审核状态限定为：

- `pending`
- `processing`
- `completed`
- `failed`

若 API 进程在 `processing` 状态退出，启动恢复任务将超时任务转回 `pending` 或标记为可重试失败。首版不自动无限重试 AI 调用，避免重复计费；用户显式重试会创建一次有来源关联的新尝试。

文件写入成功但数据库事务失败时立即清理文件；数据库记录成功但执行失败时保留记录并展示失败原因。

## 14. 部署与资源策略

上线前在现有云服务器检查：

- 可用内存、swap 和磁盘。
- 当前两个官网及数据库的常态和峰值占用。
- 已用端口、Nginx 配置和证书管理方式。
- Docker 与 Docker Compose 可用性。

2 核 2G 低并发环境采用：

- 单个 API 实例。
- PostgreSQL 保守缓存配置和容器内存限制。
- 不部署 Redis 和独立 Worker。
- 前端静态资源由现有 Nginx 提供。
- 上传文件设置单文件和总磁盘配额。
- 配置 swap 只作为异常缓冲，不作为长期容量替代品。

备份至少包含 PostgreSQL 逻辑备份和上传目录，并复制到服务器之外。每日自动备份，定期执行恢复演练；仅生成备份但不验证恢复不算完成。

## 15. 测试策略

- 领域单元测试：审核状态转换、规则快照、错误映射和幂等行为。
- Repository 集成测试：使用隔离 PostgreSQL 验证组织范围、分页和事务。
- API 集成测试：登录、未授权访问、上传校验、提交审核、历史列表和详情。
- AI Provider 契约测试：模拟兼容 API 的成功、非 JSON、超时和限流响应。
- 前端组件测试：登录状态、批量审核状态、历史列表和详情导航。
- 端到端冒烟测试：登录 → 上传 → 审核 → 退出 → 重新登录 → 查看相同历史。
- 部署验证：容器重启后数据仍存在，备份可恢复，浏览器无法获得 AI Key。

新增生产行为遵循测试先行：先写会失败的行为测试，再实现最小代码使其通过。

## 16. 实施分解

该设计按以下独立里程碑实施，每个里程碑保持应用可验证：

1. **共享契约与前端网关边界**：提取审核领域类型，前端不再依赖具体 Electron API。
2. **API 骨架与 PostgreSQL**：健康检查、迁移机制、组织/用户/会话和初始化管理员。
3. **服务端审核**：上传、AI Provider、结果持久化和幂等请求。
4. **内部登录与历史 UI**：登录页、共享历史列表和详情。
5. **部署与运维**：Docker Compose、Nginx 示例、HTTPS、备份和恢复说明。
6. **安全迁移收尾**：关闭网页版客户端 AI Key 配置和直连路径，完成端到端验证。

不会在同一个提交中同时完成全部里程碑。每个里程碑都应有独立测试和回退边界。

## 17. 验收标准

- 两名不同内部用户可从不同电脑通过同一域名登录。
- 任一用户完成审核后，另一用户能从历史列表查看同一结果。
- 页面刷新、退出登录、API 或服务器重启后历史仍然存在。
- 浏览器资源、网络请求和 localStorage 中均不存在 AI Key。
- 未登录用户不能访问文件、审核接口或历史。
- 不能通过修改请求中的组织标识访问其他组织数据。
- 重复提交相同幂等键不会产生第二次审核任务。
- 原文件不能通过猜测公开 URL 下载。
- PostgreSQL 与上传目录完成自动备份，并成功执行一次恢复验证。
- 当前规则库、批量审核、PDF/AI 文件处理和结果展示能力在网页版继续工作。

## 18. 后续商业化演进

内部版稳定后，按独立设计逐步增加：

1. 邀请注册与组织管理。
2. 规则集服务端版本化和更细粒度角色权限。
3. 企业级追加式额度账本与管理员赠送次数。
4. 支付订单、回调幂等、退款与对账。
5. 对象存储、异步队列、并发限制和商业化运营后台。

这些能力复用本设计的组织边界、服务端审核、PostgreSQL 主数据、存储接口和 API 契约，不要求重写前端或审核领域。
