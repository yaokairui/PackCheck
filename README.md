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

## 安装与运行

1. 安装依赖：
```bash
npm install
```

2. 配置 API Key：
创建 `.env` 文件：
```
DEEPSEEK_API_KEY=your_api_key_here
```

3. 开发模式：
```bash
npm run dev
```

4. 构建：
```bash
npm run build
npm run build:electron
```

## 使用说明

1. 点击"选择包装图片"上传产品包装照片
2. 点击"开始审核"等待 AI 分析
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
│   ├── main.tsx      # 入口
│   └── index.css     # 全局样式
├── package.json
├── vite.config.ts
└── tsconfig.json
```
