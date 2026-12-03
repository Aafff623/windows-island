# AI Native Island 二开交付与 Codex 深度 Review Handoff

> 生成时间：2026-12-03  
> 仓库：`D:\code\fork\windows-island`  
> 分支：`chore/dynamic-mode-governance`  
> 当前 HEAD：`d0c9b1f feat(todos): date-range tasks, parallel timers, archive and Linear view`  
> 工作区状态：生成本文档前为 clean  
> 目标读者：Codex / 其他本地 Coding Agent

> 2026-12-03 已完成代码审查和修复。本页前九节保留原始交接证据，当前结论和剩余验收见 [第 10 节](#10-2026-12-03-审查收尾)。

---

## 0. 一句话结论

产品功能已经按 `docs/handoff/IMPLEMENTATION_HANDBOOK.md` 收敛到五个入口，并完成了从 Phase 0 到 Phase 5 的主体实现：消息队列、日程与提醒、统一 LLM 与多模式 AI 窗口、LocalSend 文件传输、文件中转恢复、品牌与瘦身。

**开发层面基本收口；验收层面还没有到“全部真实环境验证完成”的程度。** 真实手机双向 LocalSend、真实 LLM Key、跨午夜延期、Typora 关联等仍需要实机/实账号确认。

本次 handoff 的目的：让 Codex 不只看“做完了什么”，而是重点审查**实现是否可靠、是否偏离手册、是否有隐藏回归、哪些结论只是静态验证**。

---

## 1. 本次工作的两部分

### 1.1 Harness / Skill 治理

- 将 Dynamic Mode 及其 5 个 domain router（dev / research / office / design / evolve）安装到共享 canonical 路径 `~/.agents/skills`。
- 接入 ZCode：`~/.zcode/skills` 指向 canonical 路径。
- 接入 Codex：`~/.codex/skills` 下为每个 skill 建立 junction。
- 接入 Claude Code：`~/.claude/skills` 使用软链；当时因账号额度无法完成真实调用验证。
- 项目侧采用 **Basic + Matt 两层**，没有启用 Yetone 层。
- 建立项目治理文件：
  - `AGENTS.md` 的 temp 规则与 `## Agent Skills`
  - `docs/agents/issue-tracker.md`
  - `docs/agents/domain.md`
  - `docs/agents/triage-labels.md`
  - `temp/` 与 `/temp/` 忽略规则
- 说明：Claude Code 的发现链路和真实调用是两件事；审查时若环境可用，应单独验证，不要把“配置存在”写成“已验证可用”。

### 1.2 Fly Island 二开（主体）

产品临时名 **AI Native Island**，包名/标识：

- 产品名：`AI Native Island`
- 包名：`ai-native-island`
- identifier：`com.ainativeisland.app`
- 可执行文件在开发构建中仍是 `fly-island.exe`（历史命名，未改 bin 名）
- 上游自动更新已关闭：`endpoints: []`，公钥为空
- 五个业务入口：Agent、日程、消息、AI 快捷窗口、文件传输
- 设置独立

---

## 2. 提交记录

从 `28387be`（Phase 1 收尾）之后的本轮主要提交：

| 提交 | 内容 |
|---|---|
| `3bfbdfe` | feat(core): message source queue and native todo reminders |
| `0c4f7c7` | feat(ai-transfer): unified LLM window and LocalSend LAN transfer |
| `284601b` | feat(transfer): restore the file shelf beside LAN transfer |
| `4312727` | feat(transfer): two-column LAN view, receive history and clipboard handoff |
| `1b4a549` | docs(transfer): record history and clipboard contracts |
| `d0c9b1f` | feat(todos): date-range tasks, parallel timers, archive and Linear view |

Diff 规模（`28387be..d0c9b1f`）：221 files changed，约 28,811 insertions / 1,421 deletions。大头是 vendored LocalSend core 和恢复的 file shelf。

---

## 3. 已完成模块与实际行为

### 3.1 消息中心

**目标**

- 七个来源默认全部显示：微信、QQ、邮箱、Telegram、钉钉、飞书、企业微信。
- 三层排序：
  1. 在线 + 有提醒
  2. 在线无提醒
  3. 离线
- 同层保持基础顺序稳定；离线灰显但不隐藏。
- 不伪造正文、数量或“账号在线”。

**实现**

- Rust `src-tauri/src/message_sources.rs`
  - `get_message_source_status` 一次进程快照返回六个桌面客户端运行状态。
  - 邮箱状态不由进程决定，仍由前端 IMAP 连接状态判断。
- 前端 `src/features/messages/`
  - `sourceQueue.ts`：纯函数三梯队稳定排序。
  - `useMessageSourceStatus.ts`：5 秒轮询，页面不可见时暂停。
  - `Messages.tsx`：七来源常显，离线加灰显样式。
  - `sourceOrder.ts` 保留用户基础顺序；排序不重写用户保存的顺序。
- `features.ts`：消息页始终可用，不再因所有来源关闭而隐藏。

**已验证**

- 单元测试覆盖三层排序与稳定顺序。
- 回归页 `mail-reader`、`i18n` 等通过。
- 主导航、消息标签在所有来源常显后仍工作。

**仍需确认**

- 真实打开/退出微信、QQ、Telegram、钉钉、飞书、企业微信后，运行状态和图标变化。
- 真实 Toast 到达后的 pending 状态和排序。
- 邮箱 IMAP 断线/恢复时的“在线”判断。

---

### 3.2 日程：Todo / 每日笔记 / Calendar

**目标**

- Todo、每日笔记、日历是同一个日期驱动的业务域。
- 待办支持开始日期、结束日期、提醒。
- 未完成项跨天变成 Delayed，不直接消失。
- 完成 = 归档，不是删除；删除是独立动作。
- 支持 In Progress / Delayed / Archive 三态。
- 提供迷你 Linear 三列视图。
- 每日笔记支持 Markdown 工具栏、预览、放大、外部编辑器与模板。

**实现**

数据模型：

- `TodoItem`
  - `startDate?`
  - `endDate?`
  - `delayed?`
  - `remindAt?`
- `ScheduledTodo`
  - `date`
  - `endDate?`
  - `remindAt?`
- normalize / schedule / calendar 已同步支持新字段。

新增待办：

- 输入框左侧新增待办标题。
- 开始日期默认今天，复用 `TodoDatePicker`。
- 结束日期为可选，第二个 `TodoDatePicker`，按月/日选择。
- 若结束日期晚于开始日期，写入 `endDate`。
- 未来日期的任务仍进入 ScheduledTodo；今天的跨日任务进入当天列表。

列表：

- 分组：
  - `进行中`：未完成且未 delayed
  - `延期`：未完成且 delayed
  - `归档`：completed，默认折叠
- 完成项仍保留 `.todo-item--done` 的删除线。
- Archive 可展开；完成项默认沉底并收起。
- 删除按钮仍然只删除。

开始 / 计时：

- `TodoStartControl` 去掉“开始”文字，只留 Play/Square 图标。
- 多个待办可以同时 active：
  - `activeTodoIds` 不再限制只能一个。
  - 最近开始的项作为 primary，用于折叠岛显示；数组顺序保持稳定，便于轮换和持久化。
  - 普通 Start 在已有任务运行时不再强制收起岛，方便连续点多条。
  - `rotateTodos` 打开时保持原有轮换行为；关闭时多个任务仍并存。
- `fly-island-active-todo` 保存 primary id，重启后折叠岛仍显示最近开始的任务。

Linear 视图：

- `TodoViewSwitch` 增加第 4 个 `Linear` 标签。
- `TodoLinearBoard` 三列：
  - In Progress
  - Delayed
  - Archive
- 卡片显示标题、时间范围、完成按钮、开始按钮。
- 固定高度 `TODO_LINEAR_EXPANDED_ISLAND_HEIGHT = 430`。

提醒：

- Rust `src-tauri/src/todo_reminders/`
  - 前端把未完成、有 `remindAt` 的项镜像为 `{ id, title, dueAt }`。
  - 工作线程按墙钟检查；隐藏 WebView、睡眠恢复、重启后重新同步都能触发。
  - 事件 `todo-reminder-fired`。
  - `fired` 集合按 `(id, dueAt)` 去重。
- 前端 `useScheduledReminders` 在 Tauri 下走 Rust，非 Tauri/回归页保留 JS 定时器 fallback。

跨天：

- `useTodoRollover` 把未完成项带入新的一天，并标记 `delayed: true`。
- 已完成项进入归档语义，不进入新一天。
- 多日任务在 `endDate >= nextDate` 时保留同一 id。

笔记：

- 新增 `noteTemplates.ts`
  - 内置 daily / meeting / review 模板。
  - 自定义模板存 `fly-island-note-templates`。
  - `{{date}}` 占位符替换。
- 新增 `MarkdownNoteEditor`
  - `marked` 渲染 + `DOMPurify` 清理。
  - 工具栏：标题、列表、任务列表、加粗、斜体、下划线、删除线、代码、引用、图片、公式、预览、放大。
  - 编辑/预览切换。
  - 放大后覆盖层显示，带“用外部 Markdown 编辑器打开”。
- 新增 Rust `system/note_editor.rs`
  - `open_markdown_note(content, title)` 写临时 `.md` 到系统临时目录，交给系统默认 `.md` 打开方式。
- 设置 → 待办新增“模板”分组，支持自定义模板增删改。

**已验证**

- `pnpm check`：566 个单元测试通过。
- `pnpm test:regression`：48 个回归页全部通过（一次 `first-launch-defaults` 并行超时，单独重跑通过）。
- `cargo test`：533 通过，12 ignored。
- Todo 相关回归：
  - `todo-timer`（三种 scale）71 checks 通过
  - `todo-rotation` 40 checks 通过
  - `todo-history-calendar` 51 checks 通过
  - `todo-date-picker` 20 checks ×2 通过
- 手动 CDP 验证：
  - 同时 start 两条，`.todo-item--active` 为 2。
  - 完成项进入 Archive，删除线为 `line-through`。
  - 新建 `2026-12-02 → 2026-12-03` 的 todo，localStorage 字段正确。
  - Markdown 预览渲染出 h1 / ul / checkbox / blockquote。
  - 放大层和外部按钮存在。

**仍需确认**

- 真正跨午夜时 Delayed 的视觉效果和数据迁移。
- `endDate` 已过但未完成时，当前实现仍会作为 delayed 带入下一天；这是“不丢任务”的取舍，是否符合产品预期需要 review。
- Markdown 导出 / todo-file-sync 不携带 startDate/endDate/delayed；这是有意保持 Markdown 兼容，但需要确认不会让用户困惑。
- 外部编辑器是否真的打开 Typora，取决于系统 `.md` 默认关联。
- 自定义模板设置没有做真实 UI 点击验收。

---

### 3.3 统一 LLM 与 AI 快捷窗口

**目标**

- 全局唯一 Provider 配置：Base URL、API Key、模型。
- 翻译、问答、概念解释、AI 管家共用同一套配置。
- 同一个 `translation` 窗口 label，不新增窗口。
- 流式输出、停止生成、多轮问答。
- 个人管家通过有限工具调用操作真实 Todo / 笔记。

**实现**

Rust `src-tauri/src/llm/`：

- `client.rs`
  - OpenAI-compatible `/chat/completions` URL 校验。
  - HTTPS / localhost HTTP 规则。
  - 错误脱敏。
- `stream.rs`
  - SSE 解析（兼容 `\n\n` / `\r\n\r\n`）。
  - `delta.content` / `reasoning_content` / tool_calls 累积。
  - `ai-stream` 事件：`delta` / `done` / `error` / `cancelled`。
  - `cancel_ai_stream`。
- `mod.rs`
  - `has_llm_secret` / `save_llm_secret` / `delete_llm_secret`
  - `test_llm_provider`
  - `start_ai_stream`
  - Windows Credential Manager service `com.ainativeisland.app.llm`
  - 读取时回退旧 `com.ainativeisland.app.translation` 条目。

前端：

- `features/ai/providers.ts`
  - preset：DeepSeek、OpenAI、Kimi、GLM、MiniMax、OpenRouter、硅基流动、自定义。
  - 配置存 `fly-island-llm-providers`，不含密钥。
  - 从旧 translation 设置迁移一次。
- `features/ai/AiPanel.tsx`
  - 模式：翻译 / 问答 / 概念解释 / AI 管家。
  - 翻译：源/目标语言、交换、译文 + `---` 后解析。
  - 问答：多轮 chat。
  - 管家：Tool Calling，工具执行在**前端**，因为 todos 事实源在 localStorage。
- 设置页 `LlmSettingsPage`
  - 添加/编辑/删除 Provider、默认 Provider、密钥、测试连接。
- `TranslationWindow` 保留原窗口外壳，内部换成 `AiPanel`。
- 岛内 AI 页也用同一个 `AiPanel`。

**已验证**

- TypeScript / ESLint / 文件行数通过。
- AI 单元测试：
  - 翻译结果拆分
  - Provider 配置 normalize
  - 管家工具创建/查询/更新/笔记
- SSE 解析有 Rust 单元测试。
- 回归页 `translation-window`、`i18n` 通过。

**未验证 / 风险**

- **没有真实 LLM API Key 的真实请求**：没有跑过 DeepSeek/OpenAI 真实流式响应。
- 不同 Provider 的 SSE 非标准行为（空 choices、error data、reasoning_content、tool_calls 分片）。
- 管家工具调用只在前端编排；多轮 tool result 回灌是否正确需要真实模型验证。
- 旧 translation 设置迁移到新 Provider 的边界（custom Base URL、模型映射、旧密钥）没有实机完整走一遍。
- 设置页真实保存/删除密钥、Windows Credential Manager 行为没有做真实 UI 验收。

---

### 3.4 文件传输：文件中转 + LocalSend

**目标**

- 保留原“文件中转”UI 和功能。
- 新增 LocalSend 局域网设备传输。
- 两个模式：
  - 文件中转
  - 局域网设备
- Explorer 拖文件进岛仍进入文件中转。
- 局域网模式可从文件中转导入待发送文件。
- 接收文件可查看历史、打开目录、自动复制到剪贴板给 QcClip。

**实现**

Rust `src-tauri/src/file_transfer/`：

- `identity.rs`
  - 持久化 `identity.json`：证书、私钥、fingerprint。
  - 设备名默认 `COMPUTERNAME`。
- `service.rs`
  - LocalSend HTTP(S) server + multicast discovery。
  - 默认端口 53317；占用时回退系统分配端口，快照报告实际端口。
  - 服务器/发现 stop channel 保存在 Service 中。
- `sending.rs`
  - prepare-upload → 逐文件 upload。
  - HTTPS 使用 mTLS + peer fingerprint。
  - `FileContent::Path` 流式上传，不把整个文件读进 WebView。
  - 进度节流、取消。
- `receiving.rs`
  - `PrepareUpload` 等待用户接受/拒绝。
  - `FileUpload` 写入唯一路径，避免覆盖。
  - SessionEnd 与文件落盘 finish 计数，避免过早宣告完成。
  - 接收完成后：
    - 写 `history.json`
    - 以 `CF_HDROP` 文件列表写剪贴板
    - 更新 `lastTransfer`
- `file_transfer/mod.rs`
  - 命令、快照、history、队列、剪贴板、打开目录、reveal 路径。
- LocalSend core vendored 到 `src-tauri/vendor/localsend-core`，保留 Apache-2.0 LICENSE。
- 依赖 features 只用 `discovery`。

前端：

- `features/file-shelf/`：从 `d3f11c2^` 恢复原文件中转 UI、API、Rust file_shelf、file_icons、win32/ole。
- `features/file-transfer/`
  - `TransferPanel`：两个模式。
  - 文件中转：原 `FileShelfPanel`。
  - 局域网：左右两栏，左侧待发送文件（图片缩略图、扩展名卡片），右侧附近设备 + 刷新按钮。
  - 接收请求卡片、接受/拒绝、进度。
  - 接收成功卡片：路径、打开接收目录、复制到剪贴板、传输历史。
  - 历史视图：发送/接收记录，按文件 reveal。
- `useIslandShelf` 恢复 Explorer 拖入 → 文件中转 → 自动展开。
- `useFileTransfer` 监听 `file-transfer-changed`。
- 接收请求出现时自动切到局域网视图。

**已验证**

- LocalSend 官方 core 编译通过。
- 回环 HTTPS/mTLS：
  - probe `send-https` → 岛接收 → 接受 → 文件落盘。
  - 岛发送 → probe TLS receiver → 文件落盘。
  - 多播发现能看到 probe 设备。
- 文件传输命令与快照通过 CDP 验证。
- 接收历史写入 `history.json`。
- 剪贴板 `CF_HDROP` 已验证（PowerShell `Clipboard::GetFileDropList` 能读到路径）。
- QcClip 数据库能看到来源 `fly-island` 的 `CF_HDROP` file-list 项。
- 回归页 `file-shelf` 19 checks 通过。
- 48 个回归页全通过。

**未验证 / 风险**

- **最新版本的手机↔电脑双向**没有重新完整实测：
  - 电脑→手机你之前实测通过。
  - 手机→电脑你之前实测能看到请求并接受；本轮新增 history/clipboard 后又用 probe 验证，但没有再用真实手机。
- QcClip 预览曾显示空白：检查到测试图 `cdp-shot.png` 本身是透明/黑色内容，QcClip 白底渲染看起来像空白；不是剪贴板链路失败。真实照片仍需确认。
- LocalSend 接收会话并发限制、SessionEnd 与落盘顺序、失败/拒绝/取消的 UI 仍需真实设备覆盖。
- 端口被原版 LocalSend 占用、防火墙拦截、VPN/多网卡、大文件、中文/空格文件名仍需实测。
- 接收进度是单文件进度，不是整批累计；多文件时 `receivedBytes` 语义需要 review。
- `history.json` 写入在状态锁内/外的顺序、并发接收、失败记录（目前只记录 success）需要 review。
- 剪贴板自动写入发生在线程中；如果剪贴板被其他程序占用，当前只 log，不提示用户。

---

## 4. 当前目录与关键文件

```text
src-tauri/src/
├── llm/                 # 统一 LLM、SSE、Provider 密钥
├── file_transfer/       # LocalSend 生命周期、发送、接收、历史
├── file_shelf/          # 恢复的文件中转
├── file_icons.rs        # 文件图标
├── message_sources.rs   # 六桌面消息源运行状态
├── todo_reminders/      # Rust 提醒调度
├── system/note_editor.rs# 外部 Markdown 编辑器
└── vendor/localsend-core# 固定官方 Core

src/features/
├── ai/                  # Provider、AiPanel、模式、偏好
├── file-shelf/          # 原文件中转 UI
├── file-transfer/       # 双模式传输 UI
├── messages/            # 七来源队列、状态、排序
└── todos/               # 日期范围、三态、Linear、Markdown 笔记、模板
```

关键文档：

- `docs/handoff/IMPLEMENTATION_HANDBOOK.md`
- `docs/handoff/HANDBOOK_OF_PROMPTS.md`
- `docs/architecture/contracts.md`
- `docs/architecture/data-storage.md`
- `docs/architecture/overview.md`
- `docs/design/file-shelf.md`

---

## 5. 验证汇总

在 2026-12-02 最终代码上执行：

| 命令 | 结果 |
|---|---|
| `pnpm check` | 通过；566 个单元测试通过 |
| `pnpm test:regression` | 48 个回归页全部通过；`first-launch-defaults.html` 并行时超时一次，单独重跑通过 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 533 passed，12 ignored |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets` | 本仓库代码 0 告警；vendor LocalSend 有 8 个上游告警 |
| `pnpm tauri build --no-bundle` | 通过，产物 `src-tauri/target/release/fly-island.exe` |

补充：

- 生成本文档时应用进程未运行。
- 仓库工作区 clean。
- 没有 push、没有发布 Release、没有打 tag。

---

## 6. 需要 Codex 重点 Review 的地方

### 6.1 P0：LocalSend 真实可靠性

- `getting identity` / TLS 证书持久化：`file_transfer/identity.rs`
- server / discovery 生命周期、stop channel、端口回退：`file_transfer/service.rs`
- 发送 prepare/upload、mTLS、流式 body、取消：`file_transfer/sending.rs`
- 接收 PrepareUpload 决策、FileUpload path、SessionEnd 与 pending 计数：`file_transfer/receiving.rs`
- 接收完成后 history + clipboard 的时机与线程：`file_transfer/mod.rs`
- 多文件进度语义、失败/取消/拒绝记录。
- 与官方 LocalSend 客户端 v2/v2.2 的真实兼容性。

### 6.2 P0：多 active Todo / timer 语义

- `useTodoList.ts`：多个 active、primary 持久化、rotateTodos 交互。
- `useTodoTimer.ts`：多个 timer、primary、提醒/到期、保存。
- 折叠岛在多个 active 时显示哪个任务、轮换顺序。
- 完成/删除时清理 active/timer/primary 的边界。

### 6.3 P1：跨天与日期范围

- `useTodoRollover.ts` 的 delayed 语义。
- `startDate/endDate` 在 normalize、toTodoItems、calendar、Markdown export/file sync 中的保留。
- 跨日任务完成状态、归档、日历区间显示。
- 到期但未完成的任务是否应该继续 delayed。

### 6.4 P1：Markdown 笔记安全与兼容

- `marked.parse` + `DOMPurify` 是否覆盖所有 XSS 入口。
- 模板覆盖确认、空笔记/非空笔记行为。
- `open_markdown_note` 临时文件、路径、默认程序关联。
- 放大层在 Tauri/WebView2 的定位、滚动和焦点。
- 工具栏 selection 变换的边界（多行、空选、已有前缀）。

### 6.5 P1：LLM 流式与工具调用

- SSE 分片、UTF-8 跨 chunk、`[DONE]`、error data。
- cancel 的竞态。
- tool_calls 累积、多轮 tool result。
- Provider 的 Base URL/Model/Key 迁移与凭据回退。
- 不同 Provider 对 `stream`、`thinking`、tool 参数的非标准处理。

### 6.6 P2：消息状态

- `message_sources.rs` 进程快照是否真的覆盖所有客户端。
- 邮箱 `status === "connected"` 的判断。
- pending 状态是否与真实通知一致。
- 离线历史是否保留。

### 6.7 P2：工程与契约

- 新增命令/事件是否同步到 `contracts.md`。
- `localStorage` 新 key 是否进入 data-storage 文档。
- 文件行数上限、无 `unwrap/expect`、unsafe 只在 `win32/`。
- vendor 依赖的许可证与构建可复现性。
- 旧 translation 模块是否还有无用代码/命令。
- 回归测试是否被“改成适应实现”而不是验证产品预期。

---

## 7. 给 Codex 的 Handoff Prompt

下面这段可以直接复制给 Codex。建议在仓库根目录启动，先只做 review，不要直接修改代码。

```text
你现在接手 AI Native Island（仓库 D:\code\fork\windows-island，分支 chore/dynamic-mode-governance，HEAD d0c9b1f）的深度代码 review。请先完整阅读：
- docs/handoff/CODEX_DEEP_REVIEW_HANDOFF.md
- docs/handoff/IMPLEMENTATION_HANDBOOK.md
- docs/handoff/HANDBOOK_OF_PROMPTS.md
- AGENTS.md、src/AGENTS.md、src-tauri/AGENTS.md
- docs/architecture/contracts.md、data-storage.md、overview.md

这是一个已经在本地做了大量二开的工作区，当前工作区应该是 clean 的。不要先改代码，不要 push、不要发布、不要打 tag、不要删除分支。你的任务是审查实现是否真的满足手册，而不是复述交付说明。

请按以下顺序做：

1. 基线确认
   - 运行 git status --short、git log --oneline -10。
   - 确认 HEAD、分支、工作区状态与 handoff 文档一致。
   - 检查是否有未提交改动、生成产物或不应进入仓库的 temp/vendor 内容。

2. 阅读与对照
   - 阅读 handoff 文档的“已完成模块”“验证汇总”“需要重点 Review 的地方”。
   - 对照 IMPLEMENTATION_HANDBOOK 的最终需求，逐项判断：已实现 / 部分实现 / 未实现 / 无法验证。
   - 特别检查 handoff 中标注“未验证”的项，不要把静态检查当成真实运行。

3. 按风险审查代码
   优先级从高到低：
   a. src-tauri/src/file_transfer/ 与 src-tauri/vendor/localsend-core 的集成：
      identity 持久化、server/discovery 生命周期、端口冲突、mTLS、prepare-upload、upload 流式 body、取消、接收 SessionEnd 与落盘顺序、history、CF_HDROP 剪贴板、多文件进度。
   b. src/features/todos/useTodoList.ts、useTodoTimer.ts、useTodoRollover.ts：
      多 active、primary、rotateTodos、多个 timer、完成/删除/归档、delayed、跨日、日期范围。
   c. src/features/todos 的 Markdown 笔记与模板：
      marked + DOMPurify、工具栏 selection 变换、放大层、外部编辑器命令、模板覆盖。
   d. src-tauri/src/llm/ 与 src/features/ai/：
      SSE 分片、UTF-8 跨 chunk、cancel 竞态、tool_calls 累积、Provider 配置/凭据迁移、流式 UI。
   e. src/features/messages/ 与 src-tauri/src/message_sources.rs：
      七来源常显、三梯队排序、运行/待处理状态、邮箱 IMAP 判断。
   f. 工程契约：
      新命令/事件/localStorage key 是否与 contracts.md/data-storage.md 同步；文件行数；unsafe 边界；生产代码 unwrap/expect；旧 translation 残留。

4. 运行验证
   在环境允许时运行：
   - pnpm check
   - pnpm test:regression
   - cargo test --manifest-path src-tauri/Cargo.toml
   - cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
   - pnpm tauri build --no-bundle
   记录真实输出。不要因为耗时跳过；如果环境阻塞，明确写“未运行/被阻塞”，不要写成通过。

5. 重点找“被测试掩盖的问题”
   - 检查回归测试是否被改成适应实现，而不是验证用户预期。
   - 检查 handoff 中“已验证”的结论是否有足够证据。
   - 检查多 active、跨午夜、真实手机、真实 LLM Key 这些未覆盖路径。
   - 检查 LocalSend 回环探针通过是否被误当成真实局域网/真机通过。

6. 输出 review 报告
   用中文输出，结论先行。格式：
   - 总体判断：可以进入下一阶段 / 需要修复后再验收 / 有阻断问题。
   - 阻断问题（P0）：每条包含 文件:行号、问题、影响、建议修复、验证方式。
   - 高风险问题（P1）：同上。
   - 中低风险（P2/P3）。
   - 与手册不一致或未实现的验收项。
   - 对 handoff 中“已验证/未验证”结论的纠偏。
   - 建议的最小修复顺序（不要直接改代码，除非我另行授权）。

请特别独立核实以下 handoff 声明，不要直接相信：
- LocalSend 是否真的使用 mTLS 和持久化身份，而不是回环 HTTP 探针。
- 接收完成后的 history 与剪贴板写入是否在正确的生命周期内。
- 多个 Todo 是否真的能同时开始并各自计时，而不是只改了 UI。
- 完成项是否真的进入 Archive 而不是删除；Delayed 是否真的由跨天 rollover 产生。
- Markdown 笔记是否真的使用 sanitizer，外部编辑器命令是否安全。
- LLM 流式是否真的处理了跨 chunk UTF-8 和取消；没有真实 Key 的部分要标明未验证。
```

---

## 8. 审查时不要做的事

- 不要 push、发布 Release、打 tag、上传产物。
- 不要删除或清理 worktree、分支、temp 目录，除非用户明确授权。
- 不要用 `git reset --hard`、`git checkout --` 覆盖用户改动。
- 不要把 vendored LocalSend 的上游告警当成产品代码告警。
- 不要把“回环 probe 通过”写成“真实手机互通已验证”。
- 不要把“测试改绿”当成“需求完成”。

---

## 9. 最后一句

这轮的实现是“能跑、能构建、主路径有验证”的状态，不是“零风险交付”。Codex 的价值在于挑出 handoff 里那些看起来完成、实际只在理想路径成立的角落。请优先找会导致数据丢失、传输失败、计时错乱、密钥泄露或真实设备不通的问题。

---

## 10. 2026-12-03 审查收尾

**代码已修复，可以进入实机验收。** 本轮从 `28387be` 比对到 `d5460af`，以实施手册和本仓库规则逐项核对。工作区起点干净，交接所列功能提交 `d0c9b1f` 之后已有一个提交保存原始交接文档。

### 修复结果

| 领域 | 核对结果和修复 |
|---|---|
| LocalSend | 修复同名接收可能覆盖文件、发送失败后进度回到发送中，以及部分接收被算作整批成功。接收经校验后以原子操作写入最终名称，落盘后才向发送端确认。失败、取消和部分成功按实际文件记账，上传失败会通知对端释放会话。进度按整批累计，接收端可以取消。网络设置区分配置端口和监听端口。见 [接收](../../src-tauri/src/file_transfer/receiving.rs)、[发送](../../src-tauri/src/file_transfer/sending.rs)。 |
| 日程 | 同一任务跨天保留 ID，日期仍在计划范围内时保持进行中。活跃但没有倒计时的任务也能保留。修复旧归档遮住当前完成状态、逾期项缺席今天日历和只含笔记的日期缺席范围结果。补齐开始与截止时刻，以及日历选日编辑笔记。见 [日程调度](../../src/features/todos/schedule.ts)、[日历](../../src/features/todos/calendar.ts)。 |
| 提醒 | 先注册原生事件再同步计划，旧事件按 ID 和原到期时刻匹配。主岛监听独立 AI 窗口写入的共享存储，并重新计算原生提醒计划。见 [提醒桥接](../../src/features/todos/useScheduledReminders.ts)。 |
| AI 与笔记 | 管家正文进入自己的会话，工具调用携带该轮正文和结果，按同名查找有歧义时拒绝修改。流式取消覆盖等待模型响应的阶段，混合换行和分片 UTF-8 有测试。空供应商列表不会重新迁移旧配置，删除密钥会清理对应兼容条目。Markdown 预览的网页链接交给系统打开，同名临时副本互不覆盖。见 [AI 面板](../../src/features/ai/AiPanel.tsx)、[流式处理](../../src-tauri/src/llm/stream.rs)、[笔记外部打开](../../src-tauri/src/system/note_editor.rs)。 |
| 消息 | 进程状态未知时灰显，切回应用时保留一条轮询链。邮箱仍以 IMAP 连接判断，待处理通知在离线梯队保留。见 [消息页](../../src/features/messages/Messages.tsx)。 |

### 本轮验证

| 验证 | 结果 |
|---|---|
| `pnpm check` | 通过。570 个前端单元测试通过，包含跨日待办、删除迁移供应商、管家工具等新增断言。 |
| `pnpm test:regression` | 最终一轮 48 页全部通过。第一轮发现消息状态模拟缺失、日历回车提交和高缩放下计时菜单焦点的问题，修复后重跑。 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 最终 535 通过，12 个为已忽略的测试。新增 TLS 用例在 IPv6 回环通过。IPv4 回环曾通过，也出现过一次 TLS 报文类型异常，原因未确认。 |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets` | 产品代码 0 告警。LocalSend Core 仍有 8 条上游告警。 |
| `pnpm build`、`pnpm tauri build --no-bundle`、`pnpm tauri build` | 前端构建通过，Windows x64 可执行文件、NSIS 和 MSI 均在本地生成。NSIS 内容已确认包含 LocalSend 许可，MSI 的打包清单也包含该文件。Vite 仍提示主包体积偏大。 |
| `pnpm build:web-demo` | 通过。无头浏览器用构建后的演示页提交示例，收到模拟流式译文。 |

### 实机验收和规格差异

- LocalSend 的 HTTPS 回环测试覆盖证书指纹、中文和空格文件名、校验后落盘，以及接收端落盘失败时发送端收到失败。接收端关闭了网页分享，使用 Core 要求客户端证书的模式。真实手机双向互传、原版客户端端口占用、防火墙和 VPN、多网卡、大文件以及 QcClip 仍需实机验收。
- 流式浏览器回归使用模拟供应商。真实模型响应、Windows 凭据管理器交互、跨 WebView 共享存储的实际联动、睡眠与重启后的提醒补发、真实消息通知、Typora 文件关联仍需 Windows 实机或账号验证。
- Agent 页区分 Coding Agent 会话和 AI 管家，原快捷窗口仍可打开管家。翻译、问答和概念解释各自支持编辑和恢复系统提示词。Markdown 文件携带任务标题和完成状态，日程日期、时刻和延期状态由应用保存。外部编辑器打开的是副本。
- 旧翻译 IPC 仍在源码中兼容，当前 AI 面板走统一 LLM。Explorer 拖入仍按后续交接的产品决定进入文件中转，再从中转导入局域网待发送队列。
- 静态确认 Codex 和 ZCode 的共享目录链接存在。Claude Code 的本地 Skill 目录和 CLI 存在，账号内的实际调用尚未验证。
