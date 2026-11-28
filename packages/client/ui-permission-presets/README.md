---
description: "Permission preset surfaces for the Web GUI: the General settings default row and the /permission picker for the current session; for users and maintainers of permission policy."
kind: "package-reference"
---

# @alakai-harness/alakai-client-ui-permission-presets

## Summary

Choose permission presets for the current Web session or future sessions. General settings changes only the future default; the composer and `/permission` pickers switch the current session. Default Web offers Read only, Workspace write, and Full access. Explicitly loading the experimental Auto integration adds Auto review with an `EXP` badge to current-session pickers. Visible Full access and Auto selections require their own risk acknowledgement; a complete `/permission <preset>` command executes directly. The Host confirms current-session changes through the Session projection. Permission changes never expand the Session's fixed workspace or project scope.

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

Risk confirmations focus the acknowledgement checkbox on open and return focus to the Permission selector when dismissed. Menu rows show localized labels, descriptions, distinct icons and the current selection; keyboard navigation, Escape, outside-pointer dismissal and portalled placement use the shared Menu primitive.

Permission stays editable within the chat's execution mode. The ordinary picker explains that the working directory supplies the starting context. In Strict, Full access remains subject to the verified Session placement.

Mount this plugin alongside the settings, commands, and conversation packages. General settings receives the future-default row; the composer receives the left `conversation.input.permission` control, and bare `/permission` opens the slash picker. A missing Session permission projection hides the composer control. Catalog loading and disconnection disable it; a failed catalog read keeps visible feedback and an explicit reload action. A permission-less composition exposes neither current-session controls nor the Settings row.

At narrow widths the Settings control wraps below its description. The composer can reduce a known permission mode to its icon; its full accessible name remains available and its menu exposes the complete label and description. Unknown modes retain their visible text.

### The picker

A pick submits the `/permission <preset>` command line. The argument-bearing form (`/permission <preset>` typed directly) still switches directly; the decoration replaces only the bare invocation. The built-in labels and descriptions are localized in English and Russian. Explicit Host labels remain unchanged, unknown kebab-case names render in title case, and `auto` carries an `EXP` badge in menu options plus an experimental-risk confirmation. The selected composer control shows the mode without the badge. `custom` is display state, never a target.

When the live catalog withdraws a preset, the composer closes its pending confirmation. Every catalog invalidation — the payload-free notification or a connection-generation change — closes an open slash picker or its confirmation without consuming the draft, while publishing the result of a read the picker waits for leaves it open with its failure and retry state; reopening reads the current catalog. A submitted command remains busy until its response settles and retains the projected confirmed label throughout. A denied or failed command keeps that label and shows localized feedback; the user can inspect the current mode and reopen the picker.

### The Settings row

The row derives its choices from the Host catalog's `defaultOptions`, uses the same localized built-in labels and descriptions as the current-session picker, and writes one settings mutation. Current-session-only contributions such as `auto` are absent. The value applies only when a later session is created; changing it never switches or rewrites the current session. A rejected or disconnected settings write retains the confirmed value, stops further writes and asks the user to reload the page to read current settings.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The General row reads the explicitly exposed `permission` Settings descriptor through `ctx.configForms` and writes one `settings.mutate` path operation with the descriptor revision; its observable rides the slot system's `hooks` compartment, so the renderer owns React hook binding, and a push invalidation refetches the descriptor. The current-session decoration uses `ctx.commandUi.decorate`; the Host command keeps its slash-menu row, argument-bearing form and durable lifecycle logging. One process-scoped catalog directory subscribes to invalidation before its first Remote read and publishes only the latest complete result for the active connection generation. Its snapshot exposes `value` and `status`; an invalidation clears selectable choices while refreshing. Failures and disconnection remain visible in the composer, while imperative slash loading retains its own retry flow. Stale-generation and disposed catalog settlements are ignored. The separate `invalidations` observable ticks once per catalog notification or connection-generation change. Both pickers consume the same catalog, while the Session `permissions` projection supplies only `currentValue`.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the permission surface is not enough. They move from the browser surfaces to the host policy and the command shell.

- [alakai-permission-presets](../../interaction/permission-presets/README.md) — the host-side permission preset policy these surfaces write.
- [ui-commands](../ui-commands/README.md) — the popupSelect shell the `/permission` decoration registers into.
- [ui-conversation](../ui-conversation/README.md) — the composer seat that joins this shared catalog with the Session's current value.
- [Client package map](../README.md) — adjacent browser UI packages.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the permission facts its two surfaces write: the Settings row causes a future session to start with whole-value knob events, while the `/permission` picker appends the selected current-session preset. Sandbox and approval consumers resolve their own knob events; selecting `auto` additionally activates the host Auto integration's independent per-call reviewer.

#### KV Cache effect

No direct invalidation; the knob consumers own any request-prefix changes.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits define the current permission surfaces. They are current package constraints, not a general policy comparison or a task backlog.

- **The Settings row is Web-only** — non-Web clients may still switch the current session through `/permission`, but do not receive this browser contribution.
- **Auto review is current-session-only** — the General-settings row intentionally omits it, and only visible picker selection receives the experimental confirmation; an explicitly typed `/permission auto` is already explicit consent.
- **Custom presentation belongs to the Host** — deployment-specific preset labels and descriptions are displayed as supplied and may use another language.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
