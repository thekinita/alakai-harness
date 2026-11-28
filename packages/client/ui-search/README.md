---
description: "Find items in the current workspace through grouped sources in the Web application header."
kind: "package-reference"
---

# @alakai-harness/alakai-client-ui-search

## Summary

Open Search in the Web header to find items from the sources registered for the selected workspace. The wide header opens a popover and the narrow header opens a dialog. You can move through results with the arrow keys and open a result with Enter.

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

Search uses a popover starting at 768 CSS pixels and a touch-friendly dialog below it. Resizing an open search keeps its query and active result. Every source supplies its own label and access policy. The interface reports individual source failures and leaves successful results available.

The Chats source searches the current confirmed Workspace. A content search failure keeps chat title and ID matches visible with a Retry action. The source reports additional results after a complete response.

| Configuration | Default | Purpose |
| --- | --- | --- |
| `debounceMs` | `200` | Wait after input before dispatching a query |
| `limit` | `20` | Maximum results displayed per source |

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The search slot stays mounted while the header changes layout. A window-local registry owns work for the current scope. Register a source or the scope provider in a Cordis effect and return its disposer. Sources authorize their searches and check access again before opening a result. Search requires a Host-confirmed Workspace ID. Scope changes and disposal cancel outstanding work and invalidate prior results.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [AppFrame](../ui-layout/README.md)
- [Workspace controller](../../api/workspace-controller/README.md)

-----

<a id="model-experience"></a>
## Model Experience

None, as the interface is a human-facing browser surface.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Workspace selection and chat search use the existing sidebar until the workspace integration supplies confirmed selection and a real chat source. The header requires a registered source and scope provider to return results.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
