# AI Native Island

A lightweight floating island for Windows x64 with agent sessions, tasks, file transfer, an AI assistant, messages, and authentication codes.

AI Native Island is independently maintained and based on [flyl1u/fly-island](https://github.com/flyl1u/fly-island) (GPL-3.0). Its own release series begins at `v0.0.1`.

[Download the Windows x64 EXE installer](https://github.com/Aafff623/windows-island/releases/latest)

## Top bar

| Entry | Contents |
|---|---|
| Agent | Coding-agent sessions, status, quotas and approvals |
| Schedule | Todos, daily notes, multi-day tasks, single-day and range calendar views; reminders run in Rust |
| Messages | WeChat, QQ, mail, Telegram, DingTalk, Feishu and WeCom, ranked running/pending/offline |
| AI Assistant | Chat, translation, explanations and web search in the island or a standalone window |
| Transfer | Official LocalSend Rust core: discovery, HTTPS send/receive, progress and drag-onto-island |
| Authenticator | View and copy codes using a separately installed Ente CLI |
| File search | Local Everything results, editable AI queries and a standalone search window |

## Installation and search

Upgrade from an older release by running the new x64 installer over the existing installation; settings and the data directory are retained.

Search requires a running [Everything](https://www.voidtools.com/downloads/). Island bundles the hash-verified official x64 SDK and queries names, paths and extensions over IPC, accepting filters such as `dm:today` or `size:>=2kb`. AI mode sends your text to the default model, accepts only supported criteria as JSON, and shows an editable query for you to run locally. Island does not build its own index or bundle Everything itself.

The download button beside Settings checks for updates and shows release notes, progress, cancel and retry. After Tauri verifies the installer signature, you confirm before Windows opens its installer. In-app updates apply only to builds produced with this repository's release configuration.

Settings are separate and cover general, appearance, schedule, messages, translation, agents and LLM providers.
Settings also include **Network & proxy**: follow Windows, use a custom HTTP/HTTPS/SOCKS5 proxy, or leave the application direct, with separate checks for updates, AI, search and Gmail IMAP.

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
