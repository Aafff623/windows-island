# LAN Pane quota client

Status: implemented on Draft PR #6; real dual-device acceptance pending

Blocked by: Pane #125 LAN service contract

Add user-approved LAN sources, secure credential storage, certificate identity validation, bounded polling, per-source cache and offline states.

Implemented against Pane `pane.share.v1`: certificate fingerprint check before pairing, credential in Windows Credential Manager, independent background polling, atomic last-good cache, separate observation/sync times, terminal revocation/expiry cleanup and a per-source filter in the existing quota view. Automated coverage uses synthetic sources and the Rust connector compiles. A real two-device LAN run, firewall behavior and AP isolation remain Owner acceptance and cannot be replaced by fixtures.
