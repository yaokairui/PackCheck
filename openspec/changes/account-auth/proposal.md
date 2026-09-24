## Why

`packcheck.hdtjk.com` 目前没有任何身份验证。唯一的防线是 `apps/api/src/app.ts` 里的 CORS 检查，而它对**不带 `Origin` 头的请求完全跳过**，因此任何人用 curl 就能提交审核消耗公司 AI 额度、读取全部审核历史（含别家公司的包装图与产品名）以及整套内部合规规则库。`INTERNAL_DEPLOYMENT.md` 原先把"公司 LAN / VPN"当作访问边界，而产品现在要给外部客户开账号自己登录试用，这个前提不再成立。

数据库地基其实已经存在：`001_initial.sql` 已建立 `organizations`、`users`（含 `password_hash`）、`memberships`（role）、`sessions`（`token_hash`、`expires_at`、`revoked_at`），且 `audit_batches` / `audit_items` 已带 `created_by_user_id`。缺的只是请求时身份 —— `apps/api/src/server.ts` 把身份写死成迁移预置的那一个账号。

## What Changes

- 增加登录会话：邮箱 + 密码，注册必须使用**一次性邀请码**（一码一号、可设有效期）。不引入企业微信、SSO 或 JWT。
- API 增加**默认拒绝**的鉴权 hook（`onRequest`，路由以 `config.access` 声明 `public`/`user`/`admin`，未声明即受保护），并新增 `/api/auth/*` 与 `/api/admin/*` 路由。
- 审核历史改为**按登录用户隔离**：普通用户只能看到、打开和修改自己提交的记录，访问他人记录返回 404（不泄露 id 是否存在）；管理员可看全部并带提交人列，可勾选"只看自己"。
- 历史图片/缩略图读取按同一作用域校验，使泄露的图片 URL 在无有效会话时无效。
- 共享规则库整页改为**仅管理员**可访问（读、写都限管理员）。审核仍按规则执行，因为规则在服务端拼入 prompt，客户端从不需要读取它。
- 迁移预置账号通过 `BOOTSTRAP_ADMIN_*` 环境变量引导出第一个可用管理员；所有既有历史记录自然归属于该管理员。
- 密码使用 Node 内置 `crypto.scrypt` 哈希（不新增原生依赖）；会话令牌只在响应中出现一次，库中仅存 SHA-256 摘要。
- 凭据以 `HttpOnly; SameSite=Lax; Path=/api` 同源 Cookie 传递；`/api/auth/` 在 Nginx 层增加限流，API 进程内对登录/注册做 `ip+邮箱` 维度的最小限流。

## Capabilities

### New Capabilities

- `account-auth`: 邀请码注册、登录会话、角色权限、管理员账号与邀请码管理，以及"默认拒绝"的路由保护边界。

### Modified Capabilities

- `audit-history-metadata`: 受限 PATCH 的访问边界从"沿用既有历史 API 边界 + 组织隔离"改为"已认证会话 + 组织**与按人**作用域"，并移除"本变更不得新增登录/会话"的限制（该限制描述的是当时那次变更的范围，现由本变更取代）。
- `audit-image-archive`: 图片读取边界同上，增加"无有效会话或跨用户访问返回安全 not-found"的场景。

## Impact

- API：`apps/api/src/{app,server,config,auth,accounts,inviteCodes,sessions,cookie,passwords,bootstrap,auditScope,rateLimit}.ts`、`auditHistory.ts`、`auditFeedback.ts`（store 方法增加按调用传入的 `AuditScope`）。
- 数据库：新增 `007_auth_accounts.sql`（`invite_codes`、预置账号提权、`users.last_login_at`、会话索引）。`rules` 表**不**增加 `organization_id`。
- 前端：`src/{App.tsx,authApi.ts,serverAuditGateway.ts}`、`src/components/auth/*`、`src/components/admin/*`、`app-shell.tsx`、`history/task-history-page.tsx`。
- 部署：`docker-compose.internal.yml`、`.env.example`、`.env.internal.example`、`nginx/web.conf`、`vite.config.mts`（开发期 `/api` 代理）、`INTERNAL_DEPLOYMENT.md`、`README.md`。
- 破坏性：上线后所有既有调用方在引导出管理员之前会收到 401；SPA 与 API 必须同批部署。

## Non-goals

密码找回、按人 AI 额度计量、账号操作审计日志、企业微信登录、每客户独立规则库、多租户组织开通、Electron 桌面端登录。
