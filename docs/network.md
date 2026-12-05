# 网络与代理

在设置 → 网络与代理调整 Island 的公网连接。配置保存在应用数据目录的 `network.json`。密码保存在 Windows 凭据管理器，按应用标识、代理端点和用户名隔离。配置导出只包含代理设置。

## 模式与优先级

- **跟随系统**：先读 `HTTPS_PROXY`、`HTTP_PROXY`、`ALL_PROXY`（同时接受小写），再读 Windows `Internet Settings` 的 `ProxyEnable` / `ProxyServer`，都没有时直连。
- **自定义代理**：HTTP CONNECT、HTTPS CONNECT、SOCKS5。地址只接受主机和端口，不接受 URL、路径或凭据。
- **不使用应用层代理**：只关闭 Island 自己的代理；系统 VPN/TUN 仍可接管流量。

绕过规则合并 `NO_PROXY` / `no_proxy` 与 Windows `ProxyOverride`。环回、私有地址和 `.local` 始终直连。PAC/WPAD 不执行；检测到 `AutoConfigURL` 时设置页会明确提示。系统代理中的用户名密码不在 Windows 公开 API 中，自动模式只使用环境变量 URL 中的凭据；需要认证时请选择自定义模式。

## 出口覆盖

| 出口 | 路由 |
|---|---|
| LLM、模型列表、翻译 | 统一 reqwest client builder |
| 联网搜索（DeepSeek/Tavily/Brave/Firecrawl） | 统一 reqwest client builder |
| GitHub updater 检查与下载 | 解析后的代理 URL 交给 Tauri updater；签名仍由 updater 校验 |
| IMAP（Gmail、QQ、163 等） | 自定义 SOCKS5 / HTTP CONNECT 隧道，隧道内再做原生 TLS，保留目标主机名/SNI；IDLE 中断仍作用于底层 socket |
| DSH、Kimi Code、Z Code、WorkBuddy、Relay 额度 | 统一 reqwest client builder |
| Magpie、Antigravity 本机端点 | 强制直连 |
| LocalSend、Everything、Agent 本机审批、OAuth loopback | 直连，不进入代理路由 |
| 外部 helper/CLI 自行发起的请求 | 不受 Island 控制，需由该工具自己的网络设置决定 |

当前源码没有 SMTP 发信命令，因此未新造 SMTP。未来接入 465/587 时应复用同一隧道适配。

## 生效时间

HTTP 客户端在每次请求时读取配置，保存后新请求立即使用新路线。已建立的邮件 TLS/IDLE 连接不会被打断，会在下一次重连时应用新配置；设置页会显示这一说明。

## 检测边界

设置页分别检测 GitHub 更新清单、已配置的 LLM 根地址、当前首选搜索源和 `imap.gmail.com:993` TLS 欢迎消息。检测不发送邮件正文、提示词、密钥或付费模型请求；HTTP 非 2xx 可能仍证明代理/TLS 可达，只有连接、代理认证、上游不可用等明确失败才报告失败。
