# PackCheck 内部部署

服务器准备 `.env`（参考 `.env.internal.example`，不要提交真实密钥），启动：

```bash
docker compose --env-file .env -f docker-compose.internal.yml up -d --build
curl http://SERVER_IP:4310/api/health
docker compose --env-file .env -f docker-compose.internal.yml ps
docker compose --env-file .env -f docker-compose.internal.yml logs -f packcheck-api
```

停止/重启：`docker compose --env-file .env -f docker-compose.internal.yml stop` / `restart`。
PostgreSQL 数据保存在 Docker volume `packcheck-internal-postgres`，备份示例：

```bash
docker compose --env-file .env -f docker-compose.internal.yml exec -T postgres \
  sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  > packcheck-$(date +%F).sql
```

打包电脑设置 `VITE_API_URL=http://SERVER_IP:4310`，执行 `npm run build:electron:internal`，安装包输出到 `release/`。同事只需安装包，不需要 Node.js、Docker 或 AI API Key。

## 内部网络安全说明

PackCheck API 当前通过宿主机 `4310` 端口提供服务，仅适用于公司局域网或 VPN 内部访问。

- 不要将 4310 端口直接暴露到公网
- 如果服务器具有公网 IP，请通过防火墙或云服务器 Security Group 限制访问来源
- PostgreSQL 不应向局域网或公网开放端口
- AI API Key 仅保存在服务器 `.env` 中，不应放入 Electron 安装包或前端配置
- CORS 不是身份认证，当前内部版依赖公司 LAN / VPN 作为访问边界