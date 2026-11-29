/** Opt-in Linux Strict Session composition for privately owned managed storage. */
import { realpath } from 'node:fs/promises'
import { inspect } from 'node:util'
import type { Context } from '@deepseek-ai/cordis'
import type { ManagedBrowserTerminal } from '@alakai-harness/alakai-api-terminal-controller'
import type {} from '@alakai-harness/alakai-sandbox-policy'
import z from '@deepseek-ai/schemastery'
import { WorkspaceIsolationUnavailableError, type Agent, type SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import { resolveAlakaiHome } from '@alakai-harness/alakai-home-paths'
import { apply as applyFsObservationPolicy } from '@alakai-harness/alakai-fs-observation-policy'
import { NativeToolExecutor } from '@alakai-harness/alakai-tool-executor-native'
import { registerSessionTextTools } from '@alakai-harness/alakai-tool-fs'
import { registerSessionSearchTools } from '@alakai-harness/alakai-tool-fs-search'
import { StrictSessionJournal } from './strict-session-journal.ts'
import { linuxImageCommand, LinuxSessionRuntime, verifyLinuxImage } from './strict-linux-runtime.ts'
import { registerLinuxTools, verifyLinuxProcessScope } from './strict-linux-tools.ts'
import { registerLinuxLsp } from './strict-linux-lsp.ts'
import { managedBrowserTerminal } from './strict-linux-browser-terminal.ts'

interface LinuxLanguageServer {
  /** Absolute language server executable inside the runtime. */
  executable: string
  /** Fixed administrator-configured argument list. */
  args: string[]
}

/** Native runtime configuration for a dedicated Linux Strict Web Host. */
export interface LinuxManagedConfig {
  /** Trusted root image, separate from Harness home and the managed backing tree. */
  runtimeDirectory: string
  /** Absolute Bash path inside the trusted runtime image. */
  bash: string
  /** Foreground command deadline and cap. */
  timeoutMs: number
  /** Maximum lifetime for each retained terminal. */
  retainedLifetimeMs: number
  /** Combined output cap per workload. */
  maxOutputBytes: number
  /** Trusted TypeScript language server in the image. */
  languageServer?: LinuxLanguageServer | null
}

/** Runtime image and workload limits for Linux Strict. */
export const linuxManagedConfig: z<LinuxManagedConfig> = z.object({
  runtimeDirectory: z.string().required(),
  bash: z.string().default('/bin/bash'),
  timeoutMs: z.number().min(1).max(2_147_483_647).step(1).default(60_000),
  retainedLifetimeMs: z.number().min(1).max(2_147_483_647).step(1).default(600_000),
  maxOutputBytes: z.number().min(16_384).max(32 * 1024 * 1024).step(1).default(2 * 1024 * 1024),
  languageServer: z.union([z.object({ executable: z.string().required(), args: z.array(z.string()).required() }), z.const(null)])
    .default(null),
})

/**
 * Register the native Linux activation path alongside the shipped Web Host.
 * @param ctx - Web Host context owning activation.
 * @param config - trusted managed runtime configuration.
 */
export function installLinuxManagedActivation(ctx: Context, config: LinuxManagedConfig): void {
  if (process.platform !== 'linux') throw new Error('Linux managed execution requires a Linux Host.')
  const home = resolveAlakaiHome()
  const history = new StrictSessionJournal(home)
  ctx.inject(['agents', 'fs', 'sandboxPolicy', 'tools', 'systemPrompt', 'subprocess', 'workingDirectory'], async (provider) => {
    const backing = provider.fs.managedStorageRoot
    if (backing === undefined || !provider.agents.strictWorkspaceIsolation) {
      throw new Error('Linux managed execution requires a dedicated Strict Host and a private managed backing tree.')
    }
    const physicalHome = await realpath(home)
    if (backing === physicalHome || backing.startsWith(physicalHome + '/') || physicalHome.startsWith(backing + '/')) {
      throw new Error('Managed backing storage must be separate from Harness home.')
    }
    const image = await verifyLinuxImage(config.runtimeDirectory, [backing, physicalHome])
    const bash = await linuxImageCommand(image, config.bash)
    const languageServer = config.languageServer == null ? undefined
      : [await linuxImageCommand(image, config.languageServer.executable), ...config.languageServer.args] as const
    const lifetime = new AbortController()
    const terminals = new WeakMap<Agent, ManagedBrowserTerminal>()
    provider.effect(() => () => { lifetime.abort() }, 'web-app.linuxManagedActivation()')
    provider.provide('strictWorkspaceHistory', history)
    provider.provide('managedBrowserTerminals', { get: owner => terminals.get(owner) })
    provider.provide('strictWorkspaceActivation', {
      signal: lifetime.signal,
      history,
      async prepare(agent: Agent, authority: SessionWorkspaceAuthority): Promise<void> {
        try {
          await agent.ctx.inject(['agents', 'fs', 'sandboxPolicy', 'tools', 'systemPrompt', 'subprocess', 'workingDirectory'],
            async (scoped) => {
              scoped.fs.bindSessionReader(agent, authority)
              const files = scoped.fs.managedProcessFiles(agent)
              if (files === undefined) throw new Error('The scoped filesystem cannot export a managed process projection.')
              const resolvePolicy = () => scoped.sandboxPolicy.resolve({ session: agent.session })
              const runtime = new LinuxSessionRuntime(image, authority, files, resolvePolicy)
              scoped.effect(() => () => runtime.close(), 'web-app.linuxSessionRuntime()')
              scoped.on('session/event', (session, event) => {
                if (session === agent.session && event.type === 'sandbox/mode') runtime.permissionChanged()
              })
              await verifyLinuxProcessScope(runtime, bash, authority.signal)
              scoped.effect(() => {
                terminals.set(agent, managedBrowserTerminal(runtime, bash, config))
                return () => { terminals.delete(agent) }
              }, 'web-app.linuxManagedBrowserTerminal()')
              applyFsObservationPolicy(scoped)
              const executor = new NativeToolExecutor(scoped)
              scoped.tools.setExecutor(executor)
              scoped.tools.bindSessionTools(executor, [
                ...registerSessionTextTools(scoped),
                ...registerSessionSearchTools(scoped),
                ...registerLinuxTools(scoped, runtime, bash, config),
                ...languageServer === undefined ? [] : [registerLinuxLsp(scoped, authority, files.reader, runtime, languageServer, config)],
              ], authority)
            })
        } catch (error: unknown) {
          authority.signal.throwIfAborted()
          console.warn('alakai web: could not prepare a strict Linux Session', inspect(error, { depth: 3 }))
          throw new WorkspaceIsolationUnavailableError()
        }
      },
    })
  })
}
