---
kind: upgrade-guide
description: "Workspace Session creation on supported Hosts treats a supplied Session ID as a reuse candidate."
---

# Workspace Session creation returns the Host's chosen ID

## Change

On Windows, Linux, and macOS Hosts with the Workspace registry mounted, `session.create({ workspaceId, sessionId })` verifies the registered Workspace before activating the Session. The `sessionId` parameter selects an existing blank candidate. When no eligible blank exists, including when the supplied ID is unknown, the Host returns a new ID instead of creating the requested one. A missing, replaced, or unidentifiable directory can now cause `session/placement-unavailable`. Hosts without directory identity support retain the legacy `workspaceId` route.

The change records placement separately from Session journals. Existing journals are not rewritten or assigned a verified binding from their working directories. Verified placement grants no execution isolation.

In a new Web chat, the directory menu now selects the Workspace root or a registered project before draft activation. Opening an existing Session shows the directory recorded for it. Switching or opening New chat leaves its existing draft in that Session.

## Migration

1. Use the `sessionId` from the successful `session.create` response for navigation and subsequent requests. Supply `sessionId` only to suggest an existing blank.
2. On `session/placement-unavailable`, keep the existing conversation or draft and check the Workspace registration. Restore the original directory if it was temporarily moved, or select a current Workspace and create a new Session there. Existing history remains readable with its usual access checks.
3. Verify the caller uses the returned ID by creating a Session for a Workspace with no reusable blank and opening that returned Session.
