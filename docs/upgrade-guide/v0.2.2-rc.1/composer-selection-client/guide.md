---
kind: upgrade-guide
description: "Client extensions that select models or supply permission catalogs must handle the new selection and catalog states."
---

# Composer selection extensions

## Change

`ModelDirectory.select()` may now return `undefined` when another selection is pending in the same Session or when the connection generation ends before the response arrives. The Permission composer seat expects `PermissionSelectInjected.reload()` and a `status` in each `PermissionCatalogState` snapshot.

## Migration

1. Check for `undefined` before reading the model selection result. Keep the Session projection as the source for the confirmed selection.
2. Populate `PermissionCatalogState.status` with `loading`, `ready`, `error`, or `unavailable`. Supply the complete permission catalog for `ready` and `null` for the other states.
3. Implement `PermissionSelectInjected.reload()` to retry catalog loading under the current connection. Check that an unavailable catalog disables changes and a failed read offers a retry without submitting a permission change.
