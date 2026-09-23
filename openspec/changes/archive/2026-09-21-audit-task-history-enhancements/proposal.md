## Why

任务审核目前由一次长时间的 `POST /api/audits` 完成，前端只能显示“审核中”，无法表达逐图识别进度，也无法可靠地恢复或观察失败任务。历史任务已经保存批次、文件和识别状态，但原图仍使用占位 storage key，产品名称不可编辑，历史页面也无法查看持久化图片。现在需要把审核过程与历史档案提升为可追踪、可维护且可持久化的产品能力，同时保持现有 AI 结果合同和识别逻辑不变。

## What Changes

- 将 task-form 提交改为 HTTP 202：先创建任务/批次并返回 `batchId` 与 `pending` 状态，由 API 进程内后台任务按现有逐文件顺序推进识别与综合审核；前端复用 `GET /api/audit-tasks/:id` 轮询，不新增重复 status endpoint。legacy 单图片 `/api/audits` 同步合同保持不变。
- 增加明确的批次与文件进度状态，表达创建、逐张识别 `completed/total`、综合审核、完成和失败；综合审核没有真实百分比时使用 indeterminate，完成后才显示 100%。
- 增加受限的历史任务 PATCH API，仅修改 `display_product_name` override；原始 `product_name` 保留为审核输入且不可被历史编辑覆盖。列表、详情、搜索使用 `COALESCE(display_product_name, product_name)`，清空 override 恢复原始名称，继续执行 200 字符限制；修改不触发 AI 或重审。
- 为新任务保存 API 实际接收并用于审核的图片字节，使用不可预测 storage key 和 API 持久化目录；前端 PDF/PDF-compatible AI 转换后的第一页 PNG 才是历史保存对象；旧记录的占位 key/缺失文件继续可读。
- 增加安全的历史图片缩略图与原图读取接口；历史列表显示代表图，详情按审核依据/包装图片显示缩略图并支持大图和多图导航。
- 为 Docker API 增加独立图片持久化 volume，并补充 API、存储、兼容性、前端和部署测试。

## Capabilities

### New Capabilities

- `audit-task-progress`: 可轮询的审核任务生命周期、逐文件进度和失败语义。
- `audit-history-metadata`: 历史任务可编辑产品名称的受限 API 与展示一致性。
- `audit-image-archive`: 审核原图持久化、缩略图缓存、安全读取和 Docker 持久化。

### Modified Capabilities

- None. 当前 `openspec/specs/` 没有既有 capability spec；以上为新增行为合同。

## Impact

- API：`apps/api/src/app.ts`、`auditHistory.ts`、`config.ts`、`server.ts`、相关服务与测试。
- 数据库：新增迁移字段/索引，兼容现有 `audit_batches`、`audit_items` 数据。
- 文件系统与部署：API 图片存储目录、缩略图策略、`docker-compose.internal.yml` volume 与环境配置。
- Web：`src/serverAuditGateway.ts`、审核工作台、历史列表和详情组件。
- AI 审核调用、识别算法和已有审核结果 JSON 合同不变；本 change 不新增登录、session、认证系统，沿用现有 internal organization/user context 与历史 API 的访问边界。
