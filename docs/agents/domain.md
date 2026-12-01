# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Existing authorities in this repo

This repository already has established authoritative documents. Prefer them over creating parallel documents:

- `AGENTS.md` (root): working rules, contracts, validation matrix, Git conventions
- `docs/architecture/overview.md`: target architecture and module map
- `docs/architecture/contracts.md`: external contracts (localStorage keys, commands, events, window labels)
- `docs/architecture/data-storage.md`: where each kind of data lives
- `DESIGN.md` and `docs/design/*.md`: global and per-area interface conventions
- `README.md` / `README.en.md`: product overview and commands

## Optional lazy domain assets

The upstream Matt layout is single-context: a root `GLOSSARY.md` plus `docs/adr/`. These are optional and created lazily only when a real term or hard-to-reverse decision needs a home. Do not create empty files or duplicate content that already belongs in the authorities above.

If a `GLOSSARY-MAP.md` exists at the root, the repo has multiple contexts. The map points to one `GLOSSARY.md` per context. Read each one relevant to the topic.

## Before exploring, read these

- The existing authorities listed above that are relevant to the area
- `GLOSSARY.md` if it exists, or `GLOSSARY-MAP.md` if it exists
- `docs/adr/` ADRs that touch the area you're about to work in

If any optional file does not exist, **proceed silently**. Don't flag its absence; don't suggest creating it upfront. `/domain-modeling` creates them lazily when terms or decisions actually get resolved.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the established term. Don't drift to synonyms the project explicitly avoids.

If the concept you need isn't documented yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
