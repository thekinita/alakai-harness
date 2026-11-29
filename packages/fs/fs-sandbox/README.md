---
description: "The sandbox-enforcing ctx.fs backend for deployments and maintainers confining model file mutations to a session workspace."
kind: "package-reference"
---

# @alakai-harness/alakai-fs-sandbox

## Summary

`alakai-fs-sandbox` confines model file mutations according to each Session's sandbox mode. Use it instead of `fs-local` with `ctx.sandboxPolicy` for workspace-confined writes, edits, patches, deletions, and moves. Denied operations return `FS_SANDBOX_DENIED` with the active mode and a same-turn escalation hint. On Windows, trusted Strict Session setup can bind reads and guarded mutations to a verified root.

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

The fence covers `writeText`, `editText`, `patchText`, `deleteFile`, and `moveFile`. A move checks both source and destination before either effect, so a denied path leaves both files untouched.

On Windows, trusted Session setup can bind file reads, metadata, listing, observation, creation, and version-checked replacement to a verified placement. The scoped provider pins plain directory ancestors and rejects linked file reads. Creation writes a staging handle and publishes it into an unused name. Replacement uses a native NTFS transaction to compare the observed version under a write lock and commit the new stream while preserving the entry and its access controls. Both operations require an existing parent directory and a mutation-enabled permission preset. Volumes without transactional support reject replacement.

Mount this backend instead of `fs-local` when the model's file writes and edits must be confined by the session's sandbox mode, while reads stay unconfined. The fence applies per call: the tool layer resolves the calling session's mode and workspace root into the same policy the bash runner receives, so the filesystem and shell families never confine to different roots.

The Windows Strict provider binds reads, whole-file writes, and literal edits to a verified Session root. A literal edit reads one pinned regular file, checks the observed revision and UTF-8 content, and commits only that revision through the provider's transactional write. The provider preserves the file's line-ending style and applies `diffBasisMaxBytes` to the input and replacement. Strict `read-only` refuses the mutation before the provider reads the edit basis.

The same provider applies guarded text hunks and deletes only the observed regular file. A move verifies both parent chains and native revisions, then updates the destination and removes the source in one NTFS transaction. It creates an absent destination exclusively and replaces an existing destination only with a matching observed revision. A stale path or unsupported transaction refuses the operation.

### Minimal composition

Load the shared policy service, then this backend, then the tools; the read-before-edit policy plugin stays optional.

```yaml
- name: '@alakai-harness/alakai-sandbox-policy'
- name: '@alakai-harness/alakai-fs-sandbox'
  config:
    cwd: /absolute/path/to/workspace
- name: '@alakai-harness/alakai-tool-fs'
```

The backend uses the local backend's `cwd` resolution default and `diffBasisMaxBytes` overwrite bound. Linux can also configure `linuxManagedRoot`. See the [configuration catalog](../../../docs/config-catalog.md#alakai-harnessalakai-fs-sandbox).

### How the fence behaves

The effective mode comes from the calling session's override or escalation grant, falling back to the deployment default when neither is in force. `read-only` denies every mutation with the structured `FS_SANDBOX_DENIED`. `workspace-write` allows a mutation only when the target canonicalizes under the workspace root, an explicit additional writable root, or a platform temp area (`/tmp`, `os.tmpdir()`) — the same writable set the Seatbelt profile grants. `danger-full-access` delegates unfenced.

### Observable success and failures

Reads, listings, metadata, and read-only watches work exactly as with `fs-local`; the mutation fence does not restrict observation. A denied mutation returns an `FS_SANDBOX_DENIED` error carrying the effective mode; through the tools the model sees `[sandbox: file access denied under <mode> mode]` plus the one-approved-wider retry hint, identical to bash's denials. A session with an approved escalation may retry the same operation at a strictly wider mode for that one call.

### Verified Session reads on Linux

A Host can bind `SandboxedFileSystem` to the exact Session owner with a verified root identity and a revocation signal. The Linux reader requires `openat2` and procfs. It verifies the opened root descriptor before looking up entries. The kernel limits lookups to that descriptor and refuses symlinks and mount crossings. The reader accepts directories and regular files with one link. It revalidates the Session grant and target before returning data or metadata. Text reads and text iterators validate and buffer up to 32 MiB before returning content. Byte reads retain the caller's size or range bound.

The Linux reader observes scoped files and directories by polling verified metadata every 250 ms. It sends an invalidation when the target changes, and ends the watch when its directory identity or Session grant is lost. On an ordinary verified root, the reader can only create an unused direct child under a write-enabled Session policy. It stages the bytes in an unnamed file and publishes the completed file exclusively. Creation requires `O_TMPFILE` support on the Session filesystem.

### Managed Linux storage

`linuxManagedRoot` selects an existing private backing directory with mode `0700`. Run the Host as its dedicated non-root owner and give other applications separate operating-system accounts. Provision projects beneath this directory through the trusted storage owner. All Agent, process, and editor writes must go through the provider. Keep the backing tree out of ordinary shell and editor environments. Enabling the filesystem setting alone cannot activate Linux Strict.

The provider holds an exclusive kernel lock on the backing directory and serializes mutations across all bound Sessions, including overlapping Workspace and Project grants. A bound Session must be strictly beneath the backing root and outside its private staging directory. Versioned replacement, patch, deletion, and both paths of a move are checked under the same lock. Each operation pins the parent directories and revalidates the grant, parent identities and target versions before publication. Revocation before publication leaves the selected files untouched. A move reports a committed destination and retained source if source removal fails.

The unscoped filesystem denies ordinary writes and native desktop opening for managed paths. For owner saves and their revision guard, see [Workspace file service](../../api/workspace-files/README.md#save-text). The [Linux Strict process provider](../../bundle/web-app/README.md#linux-managed-execution) projects the exact scoped reader and its guarded byte-level writes, directory changes, and renames.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains the design decisions behind the sandbox backend and points at the code that realizes them; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The fence is a policy check in trusted code over a model-controlled path — not a kernel boundary. The operations are the seam's own (open, rename); only the target path is untrusted, so canonicalize-then-contain is the complete answer to this surface. Kernel-grade isolation of untrusted code stays `ctx.shell`'s job.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | `SandboxedFileSystem`: mode fence on `writeText`/`editText`/`patchText`/`deleteFile`/`moveFile`, `sandboxMode` fact |
| [`src/containment.ts`](src/containment.ts) | Ancestor containment check with lexical fast path and identity-based fallback |
| [`src/linux-session-reader.ts`](src/linux-session-reader.ts) | Read-only Session operations, physical root and file checks, and revocation |
| [`src/linux-path-access.ts`](src/linux-path-access.ts) | Descriptor-relative Linux lookup using `openat2` |

### How a mutation is fenced

Each mutation resolves the per-call policy (`danger-full-access` returns the caller's target untouched; `read-only` throws `FS_SANDBOX_DENIED`), then for `workspace-write` re-canonicalizes the target immediately and requires containment under one of the writable roots derived from the single `writableRoots` function — the same set the Seatbelt profile grants, so the fs fence and the bash runner cannot drift. The fresh target is the one mutated, so a symlink ancestor swapped since the tool resolved it is caught.

### Threat model

The residual resolve-to-syscall TOCTOU is narrowed by re-canonicalizing immediately before the write and is accepted for this threat model; a kernel-tight boundary would need `openat2`-class primitives whose portability cost is not worth it here. A denial is a structured `FsError`, not stderr inference — an in-process fence knows exactly what it refused.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package-level contract is not enough. They move from this backend to the shared policy home and the confinement decisions behind it.

- [Filesystem subsystem](../../../docs/subsystems/filesystem.md) — exhaustive provider contract, policy events, and error taxonomy.
- [alakai-fs](../fs/README.md) — the `ctx.fs` contract this backend implements.
- [fs-local](../fs-local/README.md) — the local backend this one extends.
- [sandbox-policy](../../sandbox/sandbox-policy/README.md) — the shared per-session policy resolver this backend requires.
- [Process sandbox subsystem](../../../docs/subsystems/sandbox.md) — modes, per-call policy, and fail-closed errors.
- [Cross-family fs sandbox reference](../../sandbox/sandbox-policy/README.md) — the shared mode fence and its escalation choreography.

-----

<a id="model-experience"></a>
## Model Experience

### Filesystem policy and refusals

#### What the model sees

The policy owner contributes capability-neutral `sandbox:policy` context. Indirectly, `alakai-tool-fs` renders this backend's `FS_SANDBOX_DENIED` refusals as the `[sandbox: file access denied under <mode> mode]` marker plus the same-turn escalation hint.

#### Token effect

The current-policy clause adds a small runtime-context message while this backend is mounted; a denial adds the bounded marker and escalation hint to conversation history.

#### KV Cache effect

A standing-policy change appends an owner-rendered superseding runtime-context snapshot after retained history; operation results remain append-only.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits define when the sandbox backend is a poor fit or needs special operational care. They are current package constraints, not a general sandbox comparison or a task backlog.

- **A policy fence, not a kernel boundary** — the check is trusted code over a model-controlled path, so the residual resolve-to-syscall TOCTOU is narrowed (by the in-place re-canonicalization) but not eliminated; adversarial host processes are out of scope. Kernel-grade isolation of untrusted code stays `ctx.shell`'s.
- **Fence-vs-runner parity is derived from one owner** — the writable set comes from `writableRoots`, shared with the Seatbelt profile; a runner profile that defines its writable set elsewhere would drift.
- **Requires `ctx.sandboxPolicy`** — tools use it to resolve each session policy and the backend uses it for agentless-call fallbacks; the backend does not confine without it composed.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
