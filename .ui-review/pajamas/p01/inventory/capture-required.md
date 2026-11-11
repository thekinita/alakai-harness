# Required baseline completion scenario

Status: coordinator's second run passed (one test, approximately 17 seconds, as reported by the coordinator). All six emitted PNGs and their ARIA have now been inspected by the inventory worker. They close the named B02/B03/B05 baseline gaps, with limitations recorded in `scenes.md` and `evidence-required/visual-review.json`. No test was executed by the inventory worker. Existing loading/transition captures remain qualified and the new corresponding captures supply the settled conditions.

Preserved scenario: `pajamas-p01-baseline.e2e.ts` beside this document. The coordinator removed its temporary executable copy from `apps/web/tests` after the accepted run. It is a capture task, not a permanent feature regression test. It uses one `launchWebScaffold`, the existing in-page picker overlay, one Chromium page and 24 cold persistence seeds constructed from the current `SESSION_FORMAT_VERSION`, `createUserMessage` and `createMessage`. No model call, install, build, user home or existing server is used by the scenario. Its scaffold allocates its own temporary storage and loopback listener and is disposed after the scenario.

The existing `seedSession` helper materializes the synthetic Session events through the shipped JSONL persistence provider; durable event files are not edited manually. This is real product rendering of an explicitly labeled synthetic scene, not live model execution. The coordinator's first attempted run with the historical `seeded-history/session.v3.jsonl` failed at its obsolete system-message source validation; that committed fixture is unchanged, and the temporary scenario now owns its minimal current-format synthetic seed instead.

Coordinator execution, after its current build prerequisite is ready:

```powershell
$p01Target = 'C:\Users\theki\code\deepseek-harness\apps\web\tests\pajamas-p01-baseline.e2e.ts'
if (Test-Path -LiteralPath $p01Target) { throw 'The temporary test path is occupied' }
Copy-Item -LiteralPath '.ui-review/pajamas/p01/inventory/pajamas-p01-baseline.e2e.ts' -Destination $p01Target
try {
  $env:ALAKAI_SNAPSHOT = 'replay'
  pnpm run test:web:built -- apps/web/tests/pajamas-p01-baseline.e2e.ts
} finally {
  Remove-Item -LiteralPath $p01Target
}
```

The temporary test is discovered by `vitest.web.config.ts`. It is deliberately not added to root Host/Client TypeScript program lists, because those shared files remain coordinator-owned. Remove the temporary test after collecting accepted artifacts, or register both compiler faces explicitly before including it in a permanent change/build check.

## Observable completion conditions

| File stem in `evidence-required/` | Barrier before capture |
| -- | -- |
| b05-long-sidebar-scrolled-en-light-wide | 24 loaded Session rows, actual scrollHeight overflow, nonzero scrollTop and visible collapse control |
| b02-populated-chat-en-light-wide | Actual cold history displays synthetic final `DONE` and the Chat view exists |
| b02-populated-chat-right-dock-en-light-wide | Real right-dock open marker and nonzero column width; original recorded Chat remains visible |
| b02-populated-trajectory-right-dock-en-light-wide | Real Trajectory scroll table mounted for the same Session |
| b05-settled-collapsed-rail-en-light-wide | Collapsed frame marker, rendered toggle, narrow sidebar track and no active frame animation |
| b03-settings-inventory-settled-en-light-wide | Actual Settings inventory preset chooser contains `Standard mode (default)`; loading text absent |

Each scene writes PNG and full ARIA YAML. `manifest.json` records viewport, capture time, PNG hash and qualification. `console.json` records the console tripwire. `result.json` distinguishes capture completion from visual acceptance. On failure, `failure.png`, `failure.aria.yml` and the named stage are retained. Screenshots do not save the authenticated URL or transport token.

## Inspection still required

The PNG/ARIA inspection and B02/B03/B05 reconciliation are complete for the six emitted scenes. The capture task does not inspect glyph contrast, platform caption clearance, touch or every theme/locale combination; it does not accept future target appearance. The captured default dock guide establishes dock composition, not every document/terminal/browser tab state. Any future rerun that fails a stage leaves that condition unverified until corrected and rerun through the coordinator.

The test follows the relevant `alakai-ci-test-reliability` rules: one owned scaffold/browser, state-based waits rather than fixed sleeps, no process-global clock/environment mutation inside the case, and awaited teardown. No build/test/server command was executed by this worker while preparing it.
