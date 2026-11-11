# P01 / ALK-3 baseline inventory

The current specification requires a registered, accessible workspace for working Sessions and retires Independent chats. The baseline evidence records the build before this decision.

This review record covers the current Web/Desktop UI owners, production slot registrations and additional visible contribution registries. It prepares migration; it does not accept Pajamas implementation. React and Settings as a page are fixed product decisions.

## Artifacts and evidence levels

- `registrations.json` contains 309 production slot/factory call sites across 68 package owners and 242 test-only call sites, with source locations, names, keys/IDs, children and components. A call site can register multiple entries or render nothing under a condition; these counts are not mounted-entry counts.
- `registrations.md` groups the production registrations by owner. `non-slot-registrations.json` records action-card bodies, context menus, tab definitions and Conversation event/view/text contributions; these must remain in coverage even when they add no new slot call.
- `source-manifest.json` records the paths, SHA-256 hashes, and byte lengths of 133 source files from revision `43b48bc`. The local `source-snapshot/` contains copies from that clean checkout. The reviewer verified that every copy matches the revision byte for byte. The directory is excluded from the P01 commit.
- `evidence-current/` contains 28 inspected PNG/ARIA scenes from the current-build isolated Web runtime. `evidence-required/` adds six inspected current-build scaffold scenes, and `evidence-workspaces/` adds seven inspected B10 multi-workspace scenes. `evidence-manifest.json` lists these 41 current baseline images; the 18 obsolete-build images in `evidence/` are historical only and explicitly excluded. `scenes.md` is the current scene authority. Source inspection is not runtime acceptance.
- `evidence-whale/` adds four inspected wide B01 PNGs from the coordinator's 5/5 keyless built Web run. Its [manifest](evidence-whale/manifest.json) records the command, conditions, hashes and scope. The run covers the existing `PixelWhale` interaction. Target hero acceptance remains open.
- `requirements.md` maps the updated specification's eleven product requirements to implementation owners and acceptance scenes, including universal search, current workspace, avatar navigation, Codex-like composer and visual-only right-panel changes. The approved batch protocol remains a separate process requirement.
- `classification.md` separates infrastructure, external content, preview/test-only, optional and experimental status. Optional delivery and experimental maturity are independent.

The registration scanner ran with `node .ui-review/pajamas/p01/inventory/scan-registrations.mjs`. It uses the installed TypeScript parser; comments and type declarations do not count as calls. It scans `packages` and `apps/desktop`, excludes built/dependency directories, and separates tests by path. It cannot establish runtime reachability, access gates, actual ordering, per-session lifetime or visibility. There are no dynamically supplied option objects in the captured slot call sites, but expressions used for names/keys/IDs and loops remain source expressions.

To recover the source copies, retrieve the paths in `source-manifest.json` from revision `43b48bc` and compare their hashes with the committed manifest. The scanner can also recreate `source-snapshot/` when run from the root of a clean checkout of that revision with the scanner and TypeScript available. It rewrites its output manifests, so keep the committed manifest for comparison.

## Current baseline observations

The target keeps a rounded composer with real previews and multiline input. New chat puts project/root and agent mode above the composer. Within the composer, Permission stays on the left and Model+effort stays on the right beside send/stop. Model and effort share one trigger, one chevron and one popover. B13 still needs assembled reference comparison and reset, persistence and failure evidence.

Global-header plugin contributions sit left of the avatar on desktop and move into its menu on mobile. ALK-10/51 and contribution owners preserve order, identity, state, access and one action/subscription lifetime. Open menus remove unloaded or revoked entries. Width changes retain focus on an available control or move it to a safe trigger. B18 covers these cases and remains unverified. Sidebar plugin navigation occupies a separate region.

The default isolated Web interface displays the sidebar label `Alakaʻi Local Build` and its build badge, and an empty Conversation hero `Into the Unknown` / `Preview` (Russian equivalents in RU). Collapse is at the top of the sidebar. The account menu is at its bottom. These are starting observations for the requested migration.

The target EmptyHero places the logo above the Hawaiian phrase. The phrase and composer share a center axis, with the compact gap checked against the reference when the phrase wraps and the upper chooser row is visible. Keep `PixelWhale` as the separate surfacing/diving background layer. ALK-19 owns composition and phrase selection, and ALK-18 owns the logo and animation artwork. New chat and the requested keyboard entry select a phrase. Skip an immediate repeat when several phrases are available and keep the phrase stable within the screen. Language, glyphs and regular/reduced-motion behavior still need review.

ALK-12 owns New chat navigation and shortcut dispatch. The current `session.new` registrations use Desktop `Primary+N` and Web `Primary+Alt+N`. B01 still needs platform verification of the requested `Ctrl+N`, including a separate browser check, and verification that the screen opens without creating a Session. The existing captures record the old hero.

The current Conversation header is the banner containing right-sidebar access and Session controls. It is not the requested global application header. `ui-layout` currently declares `sidebar`, `main`, `rightbar`, `shell.bottom`, `shell.overlay` and `shell.leading`; the future global avatar/plugin position is a new accepted requirement, not a current runtime defect.

## Target workspace and projects

The sidebar logo and title sit at the top, aligned with the global header. The workspace selector is the first content item below the header. Its resting state has no permanent background or border, and hover, focus and expanded states are visible and accessible. Use it to select or Add an accessible workspace. Settings and Plugin Manager stay in the avatar menu with mobile header contributions. Within a workspace, the user manually registers existing child folders or repositories as projects. The root remains available. The sidebar lists authorized chats for the selected workspace and supports grouping by project and workspace root. ALK-11/12 own placement and selection. ALK-101 owns canonical membership and stable project IDs. B11 still needs runtime verification.

Startup restores the last confirmed accessible workspace and opens New chat. A confirmed workspace change also opens New chat. Displaying the screen creates no Session and preserves drafts, attachments, running work and history. First launch offers workspace selection or Add. An unavailable saved workspace shows recovery. Agent execution and chat search require confirmed workspace selection.

Direct Session links are explicit navigation after startup initialization and membership/access checks. An unavailable or denied link leaves the workspace selection intact. Automatic default workspace creation remains a product decision. B11/B17 still need startup, recovery, switching and link evidence.

New chat offers the workspace root or a manually registered project and an agent mode above the composer. ALK-20 owns placement and ALK-25 mode. ALK-102 will validate and store workspace and physical area at Session creation. The area stays fixed through reopen, fork, sidebar navigation and changes to cwd. ALK-102 also owns recovery and inventory of unbound legacy Sessions, authorized human read-only access and exact ID reconciliation with the user before any separate deletion of the three indicated old chats. Existing Ungrouped and B10 captures show the old UI.

Existing `InputBar.tsx` places Permission left and Model trailing. The target Permission menu uses live Host catalog entries with icons and descriptions. Auto review appears when available through that catalog and access. ALK-26 owns this behavior. ALK-24 owns the combined Model+effort control, reference slider, real supported levels and provider-default reset. ALK-29 owns real attachment previews and plus-menu actions. B13 still needs checks of catalog changes, pending/denied modes, reset, focus and narrow layout, and preservation of draft, attachments, steering, queue, IME and running state.

ALK-98/P06 and ALK-10 own the centered desktop search popover and mobile modal. ALK-99/P08 and ALK-12 own authorized human chat search in the confirmed workspace and removal of the old sidebar search. B14/B15 cover selection, metadata/content, scope before limits and stale requests. Agent/model-visible data, including snippets, attachments, references and tool results, obey the Session’s bound root. Human workspace search is a separate surface. Project filtering for human search remains a design decision.

The action screen must have a rounded upper-left corner while staying flush and square at right/bottom edges; exact radius remains P01-owned. The right workspace panel changes visually only under ALK-13 and its content owners: preserve its existing structure/tabs/actions, dock/splits/drag/resize/fullscreen, selection/slots and normal responsive behavior. The current Start-guide capture supplies one baseline condition, not all right-panel behavior; B16 matched before/after variants remain missing. No replacement panel, new navigation model or new drawer is authorized by styling.

Settings currently renders a modal with a mask and section navigation. The provider authorization method chooser is a separate nested dialog. The add-provider editor is an inline form within Models, not another dialog. The future Settings page must preserve this distinction. The Plugins management page and Settings Built-in plugins inventory are different registrations and different scenes.

The captured body font stack is the current system stack; `evidence-current/font-observation.json` lists current-build browser font faces. GitLab Sans/Mono are not present in that baseline. This observation does not cover offline font loading, glyph completeness or boot/Desktop font delivery.

## Target Agent file authority

Host and execution providers must enforce the Session’s confirmed workspace or project root for Agent and every agent-accessible file, process and tool route. Read and write stay inside that root. Full access, other permission presets and approvals operate within it. cwd, UI filters and added writable roots cannot widen it. Unknown scope or unverified capability must fail closed before access, execution or returning contents, including unproven agent modes. Human-only terminal and human search keep separate access. Any route available to Agent must pass the same checks.

ALK-100/P02 owns the platform/provider feasibility matrix, ALK-101/P06 registry and API, and ALK-102–105/P07 Session binding, file operations, processes and tool admission. B19–B24 cover real inside/outside outcomes, links and physical roots, descendant and persistent execution, PTC/delegation/MCP and permission failures. The current snapshots and source observations establish baseline only. Availability requires demonstrated provider capability and assembled P14/P15 acceptance.

## Execution and limits

No Git operations, dependency installation, builds, tests, fixture updates or additional server were performed by this worker. The coordinator owns the isolated server and shared checks. A keyless `openai-codex` provider row was added only to that temporary profile to expose its method chooser; no credentials were entered and Continue was not pressed. Browser contexts used EN/light and RU/light/dark at 1440×1000 and 390×844. No model request was made.

The first persistent browser tool session lost its handles after a timeout waiting for a nonexistent English `Expand sidebar` label. Earlier dark captures had already completed. A second browser captured the RU scenes and closed normally. The coordinator should stop only its isolated runtime after accepting evidence; this worker did not stop shared processes.

The coordinator's second required-capture run passed (one test, approximately 17 seconds, as reported by the coordinator). All six emitted PNGs and their ARIA were inspected. They close the named B02/B03/B05 baseline gaps: synthetic populated Chat and Trajectory, actual Session header and Start dock, scrolled 24-Session list, settled collapsed rail and loaded Settings inventory. `evidence-required/visual-review.json` records the scoped result. This does not establish that all registrations have been exercised. Platform/optional/experimental scenes remain explicitly uninspected, and only the coordinator can accept both children and close P01.

The coordinator's corrected B10 capture run passed (one test, 14.16 seconds, as reported by the coordinator). All seven final PNGs and ARIA were inspected, hashes matched 7/7, and build badge `43b48bc` was visible. Both matching search captures are settled: the pending history-search status and skeleton are absent; results identify both Alpha/Beta shared-title Sessions or Beta-only while Alpha Chat stays open. The first run's pending search images were replaced by this corrected run and are not accepted as settled evidence. `evidence-workspaces/visual-review.json` records scope and diagnostic checks; no authenticated URL, credential/profile file or token was copied.

B10 covers existing grouped/tree/flat and settled aggregate search at EN/light 1440×1000. It leaves pin/archive/order, workspace management and New chat targeting, preference reload, failure/access/stale responses, drafts/running work and input-device cases uninspected. B11–B24 describe target cases awaiting runtime verification.

The old manual cohort displays `d1d3a34-dirty` and is not a current baseline. Its earlier report is preserved only in `historical-scenes.md`. The replacement manual cohort and required scaffold cohort both display `43b48bc`; the replacement wide EN/RU images visibly show `0.2.2-rc.1-43b48bc`. Runtime screenshots establish the named assembled scene, not exhaustive source-to-artifact or product acceptance.

## Sources

- [ALK-3](https://linear.app/kinita/issue/ALK-3) and [P01 / ALK-82](https://linear.app/kinita/issue/ALK-82).
- [Product specification](https://linear.app/kinita/document/tz-migraciya-vsego-ui-alaka%CA%BBi-na-pajamas-ffdbd242a3f8), [coverage map](https://linear.app/kinita/document/karta-ui-plaginov-etapy-i-zavisimosti-redizajna-892c5bf00351), [approved batch protocol](https://linear.app/kinita/document/utverzhdyonnyj-plan-parallelnye-pachki-v-odnom-checkout-d61417d58616).

The matrix follows specification §4.1–11 and ALK-98–105. The three Codex reference pointers in Linear remain inputs to B13 review. A hidden workspace folder for future team or task data stays outside the present scope.
