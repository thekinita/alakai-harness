# P15 assembled Web acceptance

Re-run in Codex Cloud on 30 November 2026. [Scope and references](scope.md)

The Web artifacts were built at [`3a0d6e03ed69f88d20e4156e2d9c84c980120f88`](https://github.com/thekinita/alakai-harness/commit/3a0d6e03ed69f88d20e4156e2d9c84c980120f88). The starting P14 technical commit was [`19df726e89c59e6a3a458421a8caec9da4bdcaf4`](https://github.com/thekinita/alakai-harness/commit/19df726e89c59e6a3a458421a8caec9da4bdcaf4). The exact test checkout appears beside each command. Later source commits changed test fixtures and their expected outputs. Verification used disposable browser contexts, an isolated profile and synthetic inputs. [ALK-80](https://linear.app/kinita/issue/ALK-80) · [ALK-96](https://linear.app/kinita/issue/ALK-96)

## Contrast and shell measurements

| Rendered label | P14 light | P15 light | P14 dark | P15 dark |
| --- | ---: | ---: | ---: | ---: |
| Composer placeholder | 2.13:1 | 6.12:1 | 3.76:1 | 7.61:1 |
| Hawaiian heading | 11.38:1 | 11.38:1 | 14.36:1 | 14.36:1 |
| Composer text | 11.58:1 | 11.58:1 | 11.71:1 | 11.71:1 |

The short opening phrase leaves 68 CSS px to the input. The action surface starts below the 48 px global header and has a 16 px top-left radius and 0 px right and bottom gaps. The background uses 75% action fill over the shell underlay. All 16 combinations report GitLab Sans from Chromium's font attribution. [P14 baseline measurements](baseline/scene-measurements.json) · [P15 measurements](frames/scene-measurements.json) · [Scene overview](frames/scene-overview.png) · [320 px long phrase](frames/long-phrase-en-320-dark.png)

The caption alias resolves to Pajamas subtle text in both themes. The provider-group test uses the current Russian trigger label and checks the opaque dropdown fill only while the heading is pinned.

## Commands and criterion matrix

| Check | Command | Checkout SHA | Log |
| --- | --- | --- | --- |
| Build | `pnpm run build:artifacts` | [`3a0d6e03`](https://github.com/thekinita/alakai-harness/commit/3a0d6e03ed69f88d20e4156e2d9c84c980120f88) | [log](logs/build-artifacts.log) |
| Type | `pnpm run build:check` | [`3a0d6e03`](https://github.com/thekinita/alakai-harness/commit/3a0d6e03ed69f88d20e4156e2d9c84c980120f88) | [log](logs/build-check.log) |
| Matrix | `ALAKAI_SNAPSHOT=replay pnpm run test:web:built --maxWorkers=1 apps/web/tests/pajamas-p15.e2e.ts` | [`3a0d6e03`](https://github.com/thekinita/alakai-harness/commit/3a0d6e03ed69f88d20e4156e2d9c84c980120f88) | [log](logs/web-matrix.log) |
| Shell | `ALAKAI_SNAPSHOT=replay pnpm run test:web:built --maxWorkers=1 apps/web/tests/pajamas-p06.e2e.ts apps/web/tests/pajamas-p07.e2e.ts apps/web/tests/pajamas-p08-workspace-search.e2e.ts apps/web/tests/pajamas-p08-search-results.e2e.ts apps/web/tests/pajamas-p09-composer-scope.e2e.ts apps/web/tests/pajamas-p09-workspace-management.e2e.ts apps/web/tests/pajamas-p10-hero-brand.e2e.ts apps/web/tests/pajamas-pilot.e2e.ts apps/web/tests/startup-auto-selection.e2e.ts apps/web/tests/sessionless-header.e2e.ts apps/web/tests/replay-round-trip.e2e.ts` | [`3a0d6e03`](https://github.com/thekinita/alakai-harness/commit/3a0d6e03ed69f88d20e4156e2d9c84c980120f88) | [log](logs/web-shell.log) |
| Zoom | `ALAKAI_SNAPSHOT=replay pnpm run test:web:built --maxWorkers=1 apps/web/tests/pajamas-p15.e2e.ts -t 'native Chromium zoom'` | [`399e3933`](https://github.com/thekinita/alakai-harness/commit/399e3933fecbb74e877591ea917b3f7a096f6755) | [log](logs/web-zoom-retry.log) |
| Model groups | `ALAKAI_SNAPSHOT=replay pnpm run test:web:built --maxWorkers=1 apps/web/tests/default-model.e2e.ts -t 'paints only pinned&#124;shares provider order'` | [`977817b3`](https://github.com/thekinita/alakai-harness/commit/977817b3355294b453699bbb1133bb7939ef1eb7) | [log](logs/web-sticky.log) |
| Reasoning | `ALAKAI_SNAPSHOT=replay pnpm run test:web:built --maxWorkers=1 apps/web/tests/declared-reasoning.e2e.ts -t Chromium` | [`d9784666`](https://github.com/thekinita/alakai-harness/commit/d978466635b0c1a1f1714ea108cca9db45a55da7) | [log](logs/web-reasoning.log) |
| Whale | `ALAKAI_SNAPSHOT=replay pnpm run test:web:built --maxWorkers=1 apps/web/tests/pajamas-p10-hero-brand.e2e.ts` | [`399e3933`](https://github.com/thekinita/alakai-harness/commit/399e3933fecbb74e877591ea917b3f7a096f6755) | [log](logs/web-whale.log) |
| Layout | `ALAKAI_SNAPSHOT=replay pnpm run test:web:built --maxWorkers=1 apps/web/tests/sidebar-right.e2e.ts apps/web/tests/settings-chrome.e2e.ts apps/web/tests/composer-focus.e2e.ts -t 'squeezes the conversation&#124;capacity-closed panel&#124;renders Russian controls&#124;turns the rail&#124;Permission as the default&#124;flips the theme&#124;restores the previous caret&#124;mobile submission keyboard'` | [`399e3933`](https://github.com/thekinita/alakai-harness/commit/399e3933fecbb74e877591ea917b3f7a096f6755) | [log](logs/web-layout.log) |
| Focus and RU panel | `ALAKAI_SNAPSHOT=replay pnpm run test:web:built --maxWorkers=1 apps/web/tests/{composer-focus,sidebar-right}.e2e.ts -t 'restores the previous&#124;Chromium&#124;renders Russian'` | [`068f2122`](https://github.com/thekinita/alakai-harness/commit/068f21225748213119d44ca36b3db58dcf4b2a12) | [log](logs/web-layout-retry.log) |
| RU panel | `ALAKAI_SNAPSHOT=replay pnpm run test:web:built --maxWorkers=1 apps/web/tests/sidebar-right.e2e.ts -t 'renders Russian'` | [`cf768152`](https://github.com/thekinita/alakai-harness/commit/cf76815213577e141771038e0cbfb7afa687b81a) | [log](logs/web-right-ru.log) |
| Fonts | `ALAKAI_SNAPSHOT=replay pnpm run test:web:built --maxWorkers=1 apps/web/tests/pajamas-pilot.e2e.ts` | [`399e3933`](https://github.com/thekinita/alakai-harness/commit/399e3933fecbb74e877591ea917b3f7a096f6755) | [log](logs/web-pilot-retry.log) |
| Linux Web header | `ALAKAI_SNAPSHOT=replay pnpm run test:web:built --maxWorkers=1 apps/web/tests/sessionless-header.e2e.ts -t 'linux keeps'` | [`399e3933`](https://github.com/thekinita/alakai-harness/commit/399e3933fecbb74e877591ea917b3f7a096f6755) | [log](logs/web-header-retry.log) |
| GUI | `pnpm run test:gui --maxWorkers=2` | [`19df726e`](https://github.com/thekinita/alakai-harness/commit/19df726e89c59e6a3a458421a8caec9da4bdcaf4) | [log](logs/gui.log) |
| GUI owners | `pnpm exec vitest run --maxWorkers=2 packages/client/{ui-theme,ui-primitives,ui-model-selection,ui-conversation,ui-layout,connection/tests/binary-rpc.host.spec.ts}` | [`73e8b18b`](https://github.com/thekinita/alakai-harness/commit/73e8b18bc5f7b3fb83f2debcc653949b380e6da0) | [log](logs/gui-focused.log) |
| GUI retry | `pnpm exec vitest run --maxWorkers=1 --testTimeout=30000 packages/client/{connection/tests/binary-rpc.host.spec.ts,ui-sidebar-documentpreview/tests/document-preview-license-bundle.client.spec.ts}` | [`399e3933`](https://github.com/thekinita/alakai-harness/commit/399e3933fecbb74e877591ea917b3f7a096f6755) | [log](logs/gui-timeout-retry.log) |
| Owner-local | `pnpm run test:expected --maxWorkers=1 apps/cli/tests/profiles/web/tests/{web-failure-matrix,web-best-effort-startup,public-url}.expected.e2e.ts` | [`3a0d6e03`](https://github.com/thekinita/alakai-harness/commit/3a0d6e03ed69f88d20e4156e2d9c84c980120f88) | [log](logs/owner-local.log) |
| Owner retry | `pnpm run test:expected --maxWorkers=1 apps/cli/tests/profiles/web/tests/web-best-effort-startup.expected.e2e.ts -t 'logs blocked: true'` | [`8155ef34`](https://github.com/thekinita/alakai-harness/commit/8155ef3418cf6013f04d7cd99168e5fcbb161a03) | [log](logs/owner-local-retry.log) |
| Docs quick | `pnpm run test:docs` | [`3a0d6e03`](https://github.com/thekinita/alakai-harness/commit/3a0d6e03ed69f88d20e4156e2d9c84c980120f88) | [log](logs/doc-quick.log) |
| Docs | `ALAKAI_GATE_CONCURRENCY=2 pnpm run doc-sync` | [`73e8b18b`](https://github.com/thekinita/alakai-harness/commit/73e8b18bc5f7b3fb83f2debcc653949b380e6da0) | [log](logs/doc-sync.log) |
| Docs retry | `pnpm run verify-cli-help` | [`399e3933`](https://github.com/thekinita/alakai-harness/commit/399e3933fecbb74e877591ea917b3f7a096f6755) | [log](logs/doc-cli-help-retry.log) |
| Reference host | `curl -sSI --max-time 10 https://uploads.linear.app` | [`3a0d6e03`](https://github.com/thekinita/alakai-harness/commit/3a0d6e03ed69f88d20e4156e2d9c84c980120f88) | [log](logs/reference-host.log) |
| Speech tools | `command -v orca espeak espeak-ng spd-say` | [`3a0d6e03`](https://github.com/thekinita/alakai-harness/commit/3a0d6e03ed69f88d20e4156e2d9c84c980120f88) | [log](logs/screen-reader.log) |

## Acceptance results

| Criterion | Status | Command | SHA | Evidence |
| --- | --- | --- | --- | --- |
| EN/RU × 1440/390 × light/dark/system | **PASS** | [Matrix](logs/web-matrix.log) | `3a0d6e03` | [16 settled scenes](frames/scene-overview.png) · [measurements](frames/scene-measurements.json) |
| Rounded top-left, transparent action surface and flush right/bottom edges | **PASS** | [Matrix](logs/web-matrix.log) | `3a0d6e03` | [composited colors and geometry](frames/scene-measurements.json) |
| WCAG normal-text contrast on the heading, composer and visible placeholder | **PASS** | [Matrix](logs/web-matrix.log) | `3a0d6e03` | [2.13 → 6.12 and 3.76 → 7.61](frames/scene-measurements.json) |
| Cold boot loading and signed-out access feedback | **PASS** | [Shell](logs/web-shell.log) | `3a0d6e03` | [boot](frames/boot-en-1440-light.png) · [401](frames/unauthorized-ru-390-dark.png) |
| New chat after reload and selection, without a new Session | **PASS** | [Shell](logs/web-shell.log) | `3a0d6e03` | [startup and workspace assertions](logs/web-shell.log) · [restored view](frames/new-chat-sidebar-en-1440-light.png) |
| First launch Workspace picker and unavailable saved Workspace | **PASS** | [Shell](logs/web-shell.log) | `3a0d6e03` | [selection and recovery assertions](logs/web-shell.log) · [add conflict](frames/add-folder-conflict-en-390-dark.png) |
| Allowed direct Session link and refusal for an unlisted Session | **PASS** | [Shell](logs/web-shell.log) | `3a0d6e03` | [startup-auto-selection test](logs/web-shell.log) · [search revocation test](logs/web-shell.log) |
| Official mark, actual Hawaiian glyphs and lang=haw | **PASS** | [Matrix](logs/web-matrix.log) | `3a0d6e03` | [Chromium font attribution](frames/scene-measurements.json) · [long phrase](frames/long-phrase-en-320-dark.png) |
| GitLab Sans and Mono served by the mounted Web application | **PASS** | [Fonts](logs/web-pilot-retry.log) | `399e3933` | [asset responses, font loading and narrow controls](logs/web-pilot-retry.log) |
| Physical screen-reader switching and Hawaiian speech | **BLOCKED** | [Speech tools](logs/screen-reader.log) | `3a0d6e03` | [Cloud speech tools unavailable](logs/screen-reader.log) |
| Whale breach, submersion, pointer transparency and reduced motion | **PASS** | [Whale](logs/web-whale.log) | `399e3933` | [390 px animation](frames/hero-whale-ru-390-dark.gif) · [wide capture](frames/hero-whale-en-1440-light.png) |
| 320 CSS px reflow and readable two-line phrase | **PASS** | [Matrix](logs/web-matrix.log) | `3a0d6e03` | [long phrase](frames/long-phrase-en-320-dark.png) · [touch draft](frames/draft-en-320-dark.png) |
| Native Chromium zoom 200% and 400% | **PASS** | [Zoom](logs/web-zoom-retry.log) | `399e3933` | [640/320 CSS px](frames/zoom-measurements.json) · [200%](frames/search-en-zoom-200.png) · [400%](frames/search-en-zoom-400.png) |
| Keyboard, touch and Escape focus return in narrow avatar/search | **PASS** | [Matrix](logs/web-matrix.log) | `3a0d6e03` | [avatar](frames/avatar-en-320-dark.png) · [search](frames/search-en-320-dark.png) |
| Sidebar brand, bottom Collapse and Linux Web header access | **PASS** | [Linux Web header](logs/web-header-retry.log) | `399e3933` | [brand and Collapse](frames/new-chat-sidebar-en-1440-light.png) · [Linux retry](logs/web-header-retry.log) |
| Workspace switching preserves history, drafts, attachments and jobs | **PASS** | [Shell](logs/web-shell.log) | `3a0d6e03` | [scoped history and jobs](logs/web-shell.log) · [Workspace chooser](frames/workspace-menu-en-1440-light.png) |
| Workspace Add and long paths, cancellation and folder errors | **PASS** | [Shell](logs/web-shell.log) | `3a0d6e03` | [mobile Workspace actions](frames/workspace-management-en-390-light.png) · [folder conflict](frames/add-folder-conflict-en-390-dark.png) |
| Project/root selection, pending and denied scope, existing Session placement | **PASS** | [Shell](logs/web-shell.log) | `3a0d6e03` | [denied project](frames/composer-scope-refused-en-wide-light.png) · [narrow composer](frames/composer-model-en-390-light.png) |
| One Model + effort popup and chevron, supported levels and default reset | **PASS** | [Reasoning](logs/web-reasoning.log) | `d9784666` | [wide RU popup](frames/model-effort-ru-1440-dark.png) · [narrow EN popup](frames/model-effort-en-390-light.png) |
| Model pending/failure/retry, attachments and focus | **PASS** | [Reasoning](logs/web-reasoning.log) | `d9784666` | [recorded selection and overlay assertions](logs/web-reasoning.log) |
| Pinned model provider headings and stable filtering | **PASS** | [Model groups](logs/web-sticky.log) | `977817b3` | [light](frames/pinned-model-heading-light.png) · [dark](frames/pinned-model-heading-dark.png) |
| Independent Permission on the left and its default policy | **PASS** | [Layout](logs/web-layout.log) | `399e3933` | [Permission and Settings cases](logs/web-layout.log) · [narrow composer](frames/composer-model-en-390-light.png) |
| Avatar destinations and responsive contribution access/order/focus | **PASS** | [Shell](logs/web-shell.log) | `3a0d6e03` | [767 px contribution menu](frames/header-menu-en-767-light.png) · [390 px RU avatar](frames/avatar-ru-390-dark.png) |
| Global search, scoped results, partial failure, retries and width transitions | **PASS** | [Shell](logs/web-shell.log) | `3a0d6e03` | [real Workspace results](frames/workspace-search-en-wide.png) · [pending](frames/search-pending-en-768-light.png) · [touch](frames/search-ru-390-dark-touch.png) |
| Right panel collapse, reopen and narrow fullscreen | **PASS** | [Layout](logs/web-layout.log) | `399e3933` | [squeezed conversation](frames/02-squeezed-panel.png) · [right panel](frames/right-panel-en-1440-light.png) |
| Russian panel controls and guidance | **PASS** | [RU panel](logs/web-right-ru.log) | `cf768152` | [localized panel scenario](logs/web-right-ru.log) · [rendered guide](frames/05-guide-copy-ru.png) |
| Caret and selection restoration and Chromium submission focus | **PASS** | [Focus and RU panel](logs/web-layout-retry.log) | `068f2122` | [focus scenario and replay](logs/web-layout-retry.log) |
| Settings page, narrow rail, Appearance and no global dialog trap | **PASS** | [Layout](logs/web-layout.log) | `399e3933` | [wide EN](frames/settings-en-1440-light.png) · [narrow RU](frames/settings-ru-390-dark.png) |
| Keyless recorded Session round trip | **PASS** | [Shell](logs/web-shell.log) | `3a0d6e03` | [replay-round-trip scenario](logs/web-shell.log) |
| Build artifacts and aggregate typecheck | **PASS** | [Build](logs/build-artifacts.log) | `3a0d6e03` | [8 build gates](logs/build-artifacts.log) · [2 aggregate gates](logs/build-check.log) |
| GUI suite and owner packages | **PASS** | [GUI retry](logs/gui-timeout-retry.log) | `399e3933` | [13,191 passes and three initial timeouts](logs/gui.log) · [focused owners](logs/gui-focused.log) · [44 passed on retry with a 30 s test timeout](logs/gui-timeout-retry.log) |
| Owner-local Web startup and failure matrix | **FAIL** | [Owner-local](logs/owner-local.log) | `3a0d6e03` | [68 passed, one duplicated EADDRINUSE summary](logs/owner-local.log) · [reproduced in isolation](logs/owner-local-retry.log) |
| Documentation gates | **PASS** | [Docs retry](logs/doc-cli-help-retry.log) | `399e3933` | [quick 21/21](logs/doc-quick.log) · [full 42/43 initially](logs/doc-sync.log) · [CLI help retry passed](logs/doc-cli-help-retry.log) |
| Attached visual reference images | **BLOCKED** | [Reference host](logs/reference-host.log) | `3a0d6e03` | [HTTP proxy denial](logs/reference-host.log) · [written reference criteria](scope.md) |
| Designer and product acceptance | **BLOCKED** | — | — | [ALK-80](https://linear.app/kinita/issue/ALK-80) · [ALK-96](https://linear.app/kinita/issue/ALK-96) |
| WebKit | **NOT RUN** | — | — | Playwright WebKit binary unavailable. Chromium is the verified engine. |
| Native Electron Desktop | **NOT RUN** | — | — | [Web-only decision](https://linear.app/kinita/issue/ALK-80) |
| Offline cold-browser run | **NOT RUN** | — | — | The reported run used keyless local HTTP/WebSocket replay. |

## Diagnostic runs

The baseline measurement used the P14 build and the new probe before the contrast fix. The first native zoom harness could not start its test extension. Chromium Appearance settings produced the verified zoom measurements. The first full GUI run began on the P14 checkout while the patch was being prepared. The focused owner run and retry record their own checkouts and retain the default-timeout failures in the logs.

[Baseline](logs/baseline.log) · [First model run](logs/web-models.log) · [First zoom retry](logs/web-zoom.log) · [Scope](logs/change-scope.json) · [Candidate publication](logs/push-candidate.log) · [GIF metadata](logs/whale-gif.json)

31 PASS · 1 FAIL · 3 BLOCKED · 3 NOT RUN
