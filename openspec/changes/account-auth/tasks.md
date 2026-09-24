## 1. 数据库与身份地基

- [x] 1.1 新增 `apps/api/migrations/007_auth_accounts.sql`：`invite_codes` 表（一码一号、可撤销、可过期）、预置账号提权为 `admin`、`users.last_login_at`、会话部分索引；全部语句幂等
- [x] 1.2 `apps/api/src/passwords.ts`：Node 内置 scrypt，自描述格式 `scrypt$N$r$p$salt$hash`，`verify` 用 `timingSafeEqual`，`verifyWithDummy` 抹平未知邮箱耗时，解析失败一律不可登录
- [x] 1.3 `apps/api/src/cookie.ts` + `apps/api/src/sessions.ts`：`HttpOnly; Path=/api; SameSite=Lax; Secure?`，令牌 `randomBytes(32)`，库中仅存 SHA-256 摘要，14 天 TTL + 过半才写的滑动续期，停用即撤销
- [x] 1.4 `apps/api/src/accounts.ts`：注册事务（查邮箱 → 建 user → 锁码 → 建 membership → 提交）、登录凭据查询、账号列表/更新、改密
- [x] 1.5 `apps/api/src/inviteCodes.ts`：生成（大写 hex，避免 0/O 混淆）、列表带状态、撤销、带守卫的原子认领
- [x] 1.6 `apps/api/src/bootstrap.ts`：`BOOTSTRAP_ADMIN_*` 引导首个管理员，检测到真实哈希即跳过，日志不含密码

## 2. 按人作用域

- [x] 2.1 新增 `apps/api/src/auditScope.ts`：`AuditScope { organizationId, userId, mode, privileged }` 与 `ownerCondition()`
- [x] 2.2 `auditHistory.ts` 各方法改为按调用传入 `scope`；列表/详情/图片/重命名对 `mode:'self'` 追加 `created_by_user_id`，两种模式都保留 `organization_id`
- [x] 2.3 后台作业写入（`markTaskProcessing`/`saveItemExtraction`/`completeTask`/`failTask`/`setTaskReview`）保留组织谓词但不加用户谓词；`interruptTasks` 仍全组织
- [x] 2.4 `auditFeedback.ts` 的读与写按人收窄（写落在 `INSERT…SELECT` 内，他人记录匹配不到行即静默不写）
- [x] 2.5 管理员列表 `LEFT JOIN users` 输出 `owner`，普通用户不输出

## 3. 路由与守卫

- [x] 3.1 `apps/api/src/auth.ts`：`config.access` 类型扩展、`registerAuthGuard`（默认 `'user'`，即默认拒绝）、`scopeFor`
- [x] 3.2 14 个既有路由逐个声明访问级别；`/api/rules*` 与 `/api/ai/test` 改为仅管理员
- [x] 3.3 新增 `/api/auth/{register,login,me,logout,password}` 与 `/api/admin/{invites,invites/:id/revoke,users,users/:id}`
- [x] 3.4 拒绝自我停用/自我降级；角色或状态变更后撤销该账号会话
- [x] 3.5 `apps/api/src/rateLimit.ts`：`ip + 邮箱` 维度滑动窗口，登录/注册 10 次/分钟
- [x] 3.6 `server.ts` 删除写死的 `internalContext`，改为按请求身份 + `systemScope` 供重启清理

## 4. 前端

- [x] 4.1 `src/authApi.ts`：统一 `credentials: 'same-origin'`、`AuthApiError`、`subscribeToUnauthorized`
- [x] 4.2 `serverAuditGateway.ts` 全部 11 处 fetch 带凭据；`readApiError` 遇 401 通知门禁
- [x] 4.3 `src/components/auth/auth-gate.tsx`：区分 loading / 未登录 / 已登录 / **连不上服务器**（不把网络故障误判成未登录）
- [x] 4.4 `src/components/auth/login-screen.tsx`：登录与邀请码注册双 tab，`?invite=` 深链预填并清理地址栏
- [x] 4.5 `App.tsx` 仅在 server 模式加门禁，本地模式行为不变
- [x] 4.6 `app-shell.tsx`：导航按角色隐藏"共享规则"、新增"账号管理"与退出登录
- [x] 4.7 `src/components/admin/admin-page.tsx`：邀请码生成/列表/撤销 + 账号停用启用/角色切换
- [x] 4.8 历史页管理员专属"只看自己"筛选与提交人列；CSV 导出列保持不变
- [x] 4.9 新增 `ui/alert.tsx`、`ui/select.tsx`

## 5. 测试

- [x] 5.1 API 新增：`passwords`、`sessions`、`inviteCodes`、`bootstrap`、`accounts`、`auditHistoryScope`、`authGuard`、`authRoutes`、`imageAccess`、`migrations-auth`
- [x] 5.2 新增 `test/helpers/testApp.mts`，`app.test.mts`(32) 与 `rules.test.mts`(2) 改用统一测试装配
- [x] 5.3 `migrations.test.mts` 的迁移数量改为从目录推导，避免以后每加一个迁移就白破一个测试
- [x] 5.4 前端新增 `authApi.test.mts`、`authUi.test.mts`
- [x] 5.5 `npm test` 111/111、`test:api` 243/245、`type-check`、`type-check:api`、`build` 通过

## 6. 部署与文档

- [x] 6.1 `docker-compose.internal.yml` 透传 `BOOTSTRAP_ADMIN_*`、`COOKIE_SECURE`、`SESSION_TTL_DAYS`
- [x] 6.2 `.env.example` / `.env.internal.example` 补新变量与本机 http 注意事项
- [x] 6.3 `nginx/web.conf` 增加 `/api/auth/` 限流（zone 声明在 server 块之外）
- [x] 6.4 `vite.config.mts` 增加开发期 `/api` 代理，使同源 Cookie 在本地也成立
- [x] 6.5 `INTERNAL_DEPLOYMENT.md` 新增"登录与账号"章节；把"CORS/VPN 是访问边界"改为"鉴权是边界，仍只经 Nginx 发布"
- [x] 6.6 `README.md` 两处"未提供认证/尚未接入登录鉴权"改写；开发命令改为 `VITE_API_URL=/api`
- [x] 6.7 设计文档 §12 记录 scrypt 取舍；`TODO.md` 勾掉对应项

## 7. 上线后仍需人工验证（本机无 Docker/Postgres，未能在此完成）

- [ ] 7.1 在装有 Docker 的机器上跑 `docker compose -f docker-compose.dev.yml up -d` + `npm run dev:api`，确认 `007_auth_accounts.sql` 真实执行通过
- [ ] 7.2 走 `INTERNAL_DEPLOYMENT.md` 的引导流程，确认首个管理员能登录、引导变量删除后仍有效
- [ ] 7.3 用两个账号互相验证：历史列表、任务详情、图片 URL、重命名、反馈均拿不到对方的数据
- [ ] 7.4 `curl`（不带 Origin、不带 Cookie）验证 `/api/audit-tasks` 返回 401，证明边界不是 CORS
- [ ] 7.5 验证邀请码并发双用时只有一个成功
- [ ] 7.6 停用账号后确认其已打开页面的下一次请求即被踢回登录页
- [ ] 7.7 回归：不带 `VITE_AUDIT_MODE` 启动，确认本地模式无登录页、localStorage 行为不变
