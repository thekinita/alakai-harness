---
kind: upgrade-guide
description: "The `agent-instructions` row no longer accepts `alakaiHome`; instruction loading always resolves the harness home from `$ALAKAI_HOME` or `~/.alakai`."
---

# Instruction loading resolves one harness home

## Change

`@alakai-harness/alakai-agent-instructions` removed its `alakaiHome` config field. The plugin resolves the harness home through `resolveAlakaiHome()` from `@alakai-harness/alakai-home-paths`, like every other harness consumer: the home is `$ALAKAI_HOME` when it is set and non-blank, otherwise `~/.alakai`, with tilde expansion.

A `cordis.yml`, profile patch, or `--patch` overlay that still sets `alakaiHome` on the `agent-instructions` row has no effect: the row keeps the stray key and the plugin ignores it, so instruction loading follows the process home. Other providers, such as `alakai-skill-filesystem` and `alakai-shell-env`, keep their own home fields; this removal covers the instruction loader only.

## Migration

1. Delete `alakaiHome` from the `agent-instructions` row in `cordis.yml`, `$ALAKAI_HOME/cordis.patch.yml`, `$ALAKAI_HOME/profiles/<profile>/cordis.patch.yml`, and any `--patch` overlay.
2. Where the override pointed at a non-default home, export `ALAKAI_HOME` for the process instead, so every harness consumer reads that home.
3. Confirm with `alakai --profile <profile> --dump-config` that the `agent-instructions` row lists only its remaining fields, and that a new session's first request shows `Instructions from: $ALAKAI_HOME/AGENTS.md` (or `~/.alakai/AGENTS.md`) when that file exists.
