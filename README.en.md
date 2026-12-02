# AI Native Island

A lightweight, AI-native floating island for Windows: AI agent sessions, schedule, messages, a quick AI window and file transfer in one always-ready surface.

> This is a personal redevelopment build. `AI Native Island` / `ai-native-island` are working names. It is based on [flyl1u/fly-island](https://github.com/flyl1u/fly-island) (GPL-3.0) and no longer uses the upstream updater or plugin market.

## Five entries

| Entry | Contents |
|---|---|
| Agent | Coding-agent sessions, status, quotas and approvals; the AI butler creates todos, reminders and daily notes |
| Schedule | Todos, daily notes, multi-day tasks, single-day and range calendar views; reminders run in Rust |
| Messages | WeChat, QQ, mail, Telegram, DingTalk, Feishu and WeCom, ranked running/pending/offline |
| AI | Translation, chat, explanations and the butler in one lightweight window with shared LLM providers and streaming |
| Transfer | Official LocalSend Rust core: discovery, HTTPS send/receive, progress and drag-onto-island |

Settings are separate and cover general, appearance, schedule, messages, translation, agents and LLM providers.

## Development

```powershell
pnpm install
pnpm tauri dev
```

Checks:

```powershell
pnpm check
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri build --no-bundle
```

## Layout

- `src/`: React frontend; `windows/` composes windows, `features/` holds domain logic
- `src-tauri/src/`: Tauri commands, background services and Win32/WinRT wrappers
- `src-tauri/vendor/localsend-core/`: pinned official LocalSend Rust core (Apache-2.0, license kept alongside)
- `docs/handoff/`: redevelopment requirements and implementation handbooks
- `tests/`: frontend unit tests, script tests and browser regression pages

## License

GPL-3.0, inherited from the upstream project. Third-party licenses and attribution are kept in `LICENSE`, `docs/third-party-licenses.md` and the resource folders.
