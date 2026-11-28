---
kind: upgrade-guide
description: "The Windows Web Host refuses a strict Session whose Workspace or Project overlaps Harness home."
---

# Keep Windows strict Sessions outside Harness home

## Change

Windows Web deployments using `strictWorkspaceIsolation` and `windowsMxcText` previously admitted some roots overlapping Harness home. The Host now refuses those roots so agent tools cannot write the records that authorize a strict Session to resume.

The strict Host requires authenticated owner Remote calls for the user terminal. A delegated peer or an in-process Agent bridge cannot operate that terminal.

## Migration

1. Keep `ALAKAI_HOME` outside the physical directory of each Workspace or Project used by a strict Session. Add its volume root to `web-runtime.config.windowsMxcText.deniedVolumes` in the deployment overlay.
2. Restart `alakai web` with the updated location or choose a project outside Harness home. Start a strict Session and complete a turn. Reopen that chat after another Host restart and send a follow-up to confirm the Session resumes within its original scope.
3. Keep the `strict-session-journals/` directory with the rest of Harness home when backing up. Existing chats without a checkpoint remain available for reading. [Windows Web configuration](../../../../packages/bundle/web-app/README.md#windows-mxc-text-tools)
4. Use the terminal from the owner's authenticated Web session. Confirm that the terminal opens and runs an interactive command there.
