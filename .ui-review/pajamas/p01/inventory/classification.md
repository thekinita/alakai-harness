# UI coverage classification

Classification has independent axes: rendering role, product maturity, delivery/reachability and evidence. A default-off feature can be experimental; an infrastructure package can contribute a settings row. The source ledger is authoritative for which registration calls were found, while runtime visibility remains unverified outside the named scenes.

| Class | Owners / examples | Coverage obligation |
| -- | -- | -- |
| Visible product registrations | All nonexperimental production owners in `registrations.md`, including locale/theme settings rows and file/context adapters | Preserve every keyed/single/list/factory contribution, ordering, access gating and disposal. Shared slot declarations are not additional visible entries |
| Infrastructure / renderless services | `ui-slots`, `ui-renderer`, `ui-store`/store, resources, modules, remote transport, keyboard/shortcuts services, file-upload and HMR | Do not redesign registries/protocols. Include their actual owned boot, connection/error/retry and failure containment UI where present; “infrastructure” does not exempt rendered failures |
| Shared visual infrastructure | `ui-theme`, `ui-primitives`, `ui-dockkit`, Web boot/kernel | Theme/primitives and dock geometry are migration owners despite no feature-page registration of their own. Theme additionally has two General-settings slot registrations |
| Product contributions outside client | `extensions/ui-cordis`, `session/message-quotes`, `session-query/session-log-export` | Source ledger includes their five/two/three production slot call sites and their non-slot text/context-menu contributions |
| Desktop-owned visible UI | `apps/desktop/src/client/WelcomePage.tsx`; renderer welcome, policy-login-loading, update-dialog, mandatory-update HTML/CSS; fatal recovery and native window/control owners | Separate runtime scenes for Welcome/login, progress/update/error/retry and recovery; browser screenshots do not establish Desktop acceptance |
| External content | External browser pages, user HTML/documents, PDF/Office body, terminal ANSI, source code/diff and images | Preserve original content semantics; Alakaʻi tab headers, toolbar/navigation, loading/error, conversion prompts, resize and focus controls remain in scope |
| OS-owned content | Native directory/file picker, system prompts and OS crash/dialog chrome | OS visuals excluded; Alakaʻi adapter launch/cancel/error feedback and surrounding focus remain in scope |
| Preview/test-only | `registrations.json.testOnly`, test harness assemblies, preview boot, fixture overlays and component examples | Separate from shipped product. A production-component fixture supplies partial evidence only; a product Preview Notice is real product UI and is not test-only |
| Optional delivery | Native/browse picker alternatives; Desktop Browser panel vs explicitly opted-in Web Browser; open-in-app integration; market Discover via default-disabled experimental plugin-market bundle | Capture explicit compositions, identify profile/overlay and dependencies, retain default-off state. Slot-source existence does not prove mounted default Web availability |
| Experimental maturity | Every `packages/experimental` owner in the ledger; additionally `client-ui-plugin-recommendations` and `client-ui-creation-recommendations` action-card body providers in the non-slot ledger | Preserve experimental labels and install/activation policy. Cover explicit composition without enabling real microphone/computer/network capabilities merely for styling |

## Experimental coverage roster

The ledger includes action cards, Claude Code mods, reasoning translation, Forge/worktrees/PRs, stats, voice input, CUA, inspector, Liveshare and Session inspector. Recommendations and creation cards register bodies through `actionCards`, not their own slot registrations. Runtime demonstrations are still missing for all these owners; the Plugins page screenshot only establishes that experimental entries are offered disabled in this isolated profile.

## Conditional product cases

Account control depends on `account/watch`; its account Settings section is registered only for credential-stored state. Models onboarding differs between Web and Desktop. Built-in configuration pages depend on their namespaces being served. Session header actions/jobs/team/lineage and right tabs require corresponding Session/projection/remote state. These source conditions must be represented in later scene coverage; “no visible item” in an empty profile is not proof of removal or pass.

## Remaining registration reconciliation

The scanner preserves registration call sites, not all possible values emitted by loops such as icon maps or runtime Session views. The coordinator must compare mounted registrations and expected visible owners in each explicit composition. Registration names in source and successful screenshots of a few default pages cannot prove that no visible registration is lost across all optional/experimental profiles.
