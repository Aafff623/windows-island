# Agent page Pane quota

Target v0.0.2 · [Issue #4](https://github.com/Aafff623/windows-island/issues/4)

The Agent page gains a compact Sessions/Quota switch. Sessions keep every existing hook, approval and notification behavior. Quota groups Pane accounts by product and subscription, uses one compact account selector per group, and shows each structured resource without inventing percentages.

The native connector reads only `http://127.0.0.1:6736/v2/limits`, validates the schema and bounds, refuses redirects/proxies and stores the last successful validated snapshot atomically. Offline display uses that cache; `observedAt` and `lastSuccessfulSync` remain separate. Shared LAN sources reuse the same model only after Pane publishes the pairing protocol; local and shared values stay separately labeled and never enter local spend totals.

Acceptance: no Pane, incompatible schema, corrupt cache, multi-account selection, multiple plan groups, percent/USD/credits/windows, long labels and light/dark compact layout. LAN, dual-device, revocation, DPI and native skin checks remain until their dependencies exist.

Local verification uses the browser regression page with mocked IPC; it is not a Pane/Tauri end-to-end run. The connector's strict schema/cache tests compiled but the local GNU test executable cannot start, so CI or an Owner-run test must execute them.
