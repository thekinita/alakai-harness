---
description: "Show official plugin recommendation cards after completed answers."
kind: "package-reference"
---

# @alakai-harness/alakai-client-ui-plugin-recommendations

## Summary

Users see one plugin recommendation below the completed answer, with the plugin's title and description in the interface language. View details opens the plugin in Plugins and keeps the current Session. Enable requests the profile change through Plugin Manager. The user can also choose Not now. Recorded decisions and View details remain available after reconnecting.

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

Enable the [Personalized recommendations bundle](../personalized-recommendations/README.md). This browser contribution has no configuration fields; it fills the shared [action card frame](../client-ui-action-cards/README.md) for `enable_official_plugin` cards.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The plugin mounts its catalog-text Remote and registers the body with the shared card frame. View details names the plugin and uses the catalog description as its accessible description when present. Cards with no plugin name show the frame's summary. The Remote, body registration and dictionaries share one plugin lifetime.

The body reuses catalog text by plugin name for the plugin's lifetime. Each card fetches the current selection before Enable becomes available. A refused lookup or lost reply shows an inline message and offers Try again and Not now. Settled cards retain their recorded decision when the plugin leaves the catalog. When an action runs, its button reads Working and the card's other decision actions are disabled. If the focused action disappears after the card updates, focus returns to View details. The built entry supplies generated Remote descriptors to the mount lifecycle.

- [Source](src/client/index.ts)
- [Tests](tests/)

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Recommendation service](../plugin-recommendations/README.md) — eligibility, enabling and decisions.
- [Action card display](../client-ui-action-cards/README.md) — the frame, kind bodies and the process row.

<a id="model-experience"></a>
## Model Experience

Indirectly, through card actions: the shared Host card service adds a logged status notice to the next model request. The browser contribution adds no model tools or prompt content.

#### KV Cache effect

The card adds no model context. Its Enable action can change subsequent tool declarations through the Host.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Only the first proposal in a Turn appears.
- Before a plugin's first lookup returns, the card reserves one description line; a longer description still extends the card when it arrives.
- Historical decisions do not track later changes made from the Plugins page.
- After a refused or lost lookup, Enable returns only when Try again gets the plugin's catalog text.
- A card whose plugin has left the catalog shows the proposed title instead of catalog text.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
