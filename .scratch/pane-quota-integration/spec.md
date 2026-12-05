# Agent page Pane quota

Target v0.0.2 · [Issue #4](https://github.com/Aafff623/windows-island/issues/4)

The Agent page gains a compact Sessions/Quota switch. Sessions keep every existing hook, approval and notification behavior. Quota groups Pane accounts by product and subscription, uses one compact account selector per group, and shows each structured resource without inventing percentages.

The native connector reads only `http://127.0.0.1:6736/v2/limits`, validates the schema and bounds, refuses redirects/proxies and stores the last successful validated snapshot atomically. The opt-in polling lives at the Agent root and schedules its next attempt after the current request finishes, at 30 seconds when connected and 60 seconds when offline. Offline display uses the last valid snapshot; `observedAt` and `lastSuccessfulSync` remain separate. Shared LAN sources use the same presentation model and stay separately labeled.

The LAN receiver consumes Pane's `pane.share.v1` invitation. The recipient verifies the SHA-256 certificate fingerprint separately. The native connector keeps the per-source credential in Windows Credential Manager and polls independently of the quota tab. Source selection supports local, shared, all and one named source. Observations retain the provider's time, and authorization loss clears the affected source cache.

Acceptance covers no Pane, incompatible schema, corrupt cache, multiple plan groups and accounts, currency and reset windows, LAN access transitions, responsive layout and native window behavior. Dual-device and native skin/DPI checks require an Owner run.

Local verification uses the browser regression page with mocked IPC; it is not a Pane/Tauri end-to-end run. The connector's strict schema/cache tests compiled but the local GNU test executable cannot start, so CI or an Owner-run test must execute them.
