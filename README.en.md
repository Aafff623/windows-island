# AI Native Island

A lightweight, AI-native floating island for Windows: AI agent sessions, schedule, messages, a quick AI window and file transfer in one always-ready surface.

> This is a personal redevelopment build. `AI Native Island` / `ai-native-island` are working names. It is based on [flyl1u/fly-island](https://github.com/flyl1u/fly-island) (GPL-3.0) and no longer uses the upstream updater or plugin market.

## Five entries

| Entry | Contents |
|---|---|
| Agent | Coding-agent sessions, status, quotas and on-island approvals; a personal AI assistant comes in a later phase |
| Schedule | Todos, daily notes, calendar and date ranges |
| Messages | WeChat, QQ, mail, Telegram, DingTalk, Feishu and WeCom |
| AI | Translation, Q&A and concept explanations in one lightweight window (unified LLM comes in a later phase) |
| Transfer | LocalSend LAN transfer (placeholder page until the official Rust core is wired in) |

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
- `docs/handoff/`: redevelopment requirements and implementation handbooks
- `tests/`: frontend unit tests, script tests and browser regression pages

## License

GPL-3.0, inherited from the upstream project. Third-party licenses and attribution are kept in `LICENSE`, `docs/third-party-licenses.md` and the resource folders.
