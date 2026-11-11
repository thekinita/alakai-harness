# Historical capture notes — excluded from current baseline

The following earlier report contains an obsolete-build manual cohort. Use scenes.md and evidence-current instead for current baseline claims.

# Reproducible baseline scenes

The coordinator launched one isolated supported Web profile with the in-page picker overlay and a temporary ALAKAI_HOME. Its authenticated URL was read from its temporary stdout log without saving or publishing it. This worker used actual production components over that server, without RemoteMock substitution. The temporary home supplied the default empty workspace/session on startup. No user profile was opened.

## Capture procedure

Use the coordinator's existing authenticated URL. Launch Chromium with `locale: en-US`, viewport 1440×1000 and `colorScheme: light`. Dismiss Preview Notice with Continue, then dismiss Get started with Close. Wait for the composer textbox and absence of the onboarding dialog before capturing the settled home. Open Account menu → Settings for General; choose Models or Built-in plugins for those sections. The original Settings shell has role dialog. Select Dark in General to capture dark home/Settings. Only the isolated profile is modified.

For provider authorization, Models → Add model provider opens an inline editor. Choose `openai-codex`, Apply, wait for the saved row, then Sign in with ChatGPT. Wait for the login-method combobox; capture without pressing Continue, then Cancel. This produces the nested method chooser without submitting credentials or opening a login flow.

For RU scenes use a fresh browser context with locale `ru-RU` and viewport 390×844; close the localized Get started dialog. Open sidebar to capture the navigation drawer, then account menu → Settings. General offers Light/Dark. Resize the same context to 1440×1000, close Settings, choose Plugins, and wait for Refresh to become enabled before capturing the page. Collapse sidebar and wait for layout settling before a comparable final capture. The retained collapsed capture below was taken during the transition and is explicitly partial evidence.

All captures are full-page PNG plus visible-text TXT. The TXT files are supporting content observations, not accessibility snapshots. Browser ARIA was inspected live for the default home, original Settings, provider chooser, navigation drawer and Plugins page. Representative PNGs inspected visually: settled EN dark home, EN light Settings General, RU dark narrow home/Settings, provider method chooser, and collapsed Plugins.

## Evidence index

| File stem in `evidence/` | Region / condition | Evidence qualification |
| -- | -- | -- |
| home-en-light-wide | Initial light home | Startup timing not stabilized; retain as transient, do not compare as settled baseline |
| home-en-light-wide-settled | Empty Conversation + expanded sidebar, EN light, 1440×1000 | Settled after notice/onboarding dismissal |
| account-menu-en-light-wide | Sidebar account menu | Actual menu anchored at sidebar bottom |
| settings-general-en-light-wide | Original Settings General | Actual surrounding mask/modal; not target Settings page |
| settings-models-en-light-wide | Models section | Empty credential field in isolated profile; no credential entered |
| provider-add-en-light-wide | Add-provider editor | Inline form inside Settings; filename does not imply modal |
| provider-auth-method-en-light-wide | Nested provider authorization method dialog | Method chooser populated; Continue not pressed |
| settings-plugins-en-light-wide | Built-in plugins section | Loading capture; not completed inventory acceptance |
| settings-general-en-dark-wide | Original Settings General in dark | Actual theme selection |
| home-en-dark-wide | Empty Conversation in dark | Settled current composition |
| home-ru-dark-narrow | Empty Conversation, RU dark, 390×844 | Actual constrained home |
| sidebar-open-ru-dark-narrow | Navigation drawer over home | Actual drawer; no long-list scroll coverage |
| settings-general-ru-dark-narrow | Settings, RU dark, 390×844 | Actual constrained modal; long translated labels visible |
| settings-general-ru-light-narrow | Settings, RU light, 390×844 | Actual light selection |
| home-ru-light-narrow | Home after leaving Settings | Actual constrained light home |
| plugins-ru-light-wide | Plugins management page, RU light | Refresh enabled and Built-in/Experimental roster rendered; no toggles changed |
| plugins-collapsed-ru-light-wide | Plugins with sidebar collapsing | Transition/partial evidence: not proof of settled rail controls |
| plugins-ru-light-narrow | Plugins, RU light, 390×844 | Constrained page capture; not exhaustive interaction review |

The plugin inventory loading state was transient; it was not established as a runtime defect. A later Plugins management capture completed its roster. The required-capture cohort now adds a settled Settings inventory screenshot below.

## Required capture completion

The coordinator ran the temporary scenario after correcting its incompatible historical fixture input to a current-format synthetic seed. Its second run passed (one test, approximately 17 seconds, reported by the coordinator). The worker then opened all six actual PNGs and read the ARIA outputs. The files, dimensions and hashes are included in the combined `evidence-manifest.json`; `evidence-required/visual-review.json` records the scoped visual decision. No further test/build/server command was run by the worker for this review.

| File stem in `evidence-required/` | Actual visual and ARIA observation | Baseline result |
| -- | -- | -- |
| b02-populated-chat-en-light-wide | User message, assistant DONE, Completed status, composer and Session hierarchy/Chat/Trajectory header visible | B02 populated baseline supplied |
| b02-populated-chat-right-dock-en-light-wide | Same Chat plus right Start dock, Workspace files/New terminal/More tools and dock controls | B02 assembled Chat/dock baseline supplied; tab bodies not exercised |
| b02-populated-trajectory-right-dock-en-light-wide | Same synthetic user/assistant rows in Trajectory table and timing overview, with dock retained | B02 second view supplied; complex tool/reasoning data absent |
| b03-settings-inventory-settled-en-light-wide | Original Settings modal shows Built-in plugins search, populated Session plugin cards and Standard mode preset chooser | B03 missing settled inventory supplied; existing modal is a baseline, not target Settings-page acceptance |
| b05-long-sidebar-scrolled-en-light-wide | 24 cold-seeded synthetic Sessions, nonzero list scroll and overflow established by test, bottom rows/Show less visible; original collapse control stays at top | B05 long-scrolled baseline supplied; target bottom placement remains future work |
| b05-settled-collapsed-rail-en-light-wide | Stable narrow rail with logo/Open sidebar control, navigation icons, account icon, populated Chat and dock retained | B05 settled rail supplied; previous transition capture superseded for this condition |

These six scenes are EN/light at 1440×800, using synthetic persisted Session data rendered by real production components over real HTTP/Remote. They are not recorded/live model responses and do not establish streaming, long-content, tool cards, all dock tabs, dark/narrow/RU equivalents, touch/focus lifecycle or platform acceptance. The console record contains no page errors or warnings. The six-scene cohort is internally comparable; its `43b48bc` badge differs from the initial manual cohort's `d1d3a34-dirty` badge, so comparison across cohorts requires a fresh matched build.

## Required scene matrix and missing results

| Scene | Coverage / baseline state | Existing reproduction owner | Required completion |
| -- | -- | -- | -- |
| B01 Empty home / exact branding | Actual EN light/dark wide and RU light/dark narrow captures | Default isolated supported Web profile | Wider RU and narrow EN are optional equivalents only where justified; inspect target labels after implementation |
| B02 Populated Conversation, Chat/Trajectory, Session header, right dock | Supplied and inspected in required-capture cohort | Temporary `pajamas-p01-baseline.e2e.ts`, current-format synthetic seed via `seedSession` | Named baseline complete; streaming, complex history and dock tab variants remain implementation-stage scope |
| B03 Settings page baseline vs nested operations | Current dialog General/Models, nested method chooser and settled Built-in inventory supplied | `settings-chrome.e2e.ts`, `models-settings.e2e.ts`, `provider-authorization.e2e.ts`, temporary capture | Named baseline complete; draft navigation and confirmation variants remain implementation-stage scope; future Settings page is target |
| B04 Plugins management / Discover | Default management page captured | `plugin-manager.e2e.ts`, `plugin-market-toolbar.e2e.ts`; market requires explicit optional bundle | Discover and install/error/access states not captured |
| B05 Long sidebar, collapsed rail and touch drawer | RU drawer plus inspected 24-Session scrolled list and settled rail supplied | Temporary capture uses current-format synthetic seeds; `sidebar-scrollbar.e2e.ts` supplies the existing overflow mechanism | Named baseline complete; touch, keyboard and focus-return acceptance remain implementation-stage scope |
| B06 Global header extensions | Future registration point; no target UI yet | Coordinator-owned future SlotMap/overlay and ALK-79 synthetic checks | Ordered mount/unmount/overflow, avatar across pages and native captions after shell implementation; absence now is not runtime defect |
| B07 Fonts / early boot / Desktop | Current Web body/font-face observation only | `preview-boot.e2e.ts`, `settings-appearance.e2e.ts`, `apps/desktop/src/client/WelcomePage.tsx` | Real GitLab faces/glyph/offline/preference and Desktop startup checks in implementation stages |
| B08 Interaction/tool/composer / streaming/errors | Not captured beyond empty disabled composer | Existing owner tests and recorded cases under `apps/web/tests` / `snapshots/web` | Queue, send/stop, approval/question/plan, tool views, feedback, jobs/team/goal/schedule and long transcript require explicit future scenes |
| B09 Optional/experimental / external content | Disabled experimental catalog entries only | Explicit bundle composition and owners in classification | No capability was enabled; each explicit composition needs its own scoped runtime evidence |

## Coordinator check requests

These commands are proposals derived from existing scripts and source tests; this worker did not execute them. Run sequentially through the shared queue after the coordinator's required build state is ready. They boot test-owned scaffolds and are alternatives to importing their seed logic into the one baseline runtime, not commands for this worker to start additional servers.

```powershell
$env:ALAKAI_SNAPSHOT = 'replay'
pnpm run test:web:built -- apps/web/tests/seeded-history.e2e.ts
pnpm run test:web:built -- apps/web/tests/sidebar-right.e2e.ts
pnpm run test:web:built -- apps/web/tests/sidebar-scrollbar.e2e.ts apps/web/tests/sidebar-title-hover-scroll.e2e.ts apps/web/tests/sidebar-drawer.e2e.ts
```

`seeded-history.e2e.ts` declares cold seeding through the real persistence API using `snapshots/web/seeded-history/session.v3.jsonl`, but the first coordinator capture attempt established that this historical fixture is currently incompatible with seed system-message source validation. Those historical fixture commands are not verified working reproduction. The completed temporary capture instead constructs a minimal current-format synthetic seed using `SESSION_FORMAT_VERSION`, `createUserMessage` and `createMessage`, then calls the existing `seedSession` helper; committed fixtures remain unchanged. Other available helpers are `parseSeedFixture`, `realizeSeedFixture` and `renderSeedFixture` in `apps/web/tests/scaffold.ts`. `sidebar-right.e2e.ts` declares direct synthetic Session append and `notes.txt`; `sidebar-scrollbar.e2e.ts` supplies the 24-row overflow pattern. Their broader tests were not run by this worker. Do not edit durable Session files by hand.

Existing screenshot output in `sidebar-right.e2e.ts` is `.artifacts/screenshots/0907-sidebar-rules`, not this inventory directory. If reused for P01, the coordinator must explicitly route/copy accepted evidence and record scene metadata. Passing these tests alone does not supply missing P01 screenshots or visual acceptance.
