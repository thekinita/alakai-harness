---
description: "The browser GUI for alakai: interactive chat, model and settings management, and session history, for users running the alakai web surface."
kind: "package-bundle"
---

# @alakai-harness/alakai-web-app

Desktop analytics follows the [product collection policy](../../client/product-analytics/README.md), including its live application setting. Web usage is excluded.

Desktop analytics schedules partial batches every 30 seconds, with a 15-second exporter timeout and a 20-second processor timeout. Shutdown allows 2 seconds to drain, then cancels pending requests and retry waits so telemetry does not keep the Host alive. Pending events may be lost on exit.

## Summary

Run `alakai --profile web` for browser chat, model and settings management, and session history, with the same model access, tools, and safety defaults as other alakai surfaces. Startup prints a tokenized URL and normally opens the default browser; SSH sessions and `--no-open` require manual opening. You can change the port, allow extra authorities, bind one concrete local IP, and serve HTTPS from a certificate you supply; wildcard addresses are rejected. Remote access uses an advertised HTTP(S) URL behind a prefix-stripping proxy, listener TLS, or plain HTTP on a non-loopback bind. Use the headless profile for one-shot command-line tasks.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Start the GUI, open your browser, and start talking to the agent. The flags fine-tune the invocation.

[Agent Teams UI](../../client/ui-agent-team/README.md) loads with this bundle. Enable it per Session in the model and reasoning menu; shared tasks open below the member tree from the Subagent control.

### Starting the Web GUI

```sh
alakai --profile web
alakai --profile web --no-open --port 8080
```

After startup you see a `alakai web:` line whose root URL carries a fresh process token. Unless `--no-open` or an SSH session suppresses it, the default browser opens that URL, receives a signed cookie, and redirects to the same directory without the token. You know it worked when the page loads and you can chat with the agent. Two failures to expect: if the frontend is not built, startup stops with a build hint (`pnpm run build` in a checkout); if the browser cannot be opened, a credential-free diagnostic prints to stderr while the server keeps running — open the printed startup URL yourself.

**Settings → Models** displays **DeepSeek**, using `DEEPSEEK_API_KEY`. The default is `deepseek-official` / `deepseek-flash` (DeepSeek-V4.1-Flash). The [DeepSeek plugin](../../llm/llm-deepseek/README.md#endpoint-and-wire-format) uses the Messages API.

Saved model selections override the composition default. The settings card accepts a Messages-compatible API address and a credential reference.

### Configuration

The `minimal` agent preset uses a persistent shell, the `read_image` tool, and a fixed persona, with automatic history compaction and the idle-session `/compact` command. It shares the Host token meter and owns an isolated compaction backend. [Compaction configuration and retention](../../compaction/compaction-basic/README.md#use-this-package) follow the existing backend. Image reads reuse the Host filesystem and attachment store and require an image-capable model; text read, write, and edit tools remain excluded.

`--host` and `--port` configure the listener; `--tls-cert` and `--tls-key` make it serve HTTPS; `--public-url` names the advertised public HTTP(S) root the GUI is reached at behind a prefix-stripping proxy, and `--trusted-host` adds further accepted authorities. All are described under [Listening, trust, and public deployments](#public-deployments), and the `tls` field those flags set is documented with the [carrier's config](../../../docs/subsystems/web-server.md#config):

| Field | Default | Meaning |
|---|---|---|
| `openBrowser` | `true` | Open the default browser after startup; SSH launches suppress it |
| `printUrl` | `true` | Print the `alakai web:` URL line at startup |
| `surfaceContext` | `true` | Expose `ALAKAI_WEB_URL` to the agent's shell commands |
| `publicUrl` | Unset | Advertised HTTP(S) application root; otherwise announce the bind-address URL |

The generated [configuration catalog](../../../docs/config-catalog.md#alakai-harnessalakai-web-app) lists this runtime plugin's accepted fields and their JSDoc. The shipped composition inserts the `schedule` service row and the `ui-schedule` task page row, while the clock reading and the four reminder tools belong to the `standard`, `cordis`, and `ptc` presets. The `tool-subagent` and `tool-subagent-fork` rows in those presets deny the four tools, so a delegated child's scope never lists them.

### Windows MXC text tools

On Windows, the New chat composer offers Ordinary and Strict with a selected Workspace or Project. Ordinary uses the working directory as its starting context and follows the composed policy for file access and one-time approvals. Configure `windowsMxcText` on `web-runtime` with a trusted Node executable, its required runtime files outside the Session, explicit denied Windows volumes, a timeout, and a byte limit to activate Strict. The Host verifies placement and starts the native reader before it publishes the Agent. Full access cannot widen the verified placement. A deployment can instead require Strict for every Agent with `strictWorkspaceIsolation: true` on the `agent` row.

The strict `read` tool opens pinned text files in MXC. The `write`, `edit`, `apply_patch`, `glob`, and literal `grep` tools use the Session filesystem. The Windows provider checks revisions before modifying files. A patch move confines both paths and commits the destination write and source removal together on supported NTFS volumes. The strict roster accepts plain chat text and approved project images. Other presets, general attachments, and cross-Session references remain unavailable.

Keep Harness home on an explicitly denied volume and outside every strict Session root. Under `strict-session-journals/` the Host records fingerprints for the exact logical journal and physical placement it admitted. Strict resume requires a matching fingerprint, current placement, and a newly verified native provider. A legacy checkpoint identifies a strict Session. An unmarked placed Session in a home with strict checkpoints can have an unverified mode. Unverified Sessions, journals modified by another writer, and uncheckpointed strict suffixes stay readable with execution refused. Protect Harness home from processes that act as the Host user. Keep the checkpoint directory with Harness home when backing up strict Sessions.

Set `windowsMxcText.powerShell` to admit foreground `pwsh` commands. Point `runtimeDirectory` to a trusted PowerShell 7 distribution outside the Session, include its required system files in `runtimeFiles`, and list required system directory entries in `enumeratePaths`. Set `timeoutMs` and `maxOutputBytes` to bound each command. MXC requires explicit denial of every visible Windows drive root and grants the process tree the Session directory, the read-only runtime, and private temporary storage. The Session's permission mode determines whether the Session directory is writable. The Host rejects startup on an unsupported configuration or a project tree with unsupported filesystem entries. Background commands, custom working directories, and permission escalation are unavailable.

Set `windowsMxcText.powerShell.persistent` with `lifetimeMs` and `maxOutputBytes` to reuse one MXC job between commands in the live Session. The limits bound the whole job, including idle time and aggregate output. Commands run in order. The Session owns the shell and private temporary storage until the provider reaps the job. A permission change, placement loss, call cancellation, deadline, or invalid output ends the job. The next authorized call starts a fresh shell after cleanup. An unconfirmed cleanup blocks another launch for that Agent. A Host restart clears PowerShell state.

Set `windowsMxcText.typeScriptLsp` to admit `lsp` for TypeScript files. Point `runtimeDirectory` and `executable` at an administrator-installed native TypeScript 7 distribution and its `lib/tsc.exe` outside Harness home and the Session. `timeoutMs` and `maxOutputBytes` bound each invocation. The Host reads the document through the Session filesystem, creates a fresh native MXC job with a read-only Project or Workspace and private temporary directory, and checks returned navigation paths through the Session filesystem. Each query waits for server teardown before returning.

Set `windowsMxcText.ptc: true` to admit `run_code` in a strict root Session with the bundled non-retained Node PTC runtime and local `spawn` provider. Each program has read-only access to the verified Session directory, private scratch storage, and only that Session’s approved Host tool bindings. The `subagent` binding starts a fresh local child with the exact parent placement and the native strict roster. The parent’s revocation cancels the program and child work. The Host uses a private process for PTC’s native pipes so nested MXC jobs can run while the Host still verifies placement. Retained programs, child continuation, further delegation, and external providers are unavailable in this mode.

Enable `windowsMxcText.workflows` alongside `ptc` to admit workflows using the same native Node launcher and fresh local children. Workflows use the configured Node runtime deadline. Enable `windowsMxcText.backgroundJobs` to allow workflow background mode and `pwsh_background` when their providers are configured. Each PowerShell job starts a fresh native process. Jobs retain their exact Session owner and stop when that Session's authority is revoked. The jobs controller reports settlement and withholds model results from revoked work.

Enable `windowsMxcText.mcp` to admit the built-in MCP text reader and its single text resource template over stdio and Streamable HTTP. Stdio starts a fresh native MXC worker for one file pinned by the Session reader. HTTP binds a private IPv4 loopback listener for one call and reads through the Session filesystem. The Node HTTP adapter loads when a verified Session opens that listener. Each transport negotiates and closes within the calling Session's operation. Placement loss cancels the call and invalidates its result. The resource template accepts a specific file path and does not enumerate files. External commands, external URLs and rich MCP resource payloads are unavailable to this provider.

Set `windowsMxcText.externalFilesystemMcp` to enable the approved [Filesystem MCP server](https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem). Supply the absolute `entryPoint` of its standalone Node ESM bundle, its `sha256`, and the `manifestSha256` of the original `package.json` alongside it. Install those files in a trusted directory outside the Session on an explicitly denied Windows volume. The Host verifies and pins both files. Each read starts a fresh MXC process with one read-only Session root, the approved runtime files, and denied network access. The Host admits only `read_text_file` and releases no result after placement loss.

The default `transport: stdio` expects the bundle to export the Filesystem MCP CLI's `main`. With `transport: http`, the bundle exports `createReadOnlyFilesystemHttp(root)`, which binds the approved Filesystem MCP server factory to that root in read-only mode and returns the MCP SDK's Node request listener as `serve` along with an asynchronous `close` method. The worker serves Streamable HTTP over an authenticated Windows named pipe inside MXC, keeping TCP and Host loopback denied.

Set `windowsMxcText.remoteFilesystemMcp` to give one canonical Windows Project or Workspace `root` an HTTPS MCP mirror. Supply its dedicated `endpoint` and `certificate`, a PEM leaf certificate trusted by the Host for this endpoint. The endpoint must present that certificate and pass TLS hostname verification. It serves stateless Streamable HTTP with uncompressed JSON responses, identifies itself as `alakai-scoped-filesystem` version `1.0.0`, and implements `read_text_file` with one slash-separated relative `path` argument and one text result. Deploy the endpoint on a network restricted to the Host, bind it to the corresponding read-only mirror and cancel pending reads on disconnect.

The Host sends a path only after MXC has read the pinned Session file. The native HTTPS client loads when the Session reads the mirror. It revalidates placement while waiting, compares the remote text with the local text and revalidates placement again before returning the result. The deadline and Workspace revocation cancel the HTTP connection. A mismatched certificate, unsupported protocol or different file content yields a tool error. Ordinary MCP tools and resources remain outside the Strict roster.

### Linux managed execution

Set `strictWorkspaceIsolation: true` on the `agent` row, `linuxManagedRoot` on the `fs-sandbox` row, and `linuxManaged.runtimeDirectory` on the `web-runtime` row. Use a dedicated unprivileged Linux service account and private managed backing storage. The Host requires working user and mount namespaces, `/dev/fuse` with FUSE 7.31 support, `pidfd_open`, and the distribution's `unshare`, `fusermount3`, `bwrap`, `setsid`, and Python 3 under `/usr/bin`. Strict admission runs a managed native probe before publishing an Agent and refuses to run if it fails.

The browser Preview can boot the Web bundle without the native Linux pipe reader. The Node Host loads that reader when it starts a managed workload.

Provision the runtime image outside Harness home and managed storage. Include the required runtime executables and libraries, and regular `/workspace`, `/tmp`, `/proc`, and `/dev` directories. The image must contain only administrator-approved runtime resources. The workload has a read-only image, a private PID and network namespace, bounded private `/tmp`, and the verified Session view at `/workspace`. The kernel mount serves regular files and directories. Links, devices, extra mounts, and filesystem features outside the managed operation set are refused.

`bash` runs one bounded command. `agent_terminal` owns a retained PTY with separate input and output from the authenticated Browser Terminal. Both use the configured `bash` image executable, which defaults to `/bin/bash`. For TypeScript navigation, set `linuxManaged.languageServer.executable` and its fixed `args` to the administrator-installed LSP server in the image. Navigation results are resolved through the Session filesystem before returning. General-purpose PTC, third-party process transports, and other unverified workload providers cannot enter the Linux Strict roster.

The Session permission preset may make the mount read-only. A sandbox mode change, placement revocation, provider withdrawal, or lifetime expiry stops the native namespace, including detached descendants. Commands, terminal processes, file tools, and authenticated editor saves share the managed backing store and use observed revisions before publishing changes. A Host restart clears processes and terminal state. Reopening a Session requires its exact stored execution mode, verified placement, and strict checkpoint.

<a id="public-deployments"></a>
### Listening, trust, and public deployments

By default the GUI listens on loopback and accepts connections from this machine only. Only `--host` changes the listener: it accepts one concrete local IPv4 or IPv6 address, never a wildcard. A non-loopback listener without TLS serves plain HTTP and warns at startup, even when an HTTPS `--public-url` fronts it. The Host/Origin fence accepts the bind IP itself; other non-loopback authorities require `--trusted-host`, so a remote browser reaches the GUI behind a prefix-stripping proxy or through a port-forwarding client that presents a trusted hostname. The launch-token exchange and signed session cookie authenticate every API method and WebSocket stream.

Pass `--tls-cert` and `--tls-key` together to serve HTTPS from the listener instead of plain HTTP. Each names a file resolved against the process working directory: the certificate file holds the full chain and the key file an unencrypted PEM private key. The flags are one setting — supplying only one is a usage error, and supplying neither keeps the plain-HTTP default. Startup fails when a file is missing, unreadable, empty, or not a valid certificate-and-key pair; it never falls back to HTTP. Nothing re-reads the material while the listener runs, so serving a different certificate needs a listener reload or a process restart. ALAKAI issues, renews, and watches nothing: there is no ACME client, no self-signed fallback, and no redirect listener. The browser applies its own trust store and host-name matching, so a certificate the browser does not trust, or one whose subject alternative names miss the authority you open, fails before the page loads. The default port stays 3080, and `--tls-cert`/`--tls-key` do not follow `--public-url`: the listener's certificate covers the authority browsers dial. TLS changes nothing about authority: Connection still authenticates every request and still checks Host/Origin, and the session cookie it mints is `Secure` whenever the receiving listener serves HTTPS.

A container can bind its Pod address and advertise the ingress that fronts it:

```sh
alakai --profile web --no-open --host "$(hostname -i | awk '{print $1}')" --public-url https://app.example/ --trusted-host app.example
```

`hostname -i` may list several addresses; `--host` takes one, so the command selects the first. A zone ID such as `fe80::1%eth0` cannot appear in a URL, so the advertised root drops a redundant loopback zone while a non-loopback zone requires an explicit `--public-url`.

Without `--public-url`, mapped IPv6 loopback binds such as `::ffff:127.0.0.1` advertise their IPv4 form, `127.0.0.1`, so the browser recognizes a local, trustworthy origin. The listener keeps the configured bind address. A dotted-quad IPv6 tail names the address's own low 32 bits, exactly as `listen` reads it, so `::0.0.0.1` is IPv6 loopback and advertises `[::1]`, while `::127.0.0.1` is a non-loopback address, not IPv4 loopback.

`--public-url` advertises the HTTP(S) root browsers use — the printed and opened startup URL, `ALAKAI_WEB_URL`, and the Web GUI URL in the agent's runtime context. Advertisement grants no trust: the browser-visible authority must also be named with `--trusted-host`. The flag configures no listener, routing, or cookie scope, because the proxy owns the external leg: [Publish the Web UI behind a reverse proxy](../../../docs/user/guide/public-deployments.md) lists what such a deployment must provide.

Neither the advertised URL nor the browser-trust fence protects the port itself, so restrict the port to the trusted proxy or network.

The printed URL contains a process credential; share it only with intended users. `printUrl: false` suppresses the line with or without `--public-url`, and the credential never appears in the model context or in `ALAKAI_WEB_URL`.

### Running over SSH

When you launch `alakai --profile web` over SSH, the URL line still prints but the browser is not opened for you: the SSH client or editor owns the local forwarding address. Without an advertised root the printed URL names the remote host's bind-address endpoint — loopback for a loopback bind — which you reach through your forwarding address. With `--public-url` the printed URL is the authenticated advertised root; the browser handoff stays suppressed, because opening a browser on the remote host cannot reach your screen.

### Per-session agent setup

Each browser session selects a shipped preset (`standard` by default). The Agent presets settings page changes the default and edits preset child plugins; saves persist in `$ALAKAI_HOME/profiles/web/cordis.patch.yml`. Standard and Creator enable the plugin-management tool only when the Host provides an editable profile.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The bundle is one patch layer of five files plus one runtime glue plugin: `cordis.patch.yml` carries the host rows and the preset registry, and each `presets/<id>.patch.yml` inserts one shipped preset declaration, applied in the order `alakai.bundle.patch` lists them. The storage stack and projection cache come from `alakai-base`; the web overlay's workspace and message-feedback rows consume that shared `storageDomain` service. The patch restates the surface-specific values the base deliberately omits, inserts the web-only host rows and browser roster, then moves the agent plane behind presets. The glue plugin owns dist serving, the advertised application URL, the plain-HTTP exposure warning, the bash variable, and the readiness announcements. The `office-to-pdf` row mounts one lazy [Office conversion provider](../../document/office-to-pdf/README.md) for Host consumers, including Desktop compositions using this bundle. The conversion service's Remote methods authorize preview reads, while Document Preview owns the Office viewer and Client cache.

### Patch semantics

A patch replaces the targeted row's whole `config`, so each web row restates every key it owns: the persona prefix template and the `session-query-sqlite` values on the base rows, then `insert` adds the web host rows, transport, and browser roster. The `webserver`, `web-runtime`, and `connection` rows inject the `webStartup` provider and read their invocation values directly; Connection composes its accepted authorities from `ctx.webStartup.trustedHosts`, and the Host/Origin fence accepts the listener's bind IP independently of that list. The bundle inherits native tool execution; a [PTC overlay](../../../apps/cli/config/examples/ptc.yml) changes the deployment executor. The per-agent tool rows the base mounts process-wide are disabled here and the preset roster takes over; the reasoning for each host-plane versus preset-plane decision is inline in the patch.

### Advertised application URL

Startup display and browser handoff receive the advertised root with its launch token; the agent's runtime context and `ALAKAI_WEB_URL` receive it clean. The root itself is defined under [Listening, trust, and public deployments](#public-deployments).

### Readiness

The URL line and browser handoff are readiness signals: supervisors RPC as soon as they observe the line, and a browser requests the page as soon as it opens, so both run only after the Loader tree settles, the required-startup audit passes, and Connection authentication is available — or immediately in a hand-built tree without a Loader. Client combo JavaScript and source maps remain unmaterialized at this point. Optional plugin failures do not suppress readiness; a required startup failure or a tree disposed mid-boot announces nothing.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | The `web-app` glue plugin: dist resolution, advertised application URL, bash variable, URL line, browser handoff |
| [`src/public-url.ts`](src/public-url.ts) | Advertised-root validation and trailing-slash normalization; a leaf module for local imports, not package API |
| [`src/startup.ts`](src/startup.ts) | The `web-startup` provider: `--host`, `--port`, `--tls-cert`, `--tls-key`, `--public-url`, `--trusted-host`, `--no-open`, `--help` |
| [`cordis.patch.yml`](cordis.patch.yml) | The web patch: restated base values, web host rows, browser roster, preset registry |
| [`presets/`](presets) | One `@alakai-harness/alakai-agent-preset` declaration per shipped preset (`standard`, `ptc`, `minimal`, `cordis`), each its own patch file |
| [`tests/web-app.spec.ts`](tests/web-app.spec.ts) | Dist index anchoring, advertised-URL publication and warnings, bash variable, readiness publication |
| [`tests/startup.spec.ts`](tests/startup.spec.ts) | Command-line parsing over a real Loader tree |
| [`tests/public-url.spec.ts`](tests/public-url.spec.ts) | Advertised-root parsing and normalization |
| [`tests/browser-open.spec.ts`](tests/browser-open.spec.ts) | Default-browser handoff after the page is reachable |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when you want to go deeper into the shared core, the browser reload pipeline, or the built frontend.

- [Bundle package map](../README.md) — the surfaces built on the same core.
- [alakai-base](../base/README.md) — the shared core the GUI runs on.
- [alakai-client-hmr](../../client/hmr/README.md) — how client-plugin changes reload during development.
- [frontend-static](../../host/frontend-static/README.md) — how the built frontend is served.
- [Generated configuration catalog](../../../docs/config-catalog.md#alakai-harnessalakai-web-app) — every accepted config field and its source declaration.

-----

<a id="model-experience"></a>
## Model Experience

### Web runtime variable

#### What the model sees

When `surfaceContext` is true, `ALAKAI_WEB_URL` appears in the managed bash environment with its description, resolved per invocation as the advertised application URL defined under Listening, trust, and public deployments above. When it is false, the variable is not registered. The GUI orientation, the implementation checkout, and the current GUI URL come from the [`alakai-harness-dev-context`](../../context/harness-dev-context/README.md) row this bundle mounts.

#### Token effect

Two managed-environment variable lines; constant per process.

#### KV Cache effect

None; the plugin contributes no system-prompt text.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits tell you what to expect in unusual setups — a source checkout, SSH sessions, or strict networks. They are current package constraints, not a general browser comparison or a task backlog.

- **The frontend must be built** — a source checkout needs `pnpm run build` first; startup stops with a build hint when the dist is missing, and there is no source-serving fallback.
- **TLS is opt-in and unmanaged** — the listener serves HTTPS only when `--tls-cert` and `--tls-key` name a full chain and its unencrypted key; ALAKAI never obtains, renews, or watches certificates, and a changed file needs a listener reload or a process restart. The browser must trust that certificate, its names must cover the authority you open, and the certificate is independent of `--public-url`.
- **Without TLS the external leg is plain HTTP** — protect it with a TLS-terminating proxy, and do not send the launch URL over a network you do not trust.
- **Only the handoff start is observable** — the GUI reports that the browser was asked to open, not that it actually opened; a later browser exit is never reported, and the printed URL is your manual fallback.
- **SSH sessions keep the URL but skip the browser handoff** — without an advertised root the printed URL names the remote host's bind-address endpoint (loopback for a loopback bind); the SSH client or editor must expose and open the local forwarded address.
- **`BROWSER` overrides only come from the environment** — a discovered `.env` cannot set `BROWSER`; only an inherited value can choose the executable for the automatic handoff.
- **Binding all network interfaces is not supported** — a wildcard `--host`, including the IPv4-mapped forms Linux reads as IPv4 any, is rejected at startup for safety; bind one concrete IPv4 or IPv6 address of a local interface instead.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

The Web composition includes the account Remote controller and Account settings section.
