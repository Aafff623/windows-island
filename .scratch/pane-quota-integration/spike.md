# Pane quota integration spike

Issue [Aafff623/windows-island#4](https://github.com/Aafff623/windows-island/issues/4), baseline `d33d98ce`.

- Island's Agent page already owns session rendering, quota rings, background reads, compact layout and island theme tokens. Extending that page avoids a new top-level navigation item.
- Pane's loopback API is the only provider authority. Island does not copy provider authentication or ask vendors directly.
- Pane v2 (`Aafff623/pane#125`) is the stable native contract: opaque account/resource ids, real observed time, cache state, resets, windows and units.
- The connector rejects non-v2 payloads, oversized bodies, redirects and proxies. It caches only a validated response and keeps `lastSuccessfulSync` separate from `observedAt`.
- LAN sharing needs a separate Pane listener with pairing, TLS pinning and revocation. Island only becomes a client after that contract is published; no LAN credentials or scan belongs in the local integration.
