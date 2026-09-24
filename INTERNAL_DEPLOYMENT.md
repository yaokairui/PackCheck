# PackCheck 内部部署

服务器准备 `.env`（参考 `.env.internal.example`，不要提交真实密钥）。浏览器必须只访问一个公开 HTTPS 地址：外层 TLS Nginx 把该地址转发到宿主机 `127.0.0.1:8080`；`packcheck-web` 容器提供网页，并把同一地址下的 `/api/` 代理到 `packcheck-api:4310`。如果外层 Nginx 也在 Docker 网络中运行，则应转发到 `packcheck-web:80`。不要让浏览器直接访问 `:4310`，也不要把 `VITE_API_URL` 改成跨源绝对地址，否则同源登录 Cookie 不会生效。

把 `.env` 中的 `CORS_ORIGIN` 设为浏览器实际打开的完整公开地址（例如 `https://packcheck.example.com`，不带结尾 `/`），保持 HTTPS 部署的 `COOKIE_SECURE=true`；`SESSION_TTL_DAYS` 控制会话有效期，默认 14 天，可设 1–180 天。

启动：

```bash
docker compose --env-file .env -f docker-compose.internal.yml up -d --build
curl http://SERVER_IP:4310/api/health
docker compose --env-file .env -f docker-compose.internal.yml ps
docker compose --env-file .env -f docker-compose.internal.yml logs -f packcheck-api
```

`curl` 成功的样子：返回 `{"status":"ok","database":"ok"}`。

停止/重启：`docker compose --env-file .env -f docker-compose.internal.yml stop` / `restart`。
PostgreSQL 数据保存在 Docker volume `packcheck-internal-postgres`，备份示例：

```bash
docker compose --env-file .env -f docker-compose.internal.yml exec -T postgres \
  sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  > packcheck-$(date +%F).sql
```

## 登录与账号

系统现在要求登录后才能使用。所有人（内部同事和外部试用客户）都用**邮箱 + 密码**登录，注册时必须填一个**一次性邀请码**。不使用企业微信登录。

### 第一次部署：设置管理员账号

数据库里预置了一个不能登录的占位账号。第一次启动前，在服务器的 `.env` 里加上两行（`BOOTSTRAP_ADMIN_*` 的写法见 `.env.internal.example`）：

```
BOOTSTRAP_ADMIN_EMAIL=你的邮箱
BOOTSTRAP_ADMIN_PASSWORD=至少12位的密码
```

然后重启 API：

```bash
docker compose --env-file .env -f docker-compose.internal.yml restart packcheck-api
```

用上面这个邮箱和密码在浏览器打开 `https://packcheck.hdtjk.com` 登录。成功的标志：登录后左侧能看到**审核工作台、审核历史、共享规则、账号管理**四项。

**登录后务必回到 `.env` 删掉这两行，再执行一次上面的 restart。** 不删也不会造成危险（检测到已有真实密码时引导会自动跳过），但留着容易以后看错。

### 给同事或客户开账号

管理员登录后进入**账号管理**：

1. 填「用途备注」（例如 `客户 A 试用 7 天`）、选角色、填有效天数，点**生成**
2. 邀请码**只在生成后那一次显示**，立刻复制发给对方
3. 对方打开网址，选「使用邀请码注册」，填邀请码 + 邮箱 + 自己的密码即可，不需要你替他设密码
4. 一个邀请码只能用一次。对方不用了或试用期到了，在邀请码列表点**撤销**（已被使用的不能撤销）
5. 想停掉某个账号，在账号列表点**停用** —— 对方已打开的页面下一次操作就会被踢回登录页

角色区别：

| | 普通用户 | 管理员 |
|---|---|---|
| 上传审核 | 可以 | 可以 |
| 审核历史 | 只看自己提交的 | 看全部，可勾选「只看自己」 |
| 共享规则 | 看不到这个菜单 | 可查看和修改 |
| 账号管理 | 看不到这个菜单 | 可以 |

注意：**别人的审核记录、包装图片，普通同事之间互相看不到**。历史里出现别人的记录是不正常的，请检查是否有人被误设为管理员。

### 忘记管理员密码

没有自助找回，也**不能**靠再次设置 `BOOTSTRAP_ADMIN_*` 重置：系统一旦已有真实密码，引导会安全地跳过。请在服务器上按下面步骤直接替换为新的 scrypt 哈希，并撤销旧会话。

1. 打开 API 容器，输入至少 12 位的新密码。终端不会回显输入；只复制最后输出的一整行哈希，绝不把密码或哈希发到聊天工具：

```bash
docker compose --env-file .env -f docker-compose.internal.yml exec packcheck-api sh
printf '请输入至少 12 位的新密码：'
read -r -s NEW_PASSWORD
printf '\n'
export NEW_PASSWORD
node --experimental-strip-types --input-type=module -e "import { checkPasswordPolicy, hashPassword } from './apps/api/src/passwords.ts'; const password = process.env.NEW_PASSWORD ?? ''; const error = checkPasswordPolicy(password, ''); if (error) throw new Error(error); console.log(await hashPassword(password))"
unset NEW_PASSWORD
exit
```

2. 打开 PostgreSQL 终端，把 `新哈希` 和 `管理员邮箱`替换为实际值；两条 `UPDATE` 都显示 `UPDATE 1` 后再输入 `COMMIT`。若任一条不是 `UPDATE 1`，输入 `ROLLBACK`，核对邮箱后重试。

```bash
docker compose --env-file .env -f docker-compose.internal.yml exec postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

```sql
BEGIN;
UPDATE users
SET password_hash = '新哈希', updated_at = CURRENT_TIMESTAMP
WHERE email = '管理员邮箱';
UPDATE sessions
SET revoked_at = CURRENT_TIMESTAMP
WHERE user_id = (SELECT id FROM users WHERE email = '管理员邮箱')
  AND revoked_at IS NULL;
COMMIT;
\q
```

重新用新密码登录即可；旧浏览器页面会在下一次请求时回到登录页。

### Electron 安装包

`npm run build:electron:internal` 打出的桌面安装包只适用于**本地模式**（同事自己填 AI Key、不消耗公司额度）。服务端模式依赖浏览器同源 Cookie 登录，桌面安装包不支持这种方式 —— 需要用公司账号的同事请直接发网址。

## 内部网络安全说明

PackCheck API 当前通过宿主机 `4310` 端口提供服务，仅适用于公司局域网或 VPN 内部访问。

- 身份验证现在由 API 自己做（会话 Cookie + 每个请求校验），**不再依赖"只有内网能连上"这一层假设**
- 但仍然不要把 4310 直接暴露到公网：对外只发布 Nginx（它同时提供网页和 `/api/` 反向代理），这样会话 Cookie 才是同源的、`/api/auth/` 的限流才生效
- 如果服务器具有公网 IP，请通过防火墙或云服务器 Security Group 限制访问来源
- PostgreSQL 不应向局域网或公网开放端口
- AI API Key 仅保存在服务器 `.env` 中，不应放入 Electron 安装包或前端配置
- `CORS_ORIGIN` 只是浏览器侧的补充限制，**不是认证**：不带 `Origin` 头的请求（例如 curl）会跳过它，真正的边界是登录会话
- 会话凭据以 `HttpOnly; SameSite=Lax; Path=/api` Cookie 存放，数据库里只保存令牌的 SHA-256 摘要，不保存原文
- 通过 HTTPS 访问时保持 `COOKIE_SECURE=true`；若临时用 `http://` 本机预览，需改成 `false`，否则浏览器会静默丢弃 Cookie，表现为"登录了又回到登录页"
