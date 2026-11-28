---
kind: upgrade-guide
description: "The client ISession.loadOlder promise can now resolve to a failure result."
---

# Handle the `ISession.loadOlder()` result

## Change

The client `ISession.loadOlder()` method now returns `Promise<void | 'failed'>`. A failed page resolves to `failed`. Successful and skipped requests still resolve to `undefined`.

## Migration

1. If your wrapper returns the method call directly as `Promise<void>`, await it inside the wrapper or widen the wrapper's return type to `Promise<void | 'failed'>`.
2. If your view reports paging errors, check for `failed` and offer a retry. Confirm that a failed page leaves the loaded history visible.
