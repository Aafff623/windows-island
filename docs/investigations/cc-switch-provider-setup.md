# CC Switch 供应商配置调研

源码基线为 `farion1231/cc-switch` 的 [`ac987877`](https://github.com/farion1231/cc-switch/tree/ac987877204a8e52a35b67fa0a53925132a144a0)。该快照使用 [MIT 许可证](https://github.com/farion1231/cc-switch/blob/ac987877204a8e52a35b67fa0a53925132a144a0/LICENSE)。小岛按照现有组件和主题独立实现，用户提供的两张截图用于核对入口、层级和表单顺序。

## CC Switch 如何组织配置

| 环节 | 源码行为 | AI Native Island 首版 |
| --- | --- | --- |
| 选择供应商 | 目录按类别筛选，可搜索名称和网址。存在自定义入口，部分预设还有版本选择，切换到表单后仍可更换预设。 [目录源码](https://github.com/farion1231/cc-switch/blob/ac987877204a8e52a35b67fa0a53925132a144a0/src/components/providers/forms/ProviderPresetSelector.tsx) | 保留搜索、模型厂商、第三方平台、本地服务和自定义入口。一个供应商可以保存多套配置，用各自的名称和 ID 区分。 |
| 形成配置 | 表单根据目标应用生成不同配置，预设带协议、默认字段和候选地址。部分认证、路由及协议选项随应用和供应商变化。 [表单源码](https://github.com/farion1231/cc-switch/blob/ac987877204a8e52a35b67fa0a53925132a144a0/src/components/providers/forms/ProviderForm.tsx) · [Claude 预设](https://github.com/farion1231/cc-switch/blob/ac987877204a8e52a35b67fa0a53925132a144a0/src/config/claudeProviderPresets.ts) | 按名称、认证、地址、模型排列。小岛现有的四个 AI 模式都消费同一个 Chat Completions 接口，默认供应商和当前会话的供应商选择照常生效。 |
| API Key | 第三方配置会因目标协议而使用不同密钥字段、身份验证头或请求头配置。 [模型服务源码](https://github.com/farion1231/cc-switch/blob/ac987877204a8e52a35b67fa0a53925132a144a0/src-tauri/src/services/model_fetch.rs) | 首版支持 Bearer API Key 和免认证。密钥存 Windows 凭据管理器，前端只存配置和密钥是否存在。带查询参数或内嵌凭据的 URL 不通过表单；HTTP 仅用于本机。 |
| 账号登录 | Codex 浏览器登录含 PKCE 和本机回调；GitHub Copilot 使用设备码并进行账号和模型解析；xAI 有自己的 OAuth 命令。截图里的「需要路由」对应应用转换场景。 [Codex](https://github.com/farion1231/cc-switch/blob/ac987877204a8e52a35b67fa0a53925132a144a0/src-tauri/src/proxy/providers/codex_oauth_auth/browser.rs) · [Copilot](https://github.com/farion1231/cc-switch/blob/ac987877204a8e52a35b67fa0a53925132a144a0/src-tauri/src/proxy/providers/copilot_auth.rs) · [xAI](https://github.com/farion1231/cc-switch/blob/ac987877204a8e52a35b67fa0a53925132a144a0/src-tauri/src/commands/xai_oauth.rs) | 真实账号登录单独立项。每个供应商需要为小岛可用的授权客户端、生产 API 的授权范围、回调或轮询、令牌续期与登出、凭据归属和协议测试。首版界面只展示可完成的认证方式。 |
| 找模型和实测 | 会尝试导出模型目录，也有独立流式检查。添加时可以保留候选端点。 [模型服务](https://github.com/farion1231/cc-switch/blob/ac987877204a8e52a35b67fa0a53925132a144a0/src-tauri/src/services/model_fetch.rs) · [流检查](https://github.com/farion1231/cc-switch/blob/ac987877204a8e52a35b67fa0a53925132a144a0/src-tauri/src/services/stream_check.rs) · [保存入口](https://github.com/farion1231/cc-switch/blob/ac987877204a8e52a35b67fa0a53925132a144a0/src/components/providers/AddProviderDialog.tsx) | 从同一 API 根地址按需请求 `/models`，可手填模型。测试发送一次短模型请求并验证响应结构，编辑态测试只使用本次配置；保存和测试分别执行。保存页保留单一地址。 |

## MVP 边界

- 预设是输入起点。请求地址和模型 ID 都可编辑，已有配置通过原 ID 和凭据继续工作。带密钥的配置更改请求地址前，先移除原密钥或新建配置。
- 模型列表返回的 ID 不代表都能用于 Chat Completions。模型名、认证和实际响应由连接测试确认。连接测试使用非流式请求，不对工具调用或流式生成作保证。
- 首版按用户明确选择的地址连接。候选地址、测速、自动切换、自定义请求头和非兼容协议需要单独设计授权范围、走错端点时的行为及对应验证。

## 完整目录同步

同一源码快照的 Claude Code 目录包含 144 条可见预设，小岛收录全部条目和地区、套餐变体，另有自定义入口。117 个独立品牌图标随应用打包，账号类供应商显示名称、品牌和接入状态。

地址采用同名 OpenCode 预设明确声明的 `@ai-sdk/openai-compatible` 接口、Pi 预设的 `openai-completions` 接口，以及小岛已有接口和少量显式 Chat Completions 预设。78 条预填地址。其余条目需要用户填写兼容地址，或等待相应账号登录与协议支持。目录不把其他协议的地址改写成推测的 Chat Completions 地址。供应商预设不带推广链接、代理设置或密钥。既有配置和旧翻译迁移继续使用保存的地址和凭据。
