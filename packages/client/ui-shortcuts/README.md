---
description: "Browse the commands available in the current window and find them by action, English alias, or key"
kind: "package-reference"
---

# @alakai-harness/alakai-client-ui-shortcuts

## Summary

Browse the commands available in the current window and find them by action, English alias, or key. Open the reference from General Settings or Mod+/. Record, clear, or restore application bindings; fixed input actions remain read-only.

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

The Web app bundle mounts this package with `shortcuts`. Open **Keyboard shortcuts** from General Settings or press Mod+/. Both entry points use the same dialog. The Settings action shows the current reference binding when one is assigned. Desktop shows effective device keys. Commands without a binding show **No shortcut**. The search field receives focus on open. The list scrolls inside the dialog, while the search and restore controls remain available.

`Mod+/` opens the reference when no modal is open or when Settings is in front. It closes the reference when the reference is in front. Recording, pending writes, and a nested confirmation prevent the shortcut from closing the dialog. The Settings shortcut is inactive while the reference is in front.

Core actions follow a fixed product order, independent of plugin registration. Extension commands follow in command ID order. Fixed input actions have their own groups. Search matches an ordered subsequence of a label, English alias, or key combination, ignoring case. Equal matches retain their display order. Each command appears once. Application rows show the effective binding and an edit action. Fixed actions show their keys as read-only text. Command names and editor controls wrap when space is limited.

Activate an application row to start recording. Release the keys to save. Windows and macOS Desktop can record one or two overlapping non-modifier keys with optional modifiers. Sequential keys are separate attempts and a third overlapping key rejects the draft. Web supports Tab navigation and Escape cancellation while recording. **Cancel recording** discards the current draft. The dialog close control and a click on blank dialog space also exit the editor. Canceling or saving returns focus to the dialog.

When a combination conflicts with an editable or fixed action, the recorder shows the conflicting command and keeps the current binding. The problem stays visible next to the recorder after the toast is dismissed. Release the non-modifier keys to try another combination. A failed write retains the draft for **Retry save**. When the configuration or available commands change, review the current bindings before retrying. **Remove** clears an assigned binding. **Restore default** removes the current command’s override.

The footer counts all overrides for the current runtime and platform, including removed bindings and overrides for commands outside the current search. **Restore all defaults** is disabled at zero overrides. Its confirmation initially focuses **Cancel**. Canceling returns focus to the restore action. Confirming restores the current profile only. If the configuration changed, confirm again against the latest configuration. Failed writes retain the accepted bindings.

If the keybinding preferences cannot be read, the dialog keeps showing the active bindings, explains the read failure, and disables editing. Web preferences belong to the current origin’s localStorage entry `alakai.keybindings.v1`. Desktop uses `userData/keybindings.json`. Back up and repair damaged data before reloading the page or restarting Harness. A newer document format requires a compatible Harness version.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The General Settings entry and shell overlay share one declared interaction store. Catalog and configuration updates arrive through injected observable hooks; recording and persistence use injected service callbacks. The shared modal primitive owns top-layer Escape, Tab traversal, and restoration to the invoking control.

All fixed actions come from the service's observable fixed catalog. Conversation and approval plugins contribute their own actions; this integration contributes shared menu actions. Rows follow locale updates and disappear when their registration is disposed.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Web Client](../../../docs/subsystems/web-client.md)
- [UI primitives](../ui-primitives/README.md)
- [Web app bundle](../../bundle/web-app/README.md)

-----

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side UI plugin layer that registers nothing model-facing.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Loading or unloading command owners invalidates an open recording draft even when saved overrides are unchanged; review the current bindings before retrying.
- On Windows and macOS Desktop, the focused recorder captures Tab and Escape as potential bindings. Use the pointer to activate **Cancel recording** or the dialog close control.
- Key recording uses physical positions with US-layout key names. Browser combinations are limited by the [shortcut service](../shortcuts/README.md). Only mounted feature owners contribute approval and double-Escape stop rows.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
