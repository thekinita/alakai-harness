---
kind: upgrade-guide
description: "Older Session readers cannot open new journals that record a Workspace execution mode."
---

# Session execution mode

## Change

Sessions created with an execution mode contain the required `session/execution-mode` event. Older binaries reject journals carrying this event. Existing Session artifacts and strict checkpoint paths carry forward. See the [persistence acknowledgement](../../../persistence-changes/2026-11-22-session-execution-mode.md).

## Migration

1. Upgrade the Host and other readers of the same Session store before creating chats with an explicit execution mode.
2. Keep the Harness home and its `strict-session-journals/` directory together. For strict execution, keep the [Windows MXC provider](../../../../packages/bundle/web-app/README.md#windows-mxc-text-tools) configured and retain the verified Workspace or Project.
3. Open the existing chat and check that its history is available. A legacy placed Session whose mode cannot be verified remains readable. Create a new chat for subsequent work when the Host refuses activation.
