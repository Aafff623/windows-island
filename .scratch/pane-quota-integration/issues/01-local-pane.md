# Local Pane quota

Status: resolved

Parent [#4](https://github.com/Aafff623/windows-island/issues/4). Add the validated loopback connector, last-good cache, typed IPC, Agent page switch, product/account grouping and resource display.

Verification: frontend build, ESLint, file-size check, test typecheck, focused Node test and the Pane quota regression page (8 checks at 650px and 400px). Screenshots are `pane-quota-dark.png` and `pane-quota-narrow.png`. `cargo check` passes; the GNU test binary cannot start on this host (`STATUS_ENTRYPOINT_NOT_FOUND`), so Rust unit tests remain a CI/owner check.
