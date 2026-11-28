---
kind: upgrade-guide
description: "Custom Agent drivers and Session Remote clients support reordering pending turns."
---

# Support reordering in custom Session queues

## Change

The Agent `Inbox` interface requires `reorderNextTurn(messageId, anchorId, position)`. The Session Remote `QueueAction` union accepts `reorder`, with an `anchorId` and a `position` of `before` or `after`. Existing journals use the same inbox splice event.

## Migration

1. Implement `reorderNextTurn` in custom Agent drivers. Verify both IDs identify different pending turns. Commit the new order atomically while retaining message and attachment identities. Return `true` when the order already matches and `false` if either ID is unavailable.
2. Add the `reorder` case to exhaustive `QueueAction` handlers. If the Host returns `session/queue-reorder-unavailable`, read the current queue before retrying.
3. Verify that the driver restores the new order after reopening a Session and claims the queued turns in that order.
