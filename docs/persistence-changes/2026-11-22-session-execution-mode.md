---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-22-session-execution-mode

## Summary

Records the isolated execution mode as a required opening event for new Sessions.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-22-session-execution-mode
baseline: false
changes:
  - root: "event:session/execution-mode"
    previous: null
    after: "29823f8ec8300688daa1d5113983871eff522712fd19da902724e3ecceb84c30"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

V4 histories without the event retain their original bytes. Current readers resolve legacy strict mode from Host checkpoints and refuse ambiguous placed Sessions. Older readers reject the unknown required event instead of opening a Strict Session for ordinary execution.

<a id="verification"></a>
## Verification

The built Windows Web scenario creates an ordinary and a Strict Session through the workspace composer. The journal records the chosen mode, and the focused Agent tests check legacy checkpoint inference and refusal without verified authority.

<a id="dev-note"></a>
## Dev Note

None.
