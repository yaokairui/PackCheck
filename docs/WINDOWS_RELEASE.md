# Windows 内部安装包发布

Windows 安装包由 GitHub Actions 在 `windows-latest` runner 上生成，本地不需要 Windows 电脑。

## 首次配置

在 GitHub 仓库进入 **Settings → Secrets and variables → Actions → Variables**，新增仓库变量：

- 名称：`VITE_API_URL`
- 值：员工电脑可访问的 PackCheck API 绝对地址，例如 `https://packcheck.example.com`

该变量会写入客户端构建产物，因此只能填写公开的服务地址，不能包含 API Key、密码、令牌或 URL 凭据。构建脚本会固定使用 server audit mode，并拒绝空地址、localhost 和非 HTTP(S) 地址。

## 生成安装包

可以通过以下任一方式触发 `.github/workflows/build-windows-electron.yml`：

1. 在 GitHub 仓库的 **Actions → Build Windows Electron → Run workflow** 手动运行。
2. 推送形如 `v0.1.0` 的版本 tag。

工作流会安装锁定依赖、运行 renderer 测试和类型检查，然后执行：

```bash
npm run build:electron:internal
```

构建完成后，从对应 Actions run 的 **Artifacts** 区域下载 `PackCheck-Windows-*`。Artifact 中包含 `release/` 目录生成的 NSIS `.exe` 安装包，保留 14 天。

## 发布前验证

每次修改 `VITE_API_URL` 后都必须重新构建安装包。发布给员工前，至少在一台真实 Windows 电脑验证：

1. 安装并打开 PackCheck。
2. 上传一张真实包装图片并完成审核。
3. 查看共享历史，保存一次人工反馈并导出单条 JSON。
4. 关闭并重新打开客户端，确认历史和反馈仍能读取。

当前安装包未配置 Windows 代码签名，系统可能显示 SmartScreen 警告。内部测试人员应从受信任的公司渠道下载安装包并核对来源；正式扩大分发前应再规划代码签名。
