---
description: "Built-in plugins settings section for the alakai web client: the Settings navigation entry and the tab chrome that feature-owned tabs register into."
kind: "package-reference"
---

# @alakai-harness/alakai-client-ui-settings-plugins

## Summary

Use **Built-in plugins** in Settings to inspect the plugins this deployment ships. The section hosts the read-only inventory and other registered views. Open **Plugins** from the avatar menu to configure official plugins or manage installed plugins on the standalone [Plugin Manager](../ui-plugin-manager/README.md) page.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The [inventory plugin](../ui-settings-plugin-inventory/README.md) contributes the read-only **Plugin list**. A lone contribution appears directly below the section heading. With several contributions, use the tabs or press Left, Right, Home, and End to move focus and select a view. When the tab row overflows, moving focus to a tab scrolls it into view. A section without registered views shows an empty message.

To contribute a tab, register into `settings.plugins.tab` with an `id`, an `order`, and a localized `label`; the section renders the entries in order and mounts a tab on its first selection. Feature copy stays in the registering plugin's dictionary.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The `settings.plugins.tab` projection caches ordered rows until the slot ledger or locale revision changes. Visited panels stay mounted while registered, including when the tab row appears or disappears. Inactive panels hide their content and suspend Modal portals. When a selected contribution unloads, selection moves to the first remaining contribution. If the update removes the focused element, focus moves to the selected tab or to the section heading when the tab row is absent. The Host entry supplies the Loader row for the browser plugin.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [ui-settings-plugin-inventory](../ui-settings-plugin-inventory/README.md) — the read-only inventory tab.
- [ui-settings](../ui-settings/README.md) — the domain base declaring `settings.section`.
- [ui-plugin-manager](../ui-plugin-manager/README.md) — the Plugins page where official plugins are configured.
- [ui-settings-shell](../ui-settings-shell/README.md), [ui-settings-agent-loop](../ui-settings-agent-loop/README.md), [ui-settings-subagent](../ui-settings-subagent/README.md), [ui-settings-web-search](../ui-settings-web-search/README.md) — the official configuration pages, one companion package each.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side settings surface that registers no model surface.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **The section has no tab of its own** — it renders its empty line until a feature plugin registers one; the shell cannot fill the section alone.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
