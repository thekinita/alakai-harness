# B10 existing multi-workspace capture

Status: prepared for the coordinator; not executed or accepted by the inventory worker. The executable temporary copy is `apps/web/tests/pajamas-p01-workspaces.e2e.ts`; the preserved copy is beside this document. No shared fixture, test configuration or product source was changed.

The scenario uses one real `launchWebScaffold`, its private temporary storage/loopback listener, the in-page picker overlay and one EN/light Chromium page at 1440×1000. It creates two real registered workspaces with long nested canonical paths and four current-format synthetic persisted Sessions. Each workspace has a `Shared baseline chat` and its own Alpha-only/Beta-only Session. The seed uses current typed message constructors, not the incompatible historical system-message fixture. The `seedSession` descriptor supplies each workspace's canonical path as `workspaceCwd` while retaining the same Host and persistence root; `attachSession` performs its real stored-header cwd validation. No model or authorization request is made.

The UI opens Alpha-only Chat, then captures current grouped, Workspace Tree and flat views. It also captures the real View options menu, aggregate search returning both shared-title Sessions, Beta-only search while Alpha remains open, and a completed no-match search. These scenes establish existing behavior only. They do not implement or accept B11 current-workspace-only filtering, restored selection, stale-response handling, draft/running preservation or any future avatar-menu behavior.

Coordinator queue command after its required build state is ready:

```powershell
$env:ALAKAI_SNAPSHOT = 'replay'
pnpm run test:web:built -- apps/web/tests/pajamas-p01-workspaces.e2e.ts
```

Output goes only to `inventory/evidence-workspaces/`: seven PNG/ARIA pairs, a manifest with hashes, synthetic entity membership metadata, redacted console observations and a result file. Failure retains its named stage and PNG/ARIA. Authenticated URLs are omitted from saved diagnostic strings; profile files, credentials, browser storage and transport tokens are not exported. Output is not added to the current evidence manifest until the coordinator runs the scenario and the actual images/ARIA are inspected.

The temporary executable is discovered by the existing Web Vitest include. It is not added to shared Host/Client compiler program lists. After accepted capture, the coordinator should remove only its temporary `apps/web/tests/pajamas-p01-workspaces.e2e.ts` copy and retain the inventory copy; otherwise permanent compiler registration is a separate shared-owner change.
