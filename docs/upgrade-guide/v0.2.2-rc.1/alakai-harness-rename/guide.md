---
kind: upgrade-guide
description: "The Alakaʻi Harness rename changes executable names, package imports, configuration metadata, environment variables and application data locations."
---

# Upgrade to Alakaʻi Harness

## Change

The executable is `alakai`, replacing `dsh`. Harness packages use `@alakai-harness/alakai` and `@alakai-harness/alakai-*` instead of `@deepseek-ai/dsh` and `@deepseek-ai/dsh-*`. Python imports use `alakai_harness` instead of `deepseek_harness`; `AlakaiHarness` and `AlakaiHarnessConfig` replace `DeepSeekHarness` and `DeepSeekHarnessConfig`. The application is Alakaʻi Harness and its URL scheme is `alakai:`. DeepSeek remains a supported model and account provider.

Environment variables use `ALAKAI_` instead of `DSH_`. Package and profile metadata uses `alakai` instead of `dsh`. The default home is `.alakai` instead of `.dsh`; an explicit `ALAKAI_HOME` selects another location. Existing locations are not moved automatically. Historical Session generations retain their recorded identities, including the `dsh-session-title-llm` message-source discriminator. Session files do not require rewriting.

## Migration

1. Stop all Harness processes and keep a backup of the existing home directory. Copy its contents to the new default home, or set `ALAKAI_HOME` to the existing home. Preserve the original Session files and databases.
2. Rename `DSH_*` environment variables to `ALAKAI_*` in shell startup files, service definitions and CI secrets. Update executable invocations, Desktop command registrations and `dsh:` links to `alakai` and `alakai:`.
3. Update `package.json`, profile manifests and `cordis.yml` imports from `@deepseek-ai/dsh*` to `@alakai-harness/alakai*`. Rename package metadata keys from `dsh` to `alakai`. Reinstall dependencies to refresh executable links. Replace Python `deepseek_harness` imports with `alakai_harness`.
4. Rebuild a source checkout with `pnpm install` and `pnpm run build`. Run `pnpm alakai --help`, then `pnpm alakai web`. Confirm that the new brand is displayed and the intended existing sessions are available before removing any backup.
