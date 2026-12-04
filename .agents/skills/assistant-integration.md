# AI 助手开发规范

- 项目技能来自 Vercel `vercel/ai@67f696fb5743cda65670aeb6cbcc1b4994abdce2` 和 `vercel/ai-elements@ca8be600bfd01b3131f9bf6134b51602a71f4374`。AI Elements 保留 Conversation、Message、Prompt Input、Reasoning、Tool 的参考。
- 流式请求和凭据沿用 Rust 与 Windows 凭据管理器。前端按请求 ID 接收数据，工具往返有轮数与调用上限，停止时取消模型流和搜索。调试日志排除凭据、用户正文和供应商敏感参数。
- 使用 Vercel AI SDK 的包级 API 时，按安装版本查文档。当前桌面流程使用现有 Tauri 通道，界面参考 AI Elements 的对话跟随、思考折叠、工具状态和输入行为，使用项目现有组件及 CSS token。
- 打开独立窗口时保留草稿和会话身份。验证发送、取消、失败重试、工具结果、历史恢复、窄窗口以及置顶前后的可访问状态。优先使用 `translation-window`、`assistant-web-search` 回归页。
