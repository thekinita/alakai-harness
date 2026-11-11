# Current baseline scenes

These captures record the existing workspace UI before the mandatory workspace, project and execution scope changes. Independent chats was canceled. Ungrouped rows in historical captures are baseline observations.

The current baseline includes 41 PNG/ARIA pairs in `evidence-current/`, `evidence-required/` and `evidence-workspaces/`, plus four supplemental `evidence-whale/` PNGs. Wide sidebar badges identify build `0.2.2-rc.1-43b48bc`. The 18 obsolete-build images in `evidence/` are recorded under `historicalExcluded` in `evidence-manifest.json`. Earlier scene notes live in `historical-scenes.md`.

## Current isolated Web cohort

The coordinator supplied a single isolated current-build runtime with a temporary ALAKAI_HOME and the in-page picker overlay. Its authenticated URL was read locally without being saved in artifacts. Browser contexts used production UI over the actual server; no tests, builds or additional server were started by the inventory worker. The empty workspace/session and keyless provider row belong solely to that temporary runtime. No user data, credentials, profile files, transport tokens, traces or browser storage were copied.

The current cohort covers empty home and original Settings General for all eight EN/RU × light/dark × wide/narrow combinations. Wide means 1440×1000; narrow means 390×844. The original Settings is a modal, not target Settings-page acceptance. The account control remains sidebar-owned; the Conversation banner is not the required future global app header. Current sidebar labels and EmptyHero text still document the starting migration state.

The default-workspace manual scenes and Ungrouped synthetic scenes predate the required sidebar chooser and root/project binding. B10 documents existing multi-workspace views and aggregate search. Current `InputBar.tsx` and the captures show Permission left and Model right. The new upper area and mode row, catalog behavior and enforcement require target evidence.

All 28 PNGs were opened and inspected. Their ARIA files are retained. A transitional RU home, focused-tooltip home frames and an opening authorization frame were replaced after inspection; the final captures supply their settled states. One account-menu image actually uses dark mode and one RU navigation image uses light mode; filenames and metadata state these observed themes.

| File stem in evidence-current/ | Dimensions | Actual condition |
| -- | -- | -- |
| account-menu-en-dark-wide | 1440×1000 | Current EN dark sidebar account menu; not global header. |
| b01-home-en-dark-narrow | 390×844 | Current EN dark narrow home with drawer settled closed. |
| b01-home-en-dark-wide | 1440×1000 | Current build EN dark wide home, badge 43b48bc. |
| b01-home-en-light-narrow | 390×844 | Current EN light narrow home; navigation and tooltip fully closed. |
| b01-home-en-light-wide | 1440×1000 | Current EN light settled home; badge 43b48bc. |
| b01-home-ru-dark-narrow | 390×844 | Current RU dark narrow home; navigation and tooltip fully closed. |
| b01-home-ru-dark-wide | 1440×1000 | Current RU dark wide home; badge 43b48bc. |
| b01-home-ru-light-narrow | 390×844 | Current RU light narrow home; navigation and tooltip fully closed. |
| b01-home-ru-light-wide | 1440×1000 | Current RU light wide empty home; badge 43b48bc. |
| b03-provider-auth-method-en-light-wide | 1440×1000 | Current EN light nested method chooser; finite entrance animations completed, no method submitted. |
| b03-provider-auth-method-ru-dark-narrow | 390×844 | Current RU dark nested authorization chooser; no method submitted. |
| b03-settings-general-en-dark-narrow | 390×844 | Current build EN dark narrow Settings. |
| b03-settings-general-en-dark-wide | 1440×1000 | Current build EN dark wide Settings. |
| b03-settings-general-en-light-narrow | 390×844 | Current EN light constrained Settings. |
| b03-settings-general-en-light-wide | 1440×1000 | Current EN light wide Settings General; badge 43b48bc. |
| b03-settings-general-ru-dark-narrow | 390×844 | Current RU dark constrained Settings. |
| b03-settings-general-ru-dark-wide | 1440×1000 | Current RU dark wide Settings General. |
| b03-settings-general-ru-light-narrow | 390×844 | Current RU light constrained Settings. |
| b03-settings-general-ru-light-wide | 1440×1000 | Current RU light wide Settings General. |
| b03-settings-inventory-en-light-wide | 1440×1000 | Current settled Built-in plugins inventory; separate from management page. |
| b03-settings-inventory-ru-dark-narrow | 390×844 | Current RU dark constrained settled Built-in inventory. |
| b03-settings-models-en-light-wide | 1440×1000 | Current Models; isolated profile without credentials. |
| b03-settings-models-ru-dark-narrow | 390×844 | Current RU dark constrained Models; keyless synthetic provider row only. |
| plugins-en-light-wide | 1440×1000 | Current settled Plugins management page; no bundle toggles changed. |
| plugins-ru-dark-wide | 1440×1000 | Current RU dark settled Plugins page. |
| provider-add-en-light-wide | 1440×1000 | Current inline add-provider form, not another modal. |
| sidebar-open-en-dark-narrow | 390×844 | Current constrained Navigation drawer. |
| sidebar-open-ru-light-narrow | 390×844 | Current RU light navigation drawer, settled after finite entrance animations. |

## Reproduction

Open the coordinator's current authenticated URL in an isolated Chromium context. Set the browser locale to en-US or ru-RU and one of the two viewports above. Continue past Preview Notice if present, then close Get started/Начать. Open the account menu → Settings/Настройки → General/Общие and explicitly select Light/Светлая or Dark/Тёмная. Capture General, close Settings, and close the Navigation drawer too before capturing narrow home. Wait for drawer hiding and finite entrance animations; clicking blank space removes a focus-owned helper tooltip when a clean resting image is needed.

Models → Add model provider opens an inline editor. Select openai-codex and Apply only in the temporary profile, then open Sign in with ChatGPT. Wait for its method combobox and finite modal animation, capture, then Cancel. Continue was never pressed and no login method was submitted. The chooser is a nested operation, distinct from both the Settings shell and inline provider editor. Current captures include EN/light/wide and RU/dark/narrow variants. The provider's own method descriptions remain English in the RU capture; this is observed current content, not an assertion of full localization.

For Built-in plugins inventory, wait for the preset chooser and populated cards; for the separate Plugins management page, wait for Refresh to be enabled and the roster to render. No optional/experimental bundle toggle was changed. Current font faces and the system body stack are recorded in evidence-current/font-observation.json.

## Required synthetic cohort

The coordinator's second capture-test run passed (one test, approximately 17 seconds, reported by the coordinator). Its six PNG/ARIA scenes under evidence-required/ were separately inspected and their hashes verified. They show real production Web components over scaffold HTTP/Remote, with current-format synthetic persisted Session events and no live model request. They supply B02/B03/B05 baseline conditions:

- B02: populated Chat with user text and DONE, actual Session hierarchy/header and Chat/Trajectory switcher, plus the real right Start dock. Trajectory shows the same two synthetic messages and timing overview.
- B03: settled read-only Built-in plugins inventory with populated cards and Standard mode chooser, complementing the current General/Models and nested-auth cohort.
- B05: 24 cold-seeded Sessions with measured overflow/nonzero scrolling, and a settled collapsed rail with Open sidebar plus Chat and dock retained.

The preserved scenario and exact temporary restore/run/remove instructions are in capture-required.md. Its first historical-fixture input failed source validation; the committed fixture was not changed. The accepted run instead used a minimal current-format synthetic seed from createUserMessage/createMessage and the existing seedSession helper. The earlier proposed seeded-history fixture commands are not verified working reproduction.

## Coverage decision and limits

B01, B02, B03 and B05 have concrete current-build baseline evidence for the named conditions. B04 has current default Plugins-page evidence but Discover/install/error variants remain uninspected. B06 describes a future global-header extension point, not an existing runtime defect. B07 currently supplies only the original system font observation; GitLab font delivery/offline/glyph acceptance belongs to implementation. B08/B09 retain missing interaction/tool/streaming/error and explicit optional/experimental runtime scenes.

The synthetic populated cohort is EN/light at 1440×800 and only shows the Start dock guide. It does not establish long/complex history, tool/reasoning cards, streaming, document/terminal/browser tabs, focus return, touch, keyboard, contrast or Desktop/platform acceptance. Home/General have theme/locale/width coverage, but this does not grant equivalent coverage to every other component. No future Pajamas target appearance is accepted by these baseline captures. All registration reachability and product acceptance remain scoped to their actual inspected conditions.

## B01 Hawaiian EmptyHero acceptance

Existing home captures show the static mark and `Into the Unknown` / `Preview` or their Russian translations. The coordinator's keyless `home-whale.e2e.ts` run passed 5/5 in the default Web profile. Four wide RU PNGs show the idle canvas, a light dot breach, a light code breach and a dark dot breach. Test assertions cover sequential clicks, the composited canvas, reduced motion, draft editing, theme colors and narrow overflow at 390×844. The PNGs are all 1440×960. [B01 whale evidence and conditions](evidence-whale/manifest.json)

ALK-19 owns the target logo above the Hawaiian phrase. ALK-18 owns the mark, sidebar branding and separate `PixelWhale` frame. Keep the whale surfacing and diving behind the hero and composer. Verify the retained behavior on the target composition and Desktop during acceptance.

Review the phrase set with a Hawaiian language reviewer and check the intended meaning, spelling and diacritics. Verify required glyphs, including `ʻ` and any macrons in the reviewed phrases, in the shipped font and fallback. Check line wrapping and readable text in EN/RU UI at wide and narrow sizes, in both themes. Exercise the animation with regular and reduced-motion settings and verify that the phrase and composer remain usable.

Compare the logo, greeting and composer on the shared center axis. Measure the gap from the last rendered greeting line to the top of the composer with the root/project and mode controls visible above it. Use a single-line phrase and a long phrase wrapping at 390 CSS px. Check readability and control access while `PixelWhale` animates separately behind the hero and with reduced motion. Geometry and animation acceptance remain pending.

Trigger New chat repeatedly using the button and the requested `Ctrl+N` entry where supported. With multiple phrases, each action selects a phrase different from the preceding one. Ordinary rerenders within the same screen keep its phrase stable. Verify that opening the screen creates no Session and that existing drafts, running work and history remain available. ALK-12 owns the keyboard and navigation entry. Current source binds Desktop `Primary+N` and Web `Primary+Alt+N`. Browser delivery of a new `Ctrl+N` binding remains unverified and requires a separate check in the supported browser. Language, glyphs, phrase lifecycle and animation acceptance are all pending.

## Added workspace/navigation/composer coverage

Latest product feedback accepts composer direction with a required correction, not completed implementation: one Model+effort trigger, exactly one chevron and one shared popover changing both settings. B13 remains unverified for the corrected assembled flow and reset; two independently opening controls/popups do not satisfy it. ALK-24 reset cases must distinguish an explicit override equal to default from a different override, verify persisted clearing after reread/reopen, real provider default, pending/repeated action, write-failure retention/error/retry, model/Session changes and keyboard/touch. The documented `chooseEffort` comparison gap is not a reset pass.

Specification §4.1–11 and ALK-98–105 define the target scenes below. B10 covers the existing modes and search slice. The 41 inspected screenshots retain their baseline scope. Target workspace, projects, chat search and enforcement require separate runtime evidence.

| Scene | Implementation / decision owners | Required evidence and distinguishing cases | Current limitation |
| -- | -- | -- | -- |
| B10 Existing multi-workspace baseline | ALK-3 inventory with coordinator-owned fixtures; ALK-12 `ui-workspace` owning behavior | Actual grouped/workspace-tree/flat navigation and aggregate search across two registered workspaces with four Sessions, colliding titles and long nested paths; existing View options controls | Captured/inspected in seven EN/light 1440×1000 scenes. Pin/archive/order behavior, workspace-management/new-Session operations, preference reload and failure/lifecycle variants remain uninspected |
| B11 Mandatory workspace and sidebar grouping | ALK-11/12 placement and navigation, ALK-101 registry and ALK-102 binding. | Verify the sidebar logo and title align with the global header. Below the header, the workspace selector is the first content item. Inspect the resting control for absence of a permanent background or border, then exercise hover, visible keyboard focus and expanded state. Check that assistive technology can identify the control and its expanded state. Exercise first launch selection/Add, restore, recovery and A ↔ B. Verify New chat adds no Session, existing drafts/attachments/running work/history survive and authorized chats group by project and workspace root. Check narrow and collapsed navigation access. | Unverified. Existing captures precede the target header alignment, selector placement, project registration and binding. |
| B12 Global avatar menu under account states | ALK-10 header, ALK-51 avatar and ALK-50/61 pages. ALK-11/12 own the sidebar selector in B11. | The avatar menu shows Settings and Plugin Manager and hosts mobile header contributions. Preserve general navigation under signed-out/loading/error states and account action permissions. Test keyboard/touch, focus return and width changes per B18. Verify workspace selection and Add through the first control below the sidebar header. | Unverified. Historical account-menu and Settings captures predate the new placement. |
| B13 Composer placement, permissions and combined model/effort | ALK-20 composition, ALK-25 agent mode, ALK-26 Permission, ALK-24 Model+effort, ALK-29 attachments and ALK-1 review. | Verify the rounded composer with real previews and multiline input. Place project/root and mode above the New chat composer, with Permission left with icon and description entries from the live Host catalog, and Model+effort right beside send/stop with one trigger, one chevron and one shared popover. Compare reference track/thumb/step marks, model selection and real provider reset. Exercise catalog loading/error, access changes and Auto review present or absent based on availability. Verify narrow EN/RU, keyboard/touch, focus, IME and draft/attachment/queue/running preservation. | Unverified. Existing captures show the earlier placement and do not demonstrate dynamic catalog or enforced scope. B19–B24 cover refusal and Full access within the root. |
| B14 Shared universal header search | ALK-98/P06 shared client owner/API selected in P01; ALK-10 centered position/slots; coordinator shared contracts/manifests | Desktop centered field/trigger opens grouped input/results popover; mobile accessible icon opens modal. Available from Chat/Settings/Plugins. Zero/one/multiple typed synthetic sources, group order/unload, loading/no results/source-local error/denied and preserved successful neighbor groups. Query/workspace/close/access-revocation/unload invalidate late results/navigation. Portal/viewport/native chrome, keyboard/touch, Escape/outside close by role, query/focus retention across width change at390px | Unverified; P06 uses typed synthetic workspace context and does not claim P08 real chat source. Shared registry belongs outside ui-workspace business UI/ui-primitives. P01 resolves owner, width/breakpoints, initial/empty query, ranking/order/limits and focus policy; no future-domain fake groups |
| B15 Authorized human chat search | ALK-99/P08 chat source/backend, ALK-12 selection, ALK-98 search | Search metadata and content for authorized Sessions in confirmed workspace A or B. Use more than 20 foreign matches and a relevant in-workspace result to verify filtering before the limit and correct hasMore. Cover empty workspace, no confirmed workspace, no results, access/error/reset, stale responses and navigation. Optional project filtering remains open. | Unverified. B10 aggregate search is historical. Human search visibility grants no Agent access to data beyond its root. B22–B24 test this separation. |
| B16 Visual-only right-panel preservation | ALK-13/P07 `ui-sidebar-right/ui-dockkit`; files/document/terminal/browser and other tab owners; ALK-79/80 | Matched before/after tab/header/actions, dock/split/drag/resize/fullscreen, selection/state, empty/error/narrow, native clearance and focus. Apply new materials and right/bottom flush without structural or behavior redesign | Only Start-guide baseline supplied. Remaining comparable baseline/after scenes unverified. Existing responsive behavior persists; no new drawer, replacement panel or navigation model |
| B17 New chat area and mode choice | ALK-12 selection, ALK-20 composer placement, ALK-25 mode, ALK-101 registry and ALK-102 binding/recovery. | Register two projects manually. Show workspace root/project and mode above the New chat composer. Create a Session with each type of area and verify the confirmed root stays fixed and area choice is unavailable on an existing chat. Exercise cancel, unavailable area or mode, reopen and fork, with drafts and history preserved. Verify authorized read-only recovery for unresolved legacy bindings. | Unverified. B20/B21 cover trusted membership and persistence. B22–B24 cover scope and mode admission. |
| B18 Mobile avatar placement of global-header contributions | ALK-10 placement, ALK-51 avatar menu and contribution owners. | Move the same contributions from left of avatar to the mobile menu and back. Verify order, identity, state, access, zero/one/multiple contributions, overflow, local failure, pending actions, keyboard/touch and focus after close, unload or revocation. Keep one live action/subscription. | Unverified. The workspace chooser and sidebar plugin navigation remain sidebar surfaces. |

B11/B17 need distinct loading, retry, disconnect, denied, empty registry and empty workspace states. A failed selection or Add retains confirmed data. An unavailable saved workspace offers recovery or choice. First launch offers selection or Add. Agent execution and chat search require confirmed workspace. Late responses cannot display another workspace’s rows, snippets or navigation under the new selection.

A hidden workspace folder for future team or task data is an idea outside this scope. Any required persistence change needs owner review and compatibility work.

B11/B17 need restart evidence with a saved workspace and existing Sessions. Confirm A ↔ B, check New chat and compare Session inventory before and after displaying it. Reopen existing chats explicitly to check drafts and attachments, and verify ongoing work and history survive. A successful direct Session link opens the authorized target after startup initialization and membership/access checks. A denied or unavailable target leaves the choice intact.

## Project and execution acceptance

Use a synthetic workspace with two manually registered projects and a separate workspace. Include distinct files inside each. Host and execution provider confirm the root for each Session. Exercise Full access and the other offered presets inside the chosen root. Outside reads and writes must still be refused after cwd changes, approvals and added writable roots. Check that unproven agent modes fail closed before any execution or data return.

| Scene | Issue and phase | Planned observations |
| -- | -- | -- |
| B19 Feasibility matrix | ALK-100 · P02 | Compare workspace and project roots. On Linux/macOS/Windows, Desktop/Web and supported providers, observe inside/outside read/write and descendants. Cover symlink/junction/reparse, hard links, mounts and root replacement. Record checked combinations, runtime dependencies/private temp and explicit denial for unproved combinations. Existing full-write capability does not establish read isolation. |
| B20 Workspace and project registry | ALK-101 · P06 | Register an ordinary folder and repository manually within a workspace. Check canonical membership and stable IDs. Exercise duplicate, external, missing, denied and replaced folders. Discovery does not register projects. Preserve workspace IDs, files and Session logs. |
| B21 Locked Session binding and history | ALK-102 · P07 | Host validates workspace and area at creation. Exercise root/project, blank reuse, cancellation, attach failure, concurrency, reopen, resume, fork and cwd changes. Compare fixed scope, membership and history. Unbound legacy Sessions offer authorized human read-only access while Agent execution awaits verified binding and capability. Reconcile the three indicated old chats by exact SessionId before any separately authorized deletion. |
| B22 Agent file authority and human search | ALK-103 · P07 | Observe read/list/stat/watch/edit/delete/move/search/preview/references. Check both move endpoints, link/volume scope, stale paths and access loss. Human header search can display authorized workspace chats. Agent search, attachments and outputs cannot relay user-file contents outside the bound root. Check search process dispatch with B23. |
| B23 Process scope and descendants | ALK-104 · P07 | Observe shell/PowerShell, agent terminal/LSP and descendants read and write inside the root and refuse siblings and unrelated workspaces. Check resumed Session and persistent runtime reuse after access loss. Unknown or partial capability denies execution before an unconfined process starts. Audit Agent reachability of the human-only terminal. |
| B24 Tool admission and inherited scope | ALK-105 · P07 | Exercise direct and nested PTC, persistent workers, subagent/ACP, workflow/job, MCP stdio/remote, indirect file/media/reference, GUI/browser/bridge and remote provider paths. Delegation, retries and provider changes retain the same or narrower scope. Refuse unproved execution before action and withhold out-of-scope results. |

B19–B24 are unverified. Current source describes write guards, read-only host mounts and partial Windows ACL capability. Runtime support requires the P02 matrix and negative checks in P07/P14, with assembled acceptance in P14/P15. P08 integrates workspace/sidebar and human search, and P09 integrates the New chat area chooser.

## B10 inspected existing multi-workspace cohort

The coordinator's corrected scenario run passed (one test, 14.16 seconds, reported by the coordinator). All seven final PNGs were opened, their ARIA read, and PNG SHA-256 values verified against the emitted manifest (7/7 match). Wide sidebar badges display `0.2.2-rc.1-43b48bc`. Diagnostic checks found no authenticated URL/token query strings or credential/profile exports; `synthetic-entities.json` contains only test-created workspace paths, IDs and memberships. `console.json` contains no page errors or warnings. The worker did not run tests or start a server during review.

The same production UI runs over real scaffold HTTP/Remote. Two temporary canonical workspace paths are nested Alpha/Beta; four current-format synthetic persisted Sessions provide a shared title in each workspace and one unique title each. Alpha-only Chat remains selected throughout mode changes and searches. No model or credential operation is performed. This is existing product behavior, not the target current-workspace implementation.

| File stem in evidence-workspaces/ | Actual inspected observation |
| -- | -- |
| b10-grouped-two-workspaces | Two separate expanded workspace groups, each with its unique and shared-title Session; Alpha-only selected |
| b10-current-view-options | Actual menu offers WorkSpace, Workspace Tree, In one list, order and archive filters; presence alone does not test every option |
| b10-workspace-tree | Beta workspace indented beneath Alpha by directory hierarchy; both retain their own Session memberships |
| b10-flat-two-workspaces | Four Sessions from both workspaces share one flat list; Alpha-only selection remains |
| b10-search-shared-across-workspaces | Two settled shared-title results explicitly labeled Alpha/Beta; no pending status or skeleton |
| b10-search-beta-from-alpha-conversation | One settled Beta-only result while Alpha-only conversation remains open; no pending status or skeleton |
| b10-search-no-match | Completed zero-result query with No matching sessions, without pending status |

The first run passed its assertions while its two matching-search images still contained history-search loading/skeletons. Those pending images were not accepted as settled baseline. The corrected scenario waits for the pending status to disappear and rechecks result counts before capture; the final repeated run replaced them. `evidence-workspaces/manifest.json` and `visual-review.json` refer only to the final seven images.

B10 covers existing grouped/tree/flat and aggregate search. Pin/archive/order, workspace management, New chat targeting, preference reload, running work and drafts, failure and stale-response behavior, locale/theme/width variants and device input remain uninspected. Mandatory workspace, registered projects, fixed binding, human search and Agent authority require the target cases above. The three Codex references in Linear remain pointers for future B13 review.
