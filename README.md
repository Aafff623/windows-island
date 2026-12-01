# AI Native Island

Windows 优先的轻量 AI Native 灵动岛：把 AI Agent、日程、消息、AI 快捷窗口和文件传输收在一个随用随开的悬浮入口里。

> 当前是个人二开的工作版本，产品名 `AI Native Island` 与包名 `ai-native-island` 为临时名称。它基于 [flyl1u/fly-island](https://github.com/flyl1u/fly-island)（GPL-3.0）演进，已移除上游自动更新与插件市场。

## 五个入口

| 入口 | 内容 |
|---|---|
| Agent | 外部 Coding Agent 会话、状态、额度与岛上审批；个人 AI 管家（后续阶段） |
| 日程 | 待办、每日笔记、日历与日期范围 |
| 消息 | 微信、QQ、邮箱、Telegram、钉钉、飞书、企业微信 |
| AI | 翻译、问答、概念解释共用一个轻量窗口（后续阶段接入统一 LLM） |
| 传输 | LocalSend 局域网收发（当前为占位页，下一阶段接入官方 Rust Core） |

设置独立存在，包含通用、外观、日程、消息、翻译、Agent 与 LLM 供应商等页面。

## 开发

```powershell
pnpm install
pnpm tauri dev
```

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
- `docs/handoff/`：二开需求与实施手册
- `tests/`：前端单元测试、脚本测试和浏览器回归页

## 许可

本项目沿用上游 GPL-3.0，并保留第三方组件的许可证与署名；详见 `LICENSE`、`docs/third-party-licenses.md` 与各资源目录中的许可证文件。
