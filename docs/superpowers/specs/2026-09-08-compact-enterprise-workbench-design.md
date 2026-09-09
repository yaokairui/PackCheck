# PackCheck 紧凑型企业工作台设计

## 目标

将现有单页 Demo 重构为适合 1200×800 Electron 窗口的企业包装合规工作台，不改变后端 API、数据库、AI 调用或审核契约。

## 视觉系统

- 色彩：`slate-50` 工作区、白色面板、`slate-900` 主文字、`slate-500` 次文字、`indigo-600` 主操作；green/amber/red 仅表达状态。
- 字体：优先系统无衬线字体，数据列使用 tabular figures，修正文本使用等宽字体。
- 间距：4/8px 节奏，面板圆角 8–12px，边框代替大阴影。
- 动效：150–200ms 的颜色/透明度过渡，支持 `prefers-reduced-motion`。
- 图标：统一 Lucide 线性图标，不用 emoji 表达结构或状态。

## 信息架构

```text
├─ 顶部栏：PackCheck / 连接状态 / legacy 设置
├─ 窄侧边栏
│  ├─ 审核工作台
│  ├─ 审核历史（server mode）
│  └─ 共享规则 / 审核规则
└─ 主内容
   ├─ 页标题与主操作
   └─ 页面内容面板
```

`App.tsx` 保留业务状态、文件处理和 gateway 调用，只把展示拆成 `components/audit`、`components/history`、`components/rules` 与通用 `components/ui`。页面切换使用 App 内部 state，不引入 Router。

## 页面行为

### 审核工作台

页首说明支持格式；上传区支持点击选择与 drag/drop，两者调用同一文件处理入口。队列按文件顺序展示缩略图、名称、状态和查看操作；批量栏显示完整状态计数。结果区在桌面窗口为左预览、右结果，较窄屏幕改为纵向。违规、建议、修正文本和通过状态使用结构化分组，复制结果用非阻塞 toast。

### 审核历史

只在 server mode 显示。搜索、状态筛选、刷新和 CSV 导出位于页首工具栏。数据使用语义化 Table；行操作打开 Dialog。历史成功结果通过现有 `parseAuditResult` 转换后复用结构化结果组件，失败记录显示可恢复错误信息，不直接暴露 JSON。

### 规则库与设置

规则默认为紧凑卡片列表，显示名称、说明、级别、来源与启用状态。新建/编辑使用 Dialog。server mode 允许编辑 builtin，custom 的“删除”仍通过从当前列表移除并由现有保存逻辑转为停用；409 显示冲突提示。legacy mode 在独立设置 Dialog 保留 Base URL、API Key、Model 和自定义要求；server mode 不渲染这些字段。

## 可访问性与验收

- 所有图标按钮有可访问名，装饰图标 `aria-hidden`；状态不仅依赖颜色。
- 可见 focus ring，Dialog 支持 Escape 和焦点约束，页面切换后主标题可被辅助技术识别。
- 关键操作在 1200×800 无水平滚动，Dialog 内容高度受窗口限制并可滚动。
- 现有图片/PDF/AI、顺序审核、重试、历史、CSV、共享规则、版本冲突、导入导出与 server/legacy 语义不回归。

