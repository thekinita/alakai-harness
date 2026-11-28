# Loadable Harness plugin packages

This file is GENERATED from workspace manifests (`scripts/gen-plugin-packages.ts`) and verified fresh by `pnpm run verify-plugin-packages` (part of `doc-sync`); do not edit it by hand.

Every package below exports a Cordis plugin that a bundle patch can name in a Loader row. `Config` marks packages whose row accepts a `config` mapping; query `Config.listConfigs` through `cordis_inspect_query` (filter by `name`, then query the `entry` id) for the mounted schema. Packages under `experimental` are pre-stable.

## acp

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-acp` | yes | Automation-only Agent Client Protocol server for driving Alakaʻi Harness agents over JSON-RPC stdio |

## api

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-api-account-controller` | no | Expose safe account operations over authenticated Remote |
| `@alakai-harness/alakai-api-gateway` | yes | Typert Remote Host dispatcher and Client API endpoint |
| `@alakai-harness/alakai-api-job-controller` | yes | Job Remote observation stream and the reference-counted client job-output service |
| `@alakai-harness/alakai-api-remote-access` | no | Method-level Remote access control for non-owner Peers and the per-Peer access snapshot |
| `@alakai-harness/alakai-api-remotes` | no | Remote BFF assembly for application-selected Host capabilities |
| `@alakai-harness/alakai-api-session-controller` | yes | Session Remote commands, cold reads, and live control transport |
| `@alakai-harness/alakai-api-settings-controller` | yes | Remote owner for the configuration surfaces over the settings-domain seams |
| `@alakai-harness/alakai-api-terminal-controller` | yes | Session-owned interactive terminals with shell discovery, screen recovery and typed Remote control |
| `@alakai-harness/alakai-api-workspace-controller` | yes | Workspace Remote commands and reconnect-safe state transport |
| `@alakai-harness/alakai-api-workspace-files` | yes | Workspace file service and Client resource provider: bounded reads, directory listing, and live metadata over the workspaceFiles Remote namespace |

## attachment

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-attachment-local` | yes | Private content-addressed ALAKAI_HOME attachment storage |

## boot

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-config-editor` | no | Persist plugin configuration through profile patches and Loader reconciliation |
| `@alakai-harness/alakai-hmr` | yes | Coordinated module and profile configuration hot reload |
| `@alakai-harness/alakai-plugin-manager` | yes | Current-profile plugin and bundle management shared by alakai CLI, Web and agent tools |
| `@alakai-harness/alakai-plugin-market` | yes | Configured plugin market indexes for the Web Discover page and the plugin_market agent tool |

## browser-use

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-browser-use` | no | Exclusive named browser-use provider registration |

## bundle

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-acp-app` | no | The alakai ACP profile bundle: automation-only JSON-RPC stdio and process lifecycle over alakai-base |
| `@alakai-harness/alakai-headless` | yes | The alakai one-shot bundle: a direct core Agent/Session runner over alakai-base with no Host, HTTP, or browser layer |
| `@alakai-harness/alakai-sdk-app` | yes | The alakai SDK profile bundle: stdio JSON-RPC serving and process lifecycle over alakai-base |
| `@alakai-harness/alakai-web-app` | yes | The alakai browser-surface bundle: the web patch layer over alakai-base plus the runtime glue plugin (frontend dist serving, bash runtime variables, URL line) |

## client

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-client-connection` | yes | Authenticated RPC transport and generation lifecycle |
| `@alakai-harness/alakai-client-file-upload` | no | Agent-scoped browser file upload, streaming intake, and staged receipt service |
| `@alakai-harness/alakai-client-hmr` | yes | Web client graph synchronization and rebuilt-bundle reload transport |
| `@alakai-harness/alakai-client-locale` | no | Locale plugin: Host-backed preference, extensible language catalog, browser fallback, and typed built-in dictionaries |
| `@alakai-harness/alakai-client-modules` | no | Client module system, dual-face: node half composes the __ALAKAI_BOOT__ entry graph (incremental alakai.client scan, bundle route, index tap, webPlugins service); browser half is the lazy-CJS module table the vendored cordis Loader consumes as its internal seam |
| `@alakai-harness/alakai-client-product-analytics` | yes | Desktop product event collection and authenticated Host reporting |
| `@alakai-harness/alakai-client-resources` | no | Unified client resource model: protocol-registered providers turn URL addresses into live values, consumed through the useResource global standard hook |
| `@alakai-harness/alakai-client-shortcuts` | yes | Application keyboard command registry and physical-key routing |
| `@alakai-harness/alakai-client-ui-agent-preset` | no | Agent-preset surfaces: the default for later sessions, this session's seat, and the composition editor |
| `@alakai-harness/alakai-client-ui-agent-team` | no | Web shared task board for a subagent tree |
| `@alakai-harness/alakai-client-ui-approval` | no | Approval composer takeover over the scoped Remote Event waterfall |
| `@alakai-harness/alakai-client-ui-attachment` | no | Dynamic attachment presentation plugin for conversation input, message-image, and trajectory image slots |
| `@alakai-harness/alakai-client-ui-brand-official` | no | Official Alakaʻi Harness brand artwork and click-triggered home background |
| `@alakai-harness/alakai-client-ui-chat` | no | Chat Conversation target, node definitions, renderers, and details surface |
| `@alakai-harness/alakai-client-ui-commands` | no | Client command surface: global directory cache, '/' source, three command UI kinds, popupSelect registry |
| `@alakai-harness/alakai-client-ui-context-menu` | no | Typed, plugin-extensible context menus with captured targets and shared Web presentation |
| `@alakai-harness/alakai-client-ui-conversation` | no | Target-neutral Conversation assembly, shell, composer, queue, and view navigation |
| `@alakai-harness/alakai-client-ui-deliverables` | no | Changed-files card with per-file comparison tabs, delivery cards, and clickable final-response file references for Web |
| `@alakai-harness/alakai-client-ui-directory-picker-browse` | no | In-app directory browsing surface: the workspace directory-flow owner rendering the host's listing and creation primitives |
| `@alakai-harness/alakai-client-ui-directory-picker-native` | no | Native directory-picker surface: the renderless workspace directory-flow occupant driving the local Desktop or Host OS chooser |
| `@alakai-harness/alakai-client-ui-entry-customization` | no | Customize plugin entries in the left sidebar, conversation views, and right sidebar, and quickly create new plugins. |
| `@alakai-harness/alakai-client-ui-file-actions` | no | Original-file saving and image clipboard actions for Web and Desktop |
| `@alakai-harness/alakai-client-ui-file-drag` | no | Application-owned file drag transfers and localized failure feedback |
| `@alakai-harness/alakai-client-ui-goal` | no | Session goal surface: GoalBar docked above the composer, read from the goal session projection |
| `@alakai-harness/alakai-client-ui-input-trigger` | no | Input trigger pipeline: '/' and '@' detection, candidate menu, pick routing to registered sources |
| `@alakai-harness/alakai-client-ui-jobs` | no | Session-header background-job list with on-demand streaming record panels |
| `@alakai-harness/alakai-client-ui-layout` | no | Shell plugin: three-column AppFrame with drag handles, ctx.layout viewing-state service (navigation + panels) |
| `@alakai-harness/alakai-client-ui-message-feedback` | no | The Web feedback surface: per-message Like/Dislike in the assistant-message action strip and the feedback dialog behind both ratings and /feedback, backed by the messageFeedback and sessionFeedback Host Remotes |
| `@alakai-harness/alakai-client-ui-model-selection` | no | Model selection over the shared model catalog, Session projection, and session.selectModel |
| `@alakai-harness/alakai-client-ui-open-in-app` | no | Session application submenus and native opening controls for directories and previewed files |
| `@alakai-harness/alakai-client-ui-permission-presets` | no | Permission surfaces: a new-session default in General settings and a current-session /permission popup over the permissions projection |
| `@alakai-harness/alakai-client-ui-plan` | no | Plan mode controls, persistent transcript plan cards, and sidebar Markdown previews |
| `@alakai-harness/alakai-client-ui-plugin-manager` | yes | Plugin management for the alakai web client: the sidebar Plugins panel installs, enables, disables, retries, and composes installed plugin packages |
| `@alakai-harness/alakai-client-ui-plugin-market` | no | Discover tab of the alakai web Plugins page: browse configured plugin market indexes and install their bundles |
| `@alakai-harness/alakai-client-ui-reference` | no | Unified Web @file and @session reference source |
| `@alakai-harness/alakai-client-ui-renderer` | no | Browser UI renderer: React slot bindings, ctx.uiRenderer, and the assembled application root |
| `@alakai-harness/alakai-client-ui-schedule` | no | Host task management page and Session reminder catalog |
| `@alakai-harness/alakai-client-ui-search` | yes | Workspace-scoped search in the Web application header |
| `@alakai-harness/alakai-client-ui-secret-mask` | no | Web display masking for recognized credentials in sent user text |
| `@alakai-harness/alakai-client-ui-session` | no | Session Controller adapter for React and session-scoped slots |
| `@alakai-harness/alakai-client-ui-settings` | no | Settings domain base plugin: shared configuration forms and the canonical settings slot-type contract |
| `@alakai-harness/alakai-client-ui-settings-account` | yes | Manage DeepSeek login and open Platform billing pages |
| `@alakai-harness/alakai-client-ui-settings-agent-loop` | no | Settings page of the agent loop on the alakai web client's Plugins page: the parallel tool-call cap of the agent-loop namespace |
| `@alakai-harness/alakai-client-ui-settings-general` | no | Settings ownerless-copy and product onboarding plugin: the General section, shell trigger/header chrome content, settings dictionaries, and the versioned welcome notice |
| `@alakai-harness/alakai-client-ui-settings-models` | yes | Models settings and shared product-onboarding dialogs over existing settings and credential joins |
| `@alakai-harness/alakai-client-ui-settings-plugin-inventory` | no | Read-only Cordis Loader inventory tab in Web Plugins settings |
| `@alakai-harness/alakai-client-ui-settings-plugins` | no | Built-in plugins settings section for the alakai web client: the Settings navigation entry and the tab chrome feature-owned tabs register into |
| `@alakai-harness/alakai-client-ui-settings-session-log` | no | General settings control for Session-log upload with DeepSeek API requests |
| `@alakai-harness/alakai-client-ui-settings-shell` | no | Settings page of the shell executor on the alakai web client's Plugins page: the command timeout and the per-stream output cap of the shell namespace |
| `@alakai-harness/alakai-client-ui-settings-subagent` | no | Settings page of Subagent delegation on the alakai web client's Plugins page: recursion depth, parallel capacity, and the models agents may choose for subagents |
| `@alakai-harness/alakai-client-ui-settings-web-search` | no | Settings page for web search and fetch on the alakai web client's Plugins page: the Search and Fetch provider menus, the DeepSeek Search API result count, and legacy Messages search settings |
| `@alakai-harness/alakai-client-ui-shortcuts` | no | Keyboard shortcut reference, recording, and local preference editing |
| `@alakai-harness/alakai-client-ui-sidebar` | no | Sidebar plugin: session multi-level tree, search, grouping, state dots |
| `@alakai-harness/alakai-client-ui-sidebar-browser` | no | Sandboxed Web browser tabs for the right Sidebar |
| `@alakai-harness/alakai-client-ui-sidebar-documentpreview` | yes | Extensible Sidebar previews for Office documents, spreadsheets, Markdown, code, images, PDF, HTML, and plain text |
| `@alakai-harness/alakai-client-ui-sidebar-files` | no | The workspace files page and one workspace directory tree per pane beside docked and floating file previews, listed lazily over the workspaceFiles Remote namespace |
| `@alakai-harness/alakai-client-ui-sidebar-right` | no | Right Sidebar: the docking surface's session-bound state, its panel and header expand control, and the navigation service over it |
| `@alakai-harness/alakai-client-ui-sidebar-terminal` | no | Interactive shell tabs for the right Sidebar |
| `@alakai-harness/alakai-client-ui-skill` | no | Web skill references and the dedicated skill tool row |
| `@alakai-harness/alakai-client-ui-subagent` | no | Subagent conversation catalog, continuation routing UI, and '@' reference source |
| `@alakai-harness/alakai-client-ui-theme` | yes | Theme plugin: Host bootstrap for the pre-plugin palette; ThemeRuntime for light/dark/system state and icon replacements; --dsw-* token styles and Appearance settings row |
| `@alakai-harness/alakai-client-ui-tool` | no | Client Tool call-tree renderer and keyed per-tool presentation slot |
| `@alakai-harness/alakai-client-ui-trajectory` | yes | Trajectory event ledger and timing overview with live tool-result inspection |
| `@alakai-harness/alakai-client-ui-user-questions` | no | Web ask_user_question composer takeover and plan-review presentation UI |
| `@alakai-harness/alakai-client-ui-workflow-run` | no | Durable workflow-run Conversation Node and nested member disclosure for alakai web |
| `@alakai-harness/alakai-client-ui-workspace` | no | Workspace picker plugin: one WorkspacePicker registered into the sidebar and empty-state workspace slots |

## compaction

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-command-compact` | no | Human-facing slash command for explicit session compaction |
| `@alakai-harness/alakai-compaction-basic` | yes | Token-meter-driven compaction policy and LLM summarization backend for the Alakaʻi Harness |
| `@alakai-harness/alakai-compaction-image-offload` | no | Durable image offload for image-capable routes: replace over-budget request images with placeholders and retry |
| `@alakai-harness/alakai-compaction-tool-result-pruner` | yes | Replay-safe model-free head/middle/tail pruning for tool-result surface nodes |

## computer-use

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-computer-use` | no | Exclusive named computer-use provider registration |

## context

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-agent-instructions` | yes | Workspace context loader for AGENTS.md/CLAUDE.md instruction files |
| `@alakai-harness/alakai-file-reference-local` | yes | Local-filesystem ctx.fileReferences provider with bounded fuzzy indexes |
| `@alakai-harness/alakai-harness-dev-context` | no | Model context naming the Alakaʻi Harness checkout and Web GUI URL without letting either change the system prompt |
| `@alakai-harness/alakai-session-reference` | yes | Cross-session snapshot references and durable untrusted model context (ctx.sessionReferenceResolver) |
| `@alakai-harness/alakai-time-context` | yes | Durable per-step context with the current time and elapsed time |
| `@alakai-harness/alakai-tmux-context` | yes | Opt-in durable per-step context with this agent's tmux pane and window location |

## core

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-agent` | yes | Agent interface, registry, initiator scope, and event vocabulary for the Alakaʻi Harness |
| `@alakai-harness/alakai-agent-default-model` | yes | Default model selection shared by Agent entry points |
| `@alakai-harness/alakai-agent-loop` | yes | The concrete agent loop plugin for the Alakaʻi Harness |
| `@alakai-harness/alakai-agent-tool-presentation` | yes | Deprecated tool presentation selector; use alakai-tool-executor-native or alakai-tool-executor-ptc directly |
| `@alakai-harness/alakai-session` | no | Event-sourced session store for the Alakaʻi Harness |
| `@alakai-harness/alakai-system-prompt` | yes | System prompt assembly registry for the Alakaʻi Harness |
| `@alakai-harness/alakai-tool-executor-native` | no | Native tool execution plugin |
| `@alakai-harness/alakai-tool-executor-ptc` | yes | PTC program execution, tool bindings, and generated SDK prompts |
| `@alakai-harness/alakai-tools` | no | Tool registry and execution pipeline for the Alakaʻi Harness |

## credentials

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-authorization` | no | Authorization seam (ctx.authorization): plugin-owned flows that obtain a credential through a conversation with the human |
| `@alakai-harness/alakai-credentials-local` | yes | File-backed credentials provider ($ALAKAI_HOME/.env under the live process environment) for the Alakaʻi Harness |
| `@alakai-harness/alakai-deepseek-account-platform` | yes | Authorize DeepSeek accounts through browser PKCE |

## deliverables

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-deliverable-file-references` | no | Shared model guidance for file links and deliverables across Alakaʻi Harness hosts |
| `@alakai-harness/alakai-tool-present` | yes | Explicit workspace file delivery declarations for the Alakaʻi Harness |
| `@alakai-harness/alakai-workspace-changes` | yes | Per-turn workspace file changes recorded from git working-tree snapshots and whole-file captures, with per-file comparisons, for the Alakaʻi Harness |

## document

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-office-to-pdf` | yes | Shared Office-to-PDF conversion with bounded queues and caching |

## experimental

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-action-cards` | yes | Optional action cards below answers: one shared proposal tool, card state, user actions and status notices |
| `@alakai-harness/alakai-client-ui-action-cards` | no | Action cards below completed answers: the shared card frame, kind bodies and the compact tool row |
| `@alakai-harness/alakai-client-ui-creation-recommendations` | no | Body of the personalized page card: location choice, creation progress, Undo and Restore |
| `@alakai-harness/alakai-client-ui-plugin-recommendations` | no | Official plugin card body with catalog text and enabling |
| `@alakai-harness/alakai-creation-recommendations` | no | Create persistent removable interface plugins from explicit conversation needs |
| `@alakai-harness/alakai-cua` | no | Shared Computer Use application objects, authorization, and logged tool execution |
| `@alakai-harness/alakai-experimental-api-speech-to-text` | yes | Authenticated experimental speech transcription for browser clients |
| `@alakai-harness/alakai-experimental-auto-review` | no | Per-tool LLM authorization review for the Alakaʻi Harness Auto permission preset |
| `@alakai-harness/alakai-experimental-browser-use-chrome-devtools-mcp` | yes | Experimental per-Session Chromium browser tools through chrome-devtools-mcp |
| `@alakai-harness/alakai-experimental-browser-use-playwright-mcp` | yes | Experimental per-Session Chromium browser tools through @playwright/mcp |
| `@alakai-harness/alakai-experimental-browser-use-stagehand-native` | yes | Experimental Stagehand browser tools with separately configured native models |
| `@alakai-harness/alakai-experimental-claude-code-mods` | yes | Experimental bridge: load Claude Code mods (hooks modules) and run their hook chains on Alakaʻi Harness extension points |
| `@alakai-harness/alakai-experimental-client-ui-claude-code-mods` | no | Web band above the prompt for Claude Code mods: draws each session's mod tree and sends button presses back to the bridge |
| `@alakai-harness/alakai-experimental-client-ui-cot-translation` | yes | Optional machine translation of expanded reasoning, preserving original Session text |
| `@alakai-harness/alakai-experimental-client-ui-forge` | yes | Sidebar panel for a Session's change requests, with a worktree option for new Sessions and its Host Remote |
| `@alakai-harness/alakai-experimental-client-ui-stats` | no | Per-turn and per-step context, timing, cache, and tool-cost table contributed as an experimental conversation View |
| `@alakai-harness/alakai-experimental-client-ui-voice-input` | no | Record speech and insert editable text into the conversation draft |
| `@alakai-harness/alakai-experimental-computer-use-cua-driver-mcp` | yes | Experimental computer use through an installed Cua Driver MCP executable |
| `@alakai-harness/alakai-experimental-computer-use-cua-driver-native` | no | Experimental computer-use provider embedding the Cua Driver native npm SDK |
| `@alakai-harness/alakai-experimental-cua-macos` | yes | macOS native provider for shared Computer Use application and window objects |
| `@alakai-harness/alakai-experimental-forge` | yes | Provider-neutral change request registry with shared status polling |
| `@alakai-harness/alakai-experimental-forge-github` | yes | GitHub provider for the experimental forge registry, read through the GitHub CLI on the host |
| `@alakai-harness/alakai-experimental-forge-session` | yes | Binds change requests to the Session that created, pushed, or tracked them |
| `@alakai-harness/alakai-experimental-inspector` | yes | Experimental cross-realm CDP hub for Host debugging and Client Runtime inspection |
| `@alakai-harness/alakai-experimental-ptc-runtime-python` | yes | CPython subprocess implementation of the Alakaʻi Harness PTC execution seam |
| `@alakai-harness/alakai-experimental-session-inspector` | no | Experimental virtualized Session log and live Chat group/node inspectors |
| `@alakai-harness/alakai-experimental-speech-to-text` | yes | Experimental speech recognition with independently selectable providers |
| `@alakai-harness/alakai-experimental-speech-to-text-sensevoice` | yes | Local SenseVoice ONNX transcription with a managed sherpa-onnx process |
| `@alakai-harness/alakai-experimental-subagent-oar` | yes | Experimental one-shot subagents through OAR runtimes |
| `@alakai-harness/alakai-experimental-tool-subagent-oar` | yes | Delegate standalone tasks to configured external subagent providers |
| `@alakai-harness/alakai-experimental-tool-worktree` | no | Model tool that creates and enters a new Git worktree |
| `@alakai-harness/alakai-experimental-translator` | yes | Machine translation with reusable Session results |
| `@alakai-harness/alakai-experimental-worktree` | yes | Creates a named Git worktree and changes the calling Session working directory |
| `@alakai-harness/alakai-hooks-claude-code` | yes | Bridge plugin: run a Claude Code hooks.json / settings hook config on the Alakaʻi Harness interception seams |
| `@alakai-harness/alakai-hooks-codex` | yes | Bridge plugin: run a Codex hooks.json hook config on the Alakaʻi Harness interception seams |
| `@alakai-harness/alakai-plugin-recommendations` | no | Official plugin suggestions with explicit user activation and persistent conversation decisions |
| `@alakai-harness/alakai-session-title-all-prompts-llm` | yes | All-user-messages LLM provider plugin for Alakaʻi Harness session titles |
| `@alakai-harness/alakai-skill-badge` | no | Bundled alakai badge skill provider for Alakaʻi Harness |
| `@alakai-harness/alakai-tool-ralph` | yes | Model-facing fresh-agent Ralph loop over the workflow and subagent seams |
| `@alakai-harness/alakai-tool-session-query` | yes | Workspace-authorized model-facing session history search, trace, and event read tools |
| `@alakai-harness/alakai-tool-terminal` | yes | Six model-facing persistent PTY tools with owner isolation and generic background-job integration |
| `@alakai-harness/alakai-webhook` | no | Fire-and-forget webhook rule runtime that creates Workspace-backed Alakaʻi Harness Sessions |
| `@alakai-harness/alakai-webhook-github` | yes | Signed GitHub HTTP webhook adapter for the Alakaʻi Harness webhook runtime |

## extensions

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-client-ui-cordis` | no | Cordis dynamic-plugin definition card: the keyed cordis_define tool row with its run/stop switch |
| `@alakai-harness/alakai-cordis-client-runner` | no | Browser half of dynamic dual-half plugin packages: event subscription, closure evaluation, guard facade, and loader entries |
| `@alakai-harness/alakai-cordis-host-runner` | yes | Dynamic package definition registry, host-half sandbox lifecycle, and invoke handler table for model-mounted dual-half packages |
| `@alakai-harness/alakai-tool-cordis` | no | Read-only runtime API inspection for Harness plugin development |

## feedback

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-command-feedback` | no | Log-only session feedback: the record event, the sessionFeedback Host Remote, and the human-facing slash command |
| `@alakai-harness/alakai-message-feedback` | yes | Canonical Session-log ratings and notes for finalized assistant messages |

## fs

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-fs-local` | yes | Local-filesystem implementation of the Alakaʻi Harness filesystem seam (ctx.fs) |
| `@alakai-harness/alakai-fs-observation-policy` | no | File-context policy plugin for the Alakaʻi Harness — observed-state, read-before-edit, and version-guarded write/edit added over the ctx.fs provider seam through the fs/* event gate (no service API) |
| `@alakai-harness/alakai-fs-sandbox` | yes | Sandbox-enforcing implementation of the Alakaʻi Harness filesystem seam: fences write/edit by the per-call sandbox mode (read-only denies mutation, workspace-write contains it to the workspace + temp roots) while reads pass through |
| `@alakai-harness/alakai-tool-fs` | yes | Model-facing filesystem tools (read, write, edit) over the Alakaʻi Harness filesystem seam (ctx.fs) |
| `@alakai-harness/alakai-tool-fs-search` | yes | Model-facing filesystem discovery tools (glob, grep) backed by the packaged ripgrep binary (@vscode/ripgrep) |
| `@alakai-harness/alakai-tool-str-replace-editor` | yes | Model-facing view, create, literal replace, and line insert tool over the Harness filesystem service |

## goal

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-command-goal` | no | Human-facing slash command for persisted same-session goals |
| `@alakai-harness/alakai-goal` | yes | Event-sourced same-session goal state and lifecycle service for the Alakaʻi Harness |
| `@alakai-harness/alakai-goal-round-driver` | no | Race-fenced same-session goal-round driver |
| `@alakai-harness/alakai-tool-goal` | yes | Model-facing same-session goal tools with execution-time authority checks |

## guard

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-repeat-tool-reminder` | yes | Repeat-tool-call guard plugin: advisory reminders when an agent loops on identical tool calls |
| `@alakai-harness/alakai-tool-call-timeout-policy` | no | Tool-call timeout policy: a tools/execute wrapper that arms a per-tool deadline on exec.signal and returns TOOL_TIMEOUT when it wins |

## host

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-host-directory-picker-auto` | no | Adaptive chooser of the directory-picker seam: resolves the host situation at boot and mounts the native or browse backend for the Alakaʻi Harness web GUI host |
| `@alakai-harness/alakai-host-directory-picker-browse` | yes | In-app browsing backend of the directory-picker seam (listing/creation primitives over the host filesystem) |
| `@alakai-harness/alakai-host-directory-picker-native` | no | Native-OS-chooser backend of the directory-picker seam for the Alakaʻi Harness web GUI host |
| `@alakai-harness/alakai-host-frontend-static` | yes | SPA dist server for the Web shell: owns the webserver fallback seat, serving explicit index entries and static assets with traversal rejection and 404 misses |
| `@alakai-harness/alakai-host-open-in-app` | yes | Host half of open-in-app: resolved application catalog, icons, and the launch endpoint as three webServer routes |
| `@alakai-harness/alakai-host-plugin-inventory` | no | Read-only Remote projection of current Cordis Loader plugin state |
| `@alakai-harness/alakai-host-product-telemetry-otel` | yes | Explicit product usage events exported through OpenTelemetry HTTP logs |
| `@alakai-harness/alakai-host-webserver` | yes | Web route-registration plugin: HTTP and upgrade routes, per-Peer index transform taps, and static dist fallback |

## interaction

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-commands` | no | Plugin-owned human command registry for Alakaʻi Harness UIs |
| `@alakai-harness/alakai-permission-presets` | yes | User-facing permission presets (ctx.permissionPresets) for the Alakaʻi Harness: one product-level Permissions select bundling the sandbox-mode and approval-policy knobs, written through to their own session events |
| `@alakai-harness/alakai-tool-ask-user` | yes | Model-facing ask_user_question tool over the ctx.userQuestions seam |
| `@alakai-harness/alakai-user-approval` | yes | User-approval seam (ctx.approval) for the Alakaʻi Harness: one-shot permission decisions dispatched to composed answerers over the approval/request waterfall, fail-closed by default |
| `@alakai-harness/alakai-user-questions` | no | Abstract user-questions seam (ctx.userQuestions) for asking the human during agent runs |

## jobs

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-jobs-local` | yes | Process-local implementation of the Alakaʻi Harness background job registry seam |
| `@alakai-harness/alakai-tool-jobs` | yes | Model-facing background job control tools (job_output, job_list, job_kill) over the ctx.jobs registry |

## llm

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-deepseek-llm-api-extensions` | no | Additive request-field registry for the official DeepSeek LLM API adapter |
| `@alakai-harness/alakai-llm` | no | Provider-neutral LLM service interface for the Alakaʻi Harness |
| `@alakai-harness/alakai-llm-deepseek-account` | yes | DeepSeek account provider authentication and discovery |
| `@alakai-harness/alakai-llm-deepseek-api-key` | yes | DeepSeek api-key provider authentication and discovery |
| `@alakai-harness/alakai-llm-pi-ai` | yes | pi-ai-backed DeepSeek adapter for the Alakaʻi Harness LLM seam (design-verification twin of alakai-llm-deepseek) |
| `@alakai-harness/alakai-llm-retry` | yes | Provider-routed LLM request retry policy for the Alakaʻi Harness |
| `@alakai-harness/alakai-plugin-package-inventory-deepseek` | yes | Active Loader-backed plugin package inventory for official DeepSeek LLM API requests |
| `@alakai-harness/alakai-token-meter` | yes | Replay-aware token measurement service (ctx.tokenMeter) for the Alakaʻi Harness |

## lsp

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-lsp` | no | Abstract LSP capability seam (ctx.lsp) for the Alakaʻi Harness — language-server provider registry keyed by branded id and extension mapping, order-independent per-query selection, normalized definition/references/implementation/hover requests and results, and the LspError taxonomy |
| `@alakai-harness/alakai-lsp-stdio` | yes | Generic stdio language-server provider for the Alakaʻi Harness LSP capability seam (ctx.lsp) — spawns configured servers, translates JSON-RPC, and serves transient-open goToDefinition/findReferences/goToImplementation/hover queries in the host filesystem namespace |
| `@alakai-harness/alakai-tool-lsp` | yes | Model-facing lsp tool over the Alakaʻi Harness LSP capability seam (ctx.lsp) — one read-only tool with goToDefinition/findReferences/goToImplementation/hover operations, one-based UTF-16 cursor coordinates, bounded location rendering, and hover normalization |

## mcp

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-mcp-client` | yes | MCP client bridge: connects to MCP servers and registers their tools on ctx.tools |
| `@alakai-harness/alakai-mcp-manager` | yes | MCP server manager: a settings-driven fleet of mcp-client instances with runtime status, restart, and probe |
| `@alakai-harness/alakai-mcp-resources` | no | Scoped MCP resource discovery and reading through shared model tools |

## plan

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-plan-mode` | yes | Logged per-agent plan mode with deployment guidance, a direct slash command, and a user-reviewed exit |

## preset

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-agent-preset` | yes | Declare an Agent capability composition in Cordis YAML |
| `@alakai-harness/alakai-agent-preset-registry` | yes | Declarative Agent preset registry and profile-backed editing |
| `@alakai-harness/alakai-persona` | yes | Composition-authored deployment persona section for the Alakaʻi Harness |

## ptc-runtime

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-ptc-runtime-node` | yes | Node PTC execution with async function, REPL and VM Script evaluators and optional retained state |

## sandbox

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-sandbox-local` | yes | Local process-sandbox backends for the Alakaʻi Harness sandbox seam: bwrap, the npm-distributed landlock-run launcher, macOS Seatbelt, or the Windows ACL restricted-token runner — functionally probed, fail-closed |
| `@alakai-harness/alakai-sandbox-policy` | yes | Per-call sandbox policy resolver and current model context: deployment fallbacks plus each session's mode and workspace root, shared by every enforcing capability family |

## schedule

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-schedule` | yes | Host-wide durable reminders with shared management and delivery to existing or new Sessions |
| `@alakai-harness/alakai-tool-schedule` | no | Model-facing scheduled task tools (schedule_create, schedule_list, schedule_view, schedule_edit) over the Host ctx.schedule service |

## sdk

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-sdk-jsonrpc-server` | yes | Stdio JSON-RPC server plugin for out-of-process Alakaʻi Harness SDK clients |

## session

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-message-quotes` | no | Selected-text quotation and Markdown blockquote presentation |
| `@alakai-harness/alakai-session-checkpoint-policy` | no | Semantic session durability checkpoints before model requests and tool side effects |
| `@alakai-harness/alakai-session-log-deepseek` | yes | Incremental lossless session-log request extension for the official DeepSeek LLM API |
| `@alakai-harness/alakai-session-persistence-jsonl` | yes | JSONL durable session persistence backend for the Alakaʻi Harness |
| `@alakai-harness/alakai-session-projection` | no | Session-projection seam: the merge-extensible projection type table, the provider contract, and the ctx.sessionProjections registry serving whole current values of log-derived per-session state |
| `@alakai-harness/alakai-session-projection-cache` | yes | Persisted projection cache (ctx.sessionProjectionCache): durable per-session checkpoint records on the session_projcache storage domain (per-record layout), throttled write-behind, and the cached listing read |
| `@alakai-harness/alakai-session-stats` | no | Whole-log conversation counts and wall times projection (sessionStats) for the Alakaʻi Harness |
| `@alakai-harness/alakai-session-telemetry-otel` | yes | Feedback-authorized Session logs over byte-bounded OpenTelemetry HTTP requests |
| `@alakai-harness/alakai-session-title` | yes | Log-backed session title service and provider registry for the Alakaʻi Harness |
| `@alakai-harness/alakai-session-title-first-prompt-llm` | yes | First-message LLM provider plugin for Alakaʻi Harness session titles |
| `@alakai-harness/alakai-session-turn-outline` | no | Whole-log turn outline projection (turnOutline) for the Alakaʻi Harness |
| `@alakai-harness/alakai-tool-working-directory` | no | Read and change the active Session working directory |
| `@alakai-harness/alakai-working-directory` | yes | Session working directories with durable changes and model context |

## session-query

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-session-log-export` | yes | Web Session-log ZIP export and Session Markdown copy |
| `@alakai-harness/alakai-session-query-sqlite` | yes | Concrete ctx.sessionQuery backend with SQLite FTS5 search |

## settings

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-settings` | no | Abstract user-settings seam (ctx.settings) for the Alakaʻi Harness |

## shell

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-bash-local` | yes | Local-subprocess implementation of the Alakaʻi Harness bash executor seam |
| `@alakai-harness/alakai-bash-sandbox` | yes | Sandbox-consuming implementation of the Alakaʻi Harness bash executor seam (confines every command via ctx.sandbox, reports denial/enforcement result facts) |
| `@alakai-harness/alakai-pwsh-local` | yes | Local PowerShell implementation of the Alakaʻi Harness bash executor seam |
| `@alakai-harness/alakai-pwsh-sandbox` | yes | Sandbox-consuming implementation of the Alakaʻi Harness PowerShell executor seam (confines every command via ctx.sandbox, reports denial/enforcement result facts) |
| `@alakai-harness/alakai-shell-env` | yes | Tool-independent managed ALAKAI_* shell environment registry |
| `@alakai-harness/alakai-tool-bash` | yes | Model-facing bash tool with optional generic background-job and sandbox-escalation support |
| `@alakai-harness/alakai-tool-bash-persistent` | yes | Model-facing owner-scoped persistent Bash tool backed by the Harness PTY service |
| `@alakai-harness/alakai-tool-pwsh` | yes | Model-facing pwsh tool over the bash executor seam |
| `@alakai-harness/alakai-tool-pwsh-persistent` | yes | Model-facing owner-scoped persistent PowerShell tool backed by the Harness PTY service |

## skill

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-skill` | yes | Agent skill provider registry for the Alakaʻi Harness |
| `@alakai-harness/alakai-skill-filesystem` | yes | Local filesystem skill provider for the Alakaʻi Harness |
| `@alakai-harness/alakai-skill-office` | yes | Bundled Word, PowerPoint, and Excel workflows and LibreOffice Kit operations |
| `@alakai-harness/alakai-tool-skill` | yes | Model-facing skill loading tool for the Alakaʻi Harness |
| `@alakai-harness/alakai-tool-workspace-dependencies` | yes | The load_workspace_dependencies tool: absolute paths into a bundled Python, Node.js, and pnpm payload |

## spill

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-spill-local` | yes | Local-filesystem implementation of the Alakaʻi Harness spill storage seam (private session-scoped files) |
| `@alakai-harness/alakai-spill-policy` | yes | Token-budgeted tool-result retention with recoverable text and image paths |

## ssh

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-fs-ssh` | no | Filesystem provider over the shared POSIX SSH helper |
| `@alakai-harness/alakai-sandbox-ssh` | no | Remote POSIX sandbox argv provider over the shared SSH helper |
| `@alakai-harness/alakai-ssh` | yes | Shared OpenSSH connection and versioned POSIX remote helper |
| `@alakai-harness/alakai-subprocess-ssh` | no | Subprocess and terminal provider over the shared POSIX SSH helper |

## storage

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-storage` | no | Storage hub (ctx.storage): named backend registry plus mounted data-form facilities for the Alakaʻi Harness |
| `@alakai-harness/alakai-storage-domain` | yes | Domain data form (ctx.storage.domain): schema-validated, event-emitting KV domains over storage backends for the Alakaʻi Harness |
| `@alakai-harness/alakai-storage-json` | yes | JSON file KV storage backend for the Alakaʻi Harness storage hub |
| `@alakai-harness/alakai-storage-sqlite` | yes | SQLite storage backend (kv facet) for the Alakaʻi Harness storage hub |

## subagent

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-subagent` | yes | Abstract subagent seam (ctx.subagents): named-provider registry for delegating to child agents |
| `@alakai-harness/alakai-subagent-acp` | yes | Out-of-process ACP subagent backend: drives a child agent in a spawned subprocess over the Agent Client Protocol |
| `@alakai-harness/alakai-subagent-alakai-sdk` | yes | Out-of-process SDK subagent backend: drives a child Alakaʻi Harness runtime subprocess over stdio JSON-RPC through the TypeScript SDK client |
| `@alakai-harness/alakai-subagent-claude-code` | yes | One-shot Claude Code subagent provider over the official Agent SDK |
| `@alakai-harness/alakai-subagent-codex` | yes | One-shot Codex subagent provider over the official app-server protocol |
| `@alakai-harness/alakai-subagent-fork-in-process` | yes | In-process fork subagent backend: runs a child agent seeded with a prefix of the parent's log |
| `@alakai-harness/alakai-subagent-spawn-in-process` | yes | In-process spawn subagent backend: runs a fresh child agent on ctx.agents |
| `@alakai-harness/alakai-tool-subagent` | yes | Model-facing subagent delegation tool over the ctx.subagents seam |
| `@alakai-harness/alakai-tool-subagent-control` | yes | Shared messaging, interruption, and child discovery tools for subagents |

## subprocess

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-subprocess-local` | no | Local-subprocess implementation of the Alakaʻi Harness subprocess seam |

## team

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-agent-team` | yes | Shared task DAG and change waits for subagent trees |
| `@alakai-harness/alakai-tool-agent-team` | yes | Scoped model-facing Agent Teams tools over ctx.agentTeams |

## telemetry

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-otel` | no | Cordis service for independent ordinary-event and byte-bounded Session-log OTLP channels |

## terminal

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-terminal` | no | Persistent PTY session seam for the Alakaʻi Harness — owner-scoped ids, backend registry, interactive sends, reads, signals, and awaited cleanup |
| `@alakai-harness/alakai-terminal-bash` | yes | Persistent shell PTY backend over the Alakaʻi Harness subprocess terminal primitive |

## test-support

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-llm-replay` | yes | Replay LLM plugin: short-circuits llm/stream with model chunks reconstructed from a recorded session JSONL (keyless snapshot tests) |

## todo

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-tool-todo` | yes | Model-facing todo_write tool over the Alakaʻi Harness event-sourced session log |

## typert

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-typert-loader` | yes | Loader integration for generated Typert package contributions |

## web

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-tool-web` | yes | Model-facing web tools (web_search, web_fetch) over the Alakaʻi Harness web capability seam (ctx.web) |
| `@alakai-harness/alakai-web` | yes | Abstract web access capability seam (ctx.web) for the Alakaʻi Harness — search/fetch provider registry, registration-order-independent selection, request/result vocabulary, and the WebError taxonomy |
| `@alakai-harness/alakai-web-deepseek-api` | yes | DeepSeek Search and Fetch API providers for the Alakaʻi Harness web capability seam (ctx.web) |
| `@alakai-harness/alakai-web-fetch-http` | yes | Anonymous HTTP(S) fetch provider for the Alakaʻi Harness web capability seam (ctx.web) |
| `@alakai-harness/alakai-web-search-deepseek` | yes | DeepSeek-backed search provider (native web_search via the Anthropic-compatible API) for the Alakaʻi Harness web capability seam (ctx.web) |

## workflow

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-tool-workflow` | yes | Model-facing workflow tool: run a JavaScript orchestration script over ctx.workflowEngine |
| `@alakai-harness/alakai-workflow-ptc` | yes | Workflow orchestration in the shared sandboxed Node PTC runtime |

## workspace

| Package | Config | Description |
|---|---|---|
| `@alakai-harness/alakai-workspace` | no | Workspace entity registry (ctx.workspaceRegistry): durable workspace records with validated session attachment over the domain data form for the Alakaʻi Harness |
