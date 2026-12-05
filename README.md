# AI Native Island

AI Native Island 是面向 Windows x64 的轻量桌面灵动岛，集中展示 Agent 会话、待办、文件传输、AI 助手、消息和授权码。

基于 [flyl1u/fly-island](https://github.com/flyl1u/fly-island)（GPL-3.0）独立维护，从 `v0.0.1` 开始使用自己的版本号。

[下载 Windows x64 EXE 安装包](https://github.com/Aafff623/windows-island/releases/latest)

## 顶栏入口

| 入口 | 内容 |
|---|---|
| Agent | 外部 Coding Agent 会话、状态、额度与岛上审批 |
| 日程 | 待办、每日笔记、跨日任务、日历单日与日期范围；提醒由 Rust 后台调度 |
| 消息 | 微信、QQ、邮箱、Telegram、钉钉、飞书、企业微信；按运行/待处理三梯队稳定排序 |
| AI 助手 | 问答、翻译、概念解释和联网搜索，可展开为独立窗口 |
| 传输 | 官方 LocalSend Rust Core：局域网发现、HTTPS 发送/接收、进度与拖拽入岛 |
| 授权码 | 通过独立安装的 Ente CLI 按需查看和复制动态验证码 |
| 搜索 | 本机 Everything 文件检索、可编辑的 AI 查询和独立搜索窗口 |

## 安装和搜索

从 `v0.0.1` 升级时，用新版本的 x64 安装包覆盖安装即可；原有配置与数据目录会保留。

搜索依赖正在运行的 [Everything](https://www.voidtools.com/downloads/)，Island 内置哈希校验后的官方 x64 SDK，通过本机 IPC 检索文件名、路径和后缀，并支持 `dm:today`、`size:>=2kb` 等 Everything 条件。AI 模式会把输入文字发送给默认模型，只接受受支持条件的 JSON 转换结果，再显示成可编辑的本地查询。Island 不建立自己的索引，也不捆绑 Everything 本体。

顶栏齿轮左侧的下载按钮会检查更新，提供更新说明、下载进度、取消与重试；安装包通过 Tauri 签名验证后，才由你确认进入 Windows 安装界面。应用内更新只适用于由本仓库发行配置构建的版本。

设置独立存在，包含通用、外观、日程、消息、翻译、Agent 与 LLM 供应商等页面。
设置还提供统一的「网络与代理」页：跟随系统、自定义 HTTP/HTTPS/SOCKS5 或仅应用直连，并分别检测更新、AI、搜索和 Gmail IMAP。

## 开发

```powershell
pnpm install
pnpm tauri dev
```

`pnpm tauri dev` 从 `localhost:1420` 加载源码，运行 `target/debug` 下的 **AI Native Island (Dev)**。调试版使用 `com.ainativeisland.app.dev` 和独立的数据目录，默认放在屏幕顶部偏右，并允许手动调整位置。开发服务绑定 IPv6 回环，Pane 可继续使用 `127.0.0.1:1420`。启动脚本只重启当前工作区的调试程序。

已安装的 **AI Native Island** 使用 `com.ainativeisland.app` 和内置前端，开机自启动由安装版管理。`pnpm build` 和 `pnpm tauri build --no-bundle` 用于本地验证，发布流程见 [更新与发布](docs/updater.md)。

常用检查：

```powershell
pnpm check          # 类型检查 + 回归页类型 + lint + 行数 + 单元测试
pnpm build          # 前端构建
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri build --no-bundle
```

## 目录

- `src/`：React 前端，`windows/` 是窗口组合，`features/` 是领域逻辑
- `src-tauri/src/`：Tauri 命令、后台服务和 Win32/WinRT 封装
- `src-tauri/vendor/localsend-core/`：固定的官方 LocalSend Rust Core（Apache-2.0，许可证随目录保留）
- `docs/handoff/`：二开需求与实施手册
- `tests/`：前端单元测试、脚本测试和浏览器回归页

## 许可

本项目沿用上游 GPL-3.0，并保留第三方组件的许可证与署名；详见 `LICENSE`、`docs/third-party-licenses.md` 与各资源目录中的许可证文件。
