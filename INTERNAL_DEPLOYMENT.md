# PackCheck 内部部署

服务器准备 `.env`（参考 `.env.internal.example`，不要提交真实密钥），启动：

```bash
docker compose --env-file .env -f docker-compose.internal.yml up -d --build
curl http://SERVER_IP:4310/api/health
docker compose -f docker-compose.internal.yml ps
docker compose -f docker-compose.internal.yml logs -f packcheck-api
```

停止/重启：`docker compose -f docker-compose.internal.yml stop` / `restart`。PostgreSQL 数据保存在 Docker volume `packcheck-internal-postgres`，备份示例：

```bash
docker compose -f docker-compose.internal.yml exec -T postgres pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" > packcheck-$(date +%F).sql
```

打包电脑设置 `VITE_API_URL=http://SERVER_IP:4310`，执行 `npm run build:electron:internal`，安装包输出到 `release/`。同事只需安装包，不需要 Node.js、Docker 或 AI API Key。
