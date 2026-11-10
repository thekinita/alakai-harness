---
kind: upgrade-guide
description: "Plugin compatibility checks read engines.alakai before ALAKAI peerDependencies, and refusals report requirements instead of peers."
---

# Plugin compatibility reads `engines.alakai` first

## Change

In v0.2.1-alpha.3, installation and profile startup judged a plugin or bundle only by its `peerDependencies` on `@alakai-harness/alakai` and `@alakai-harness/alakai-*`, and ignored `engines.alakai`. In the next release, an own `engines.alakai` range decides alone and those peers are ignored; the peer rule applies only when `engines.alakai` is absent. `workspace:` values are valid only in peers; in `engines.alakai` they are incompatible. A non-object `engines` or a non-string `engines.alakai` makes the manifest unreadable for compatibility, which refuses the package. Plugin authors whose package declares `engines.alakai`, or declares `engines` as something other than an object, are affected.

The `incompatible-version` refusal record that the plugin manager returns to clients, `IncompatiblePlugin`, and the app-boot `PluginCompatibility` result rename `peers` to `requirements`. Keys are `engines.alakai` for the engines rule or the peer package name for the fallback. Code that reads these records is affected.

## Migration

1. If your package declares `engines.alakai`, make that range cover every ALAKAI release the package supports, because ALAKAI peer ranges no longer widen or narrow it. Remove `engines.alakai` to keep peer-based checking.
2. Replace `workspace:` values in `engines.alakai` with a semantic version range.
3. Read `requirements` instead of `peers` from `IncompatiblePlugin` and `PluginCompatibility`.
4. Confirm by installing the package with `alakai plugin --profile <profile> add <package@version>` or the plugin manager: a mismatch names `engines.alakai` or the peer package in the refusal.
