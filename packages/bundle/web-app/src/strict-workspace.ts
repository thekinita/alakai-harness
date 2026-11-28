/** Web Host activation for the Windows MXC text file tools. */
import { realpath, stat } from 'node:fs/promises'
import { win32 } from 'node:path'
import { inspect } from 'node:util'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { WorkspaceIsolationUnavailableError } from '@alakai-harness/alakai-agent'
import type { Agent, SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import { FsError } from '@alakai-harness/alakai-fs'
import { resolveAlakaiHome } from '@alakai-harness/alakai-home-paths'
import { apply as applyFsObservationPolicy } from '@alakai-harness/alakai-fs-observation-policy'
import type {} from '@alakai-harness/alakai-sandbox'
import { NativeToolExecutor } from '@alakai-harness/alakai-tool-executor-native'
import { PtcExecutor } from '@alakai-harness/alakai-tool-executor-ptc'
import { NodePtcRuntime } from '@alakai-harness/alakai-ptc-runtime-node'
import { registerSessionTextTools } from '@alakai-harness/alakai-tool-fs'
import { registerSessionSearchTools } from '@alakai-harness/alakai-tool-fs-search'
import { registerJobTools } from '@alakai-harness/alakai-tool-jobs'
import { Config as workflowToolConfig, registerWorkflowTool } from '@alakai-harness/alakai-tool-workflow'
import PtcWorkflowEngine from '@alakai-harness/alakai-workflow-ptc'
import { prepareWindowsMxcPowerShell, windowsMxcPowerShellConfig } from './strict-pwsh.ts'
import type { WindowsMxcPowerShellConfig } from './strict-pwsh.ts'
import { WindowsStrictSessionJournal } from './strict-session-journal.ts'
import { registerWindowsTypeScriptLsp, windowsTypeScriptLspConfig } from './strict-lsp.ts'
import type { WindowsTypeScriptLspConfig } from './strict-lsp.ts'
import { registerStrictSubagent, strictNodePtcProcess } from './strict-ptc.ts'
import { registerStrictMcp } from './strict-mcp.ts'
import { registerStrictRemoteMcp, resolveStrictRemoteMcp, type StrictRemoteMcpConfig } from './strict-remote-mcp.ts'
import {
  registerStrictExternalFilesystemMcp, validateExternalFilesystemMcp, type ExternalFilesystemMcpConfig,
} from './strict-external-mcp.ts'

/** Host-owned runtime files and limits for the fixed MXC text reader. */
export interface WindowsMxcTextConfig {
  /** Absolute path to the trusted Node executable used by the fixed worker. */
  nodeExecutable: string
  /** Absolute paths outside the Session to the regular library and data files the worker can read. */
  runtimeFiles: string[]
  /** Drive roots that MXC denies by default. Include the Session and runtime drives. */
  deniedVolumes: string[]
  /** Native reader timeout in milliseconds. */
  timeoutMs: number
  /** Total byte limit for native stdout and stderr. */
  maxReadBytes: number
  /** Opt-in PowerShell runtime and limits for Session commands. */
  powerShell?: WindowsMxcPowerShellConfig | null
  /** Opt-in TypeScript language server running inside MXC for each Session query. */
  typeScriptLsp?: WindowsTypeScriptLspConfig | null
  /** Enable fresh Node programs and local child Agents using strictly scoped tool admission. */
  ptc?: boolean
  /** Admit the native local workflow engine in root Sessions that enable PTC. */
  workflows?: boolean
  /** Admit owned jobs for enabled workflow and PowerShell providers. */
  backgroundJobs?: boolean
  /** Admit the built-in read-only MCP file provider over stdio and loopback HTTP. */
  mcp?: boolean
  /** Admit the approved external Filesystem MCP text reader over native stdio or Streamable HTTP. */
  externalFilesystemMcp?: ExternalFilesystemMcpConfig | null
  /** Admit a pinned stateless HTTPS MCP mirror for one canonical Session root. */
  remoteFilesystemMcp?: StrictRemoteMcpConfig | null
}

/** Settings for the Windows MXC text reader. */
export const windowsMxcTextConfig: z<WindowsMxcTextConfig> = z.object({
  nodeExecutable: z.string().required(),
  runtimeFiles: z.array(z.string()).required(),
  deniedVolumes: z.array(z.string()).required(),
  timeoutMs: z.number().required(),
  maxReadBytes: z.number().required(),
  powerShell: z.union([windowsMxcPowerShellConfig, z.const(null)]).default(null),
  typeScriptLsp: z.union([windowsTypeScriptLspConfig, z.const(null)]).default(null),
  ptc: z.boolean().default(false),
  workflows: z.boolean().default(false),
  backgroundJobs: z.boolean().default(false),
  mcp: z.boolean().default(false),
  externalFilesystemMcp: z.union([z.object({
    entryPoint: z.string().required(),
    sha256: z.string().required(),
    manifestSha256: z.string().required(),
    transport: z.union([z.const('stdio'), z.const('http')]).default('stdio'),
  }), z.const(null)]).default(null),
  remoteFilesystemMcp: z.union([z.object({
    root: z.string().required(),
    endpoint: z.string().required(),
    certificate: z.string().required(),
  }), z.const(null)]).default(null),
})

const WORKER = `
const fs = require('node:fs')
const file = process.argv[1]
if (file === '.') {
  if (!fs.statSync('.').isDirectory()) process.exitCode = 1
} else {
  fs.createReadStream(file).on('error', () => { process.exitCode = 1 }).pipe(process.stdout)
}
`

function validateConfig(config: WindowsMxcTextConfig): void {
  if (config.externalFilesystemMcp != null) validateExternalFilesystemMcp(config.externalFilesystemMcp)
  if (config.workflows === true && config.ptc !== true) throw new Error('Strict workflows require strict PTC.')
  if (config.backgroundJobs === true && config.workflows !== true && config.powerShell == null) {
    throw new Error('Strict background jobs require a workflow or PowerShell provider.')
  }
  if (process.platform !== 'win32' || !/^(?:[a-z]:\\)/iu.test(config.nodeExecutable)
    || config.runtimeFiles.some(file => !/^(?:[a-z]:\\)/iu.test(file))
    || config.deniedVolumes.length === 0 || config.deniedVolumes.some(volume => !/^[a-z]:\\$/iu.test(volume))
    || !Number.isSafeInteger(config.timeoutMs) || config.timeoutMs <= 0
    || !Number.isSafeInteger(config.maxReadBytes) || config.maxReadBytes <= 0) {
    throw new Error('web-app: Windows MXC text tools require absolute runtime files, volume roots and positive limits.')
  }
}

function containsFile(root: string, path: string): boolean {
  const relative = win32.relative(root, path)
  return relative === '' || (!win32.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..\\'))
}

/** Mount the Windows provider when the Host explicitly enables its known native runtime.
 * @param ctx - Web runtime owning the activation service and its withdrawal signal.
 * @param config - Host-selected runtime files and native workload limits.
 */
export function installWindowsMxcTextActivation(ctx: Context, config: WindowsMxcTextConfig): void {
  validateConfig(config)
  const mirror = config.remoteFilesystemMcp == null ? undefined : resolveStrictRemoteMcp(config.remoteFilesystemMcp)
  const history = new WindowsStrictSessionJournal(resolveAlakaiHome())
  ctx.inject(['agents', 'fs', 'sandbox', 'tools', 'systemPrompt'], (provider) => {
    const lifetime = new AbortController()
    provider.effect(() => () => { lifetime.abort() }, 'web-app.strictWorkspaceActivation()')
    const files = [config.nodeExecutable, ...config.runtimeFiles]
    const deniedPaths = [...config.deniedVolumes]
    const systemRoot = process.env.SystemRoot
    if (systemRoot === undefined) throw new Error('web-app: Windows MXC requires SystemRoot.')

    provider.provide('strictWorkspaceActivation', {
      signal: lifetime.signal,
      history,
      localChildren: config.ptc === true,
      async prepare(agent: Agent, authority: SessionWorkspaceAuthority): Promise<void> {
        try {
          await history.verifyScope(authority.root, deniedPaths)
          if (!deniedPaths.some(volume => volume.toLowerCase() === win32.parse(authority.root).root.toLowerCase())) {
            throw new Error('The Session volume has no explicit MXC deny policy.')
          }
          const readonlyPaths = [authority.root, ...await Promise.all(files.map(async file => {
            const resolved = await realpath(file)
            if (!(await stat(resolved)).isFile() || containsFile(authority.root, resolved)
              || !deniedPaths.some(volume => volume.toLowerCase() === win32.parse(resolved).root.toLowerCase())) {
              throw new Error('The MXC runtime requires files outside the Session on explicitly denied volumes.')
            }
            return resolved
          }))]
          const executable = readonlyPaths[1]
          if (executable === undefined) throw new Error('The MXC Node executable is unavailable.')
          const readPinnedText = async (path: string, signal: AbortSignal): Promise<string> => {
            try {
              const output = await provider.sandbox.runWindowsProcessContainer({
                authority, argv: [executable, '--eval', WORKER, '--', path],
                readonlyPaths, writablePaths: [], deniedPaths, enumeratePaths: [],
                environment: {
                  SystemRoot: systemRoot, WINDIR: systemRoot,
                  LOCALAPPDATA: authority.root, TEMP: authority.root, TMP: authority.root,
                },
                timeoutMs: config.timeoutMs, maxOutputBytes: config.maxReadBytes,
              }, signal)
              if (output.exitCode !== 0 || output.timedOut) throw new Error('The native text reader did not complete.')
              return Buffer.from(output.stdout).toString('utf8')
            } catch (cause: unknown) {
              signal.throwIfAborted()
              authority.signal.throwIfAborted()
              throw new FsError('The Windows Session text reader could not complete inside MXC.', 'FS_SANDBOX_DENIED', { cause })
            }
          }
          const powerShell = config.powerShell
          const programTools = config.ptc === true && agent.session.header.parentSession === undefined
          const workflows = programTools && config.workflows === true
          const backgroundJobs = config.backgroundJobs === true && (workflows || powerShell != null)
          const services = ['fs', 'tools', 'systemPrompt', 'subprocess', 'workingDirectory']
          if (powerShell != null || config.typeScriptLsp != null || programTools
            || config.mcp === true || config.externalFilesystemMcp != null) services.push('sandbox')
          if (programTools) services.push('ptcRuntime', 'subagents', 'sandboxPolicy')
          if (backgroundJobs) services.push('jobs')
          if (powerShell != null) {
            if (provider.get('sandboxPolicy') === undefined) {
              throw new Error('MXC PowerShell requires the Session permission service.')
            }
            services.push('sandboxPolicy')
          }
          await agent.ctx.inject(services, async scoped => {
            applyFsObservationPolicy(scoped)
            scoped.fs.bindSessionReader(agent, { ...authority, readPinnedText })
            const reader = scoped.fs.sessionReader(agent)
            if (reader === undefined || (await reader.stat(await reader.resolve('.')))?.type !== 'directory') {
              throw new Error('The Session filesystem root cannot be pinned.')
            }
            await readPinnedText('.', authority.signal)
            const pwsh = powerShell == null ? []
              : await prepareWindowsMxcPowerShell(scoped, agent, authority, powerShell, readonlyPaths.slice(2), deniedPaths, systemRoot, backgroundJobs)
            const lsp = config.typeScriptLsp == null ? [] : [await registerWindowsTypeScriptLsp(
              scoped, authority, reader, config.typeScriptLsp, readonlyPaths.slice(2), deniedPaths, systemRoot,
            )]
            const runtime = programTools ? scoped.ptcRuntime : undefined
            if (programTools && (!(runtime instanceof NodePtcRuntime) || runtime.retainsState)) {
              throw new Error('Strict PTC requires the stock, non-retained Node provider.')
            }
            const ptc = runtime === undefined ? undefined : new PtcExecutor(scoped, {}, undefined, runtime)
            if (runtime instanceof NodePtcRuntime) runtime.bindStrictProcess(scoped, agent, await strictNodePtcProcess(
              scoped, authority, executable, readonlyPaths.slice(2), deniedPaths, systemRoot,
            ))
            const children = ptc === undefined ? [] : [registerStrictSubagent(scoped, agent, authority)]
            const jobs = backgroundJobs ? registerJobTools(scoped, { completionDelivery: 'quiet' }) : []
            const mcpGrant = {
              executable, runtimeFiles: readonlyPaths.slice(2), deniedPaths, systemRoot,
              timeoutMs: config.timeoutMs, maxReadBytes: config.maxReadBytes,
            }
            const mcp = config.mcp === true ? await registerStrictMcp(scoped, agent, authority, reader, mcpGrant) : []
            const externalMcp = config.externalFilesystemMcp == null ? [] : [await registerStrictExternalFilesystemMcp(
              scoped, agent, authority, mcpGrant, config.externalFilesystemMcp,
            )]
            const remoteMcp = mirror === undefined ? [] : registerStrictRemoteMcp(scoped, agent, authority, reader, mirror, mcpGrant)
            const workflow = []
            if (workflows && runtime !== undefined) {
              const workflowScope = scoped.isolate('workflowEngine')
              workflow.push(registerWorkflowTool(workflowScope, workflowToolConfig({ enableRunInBackground: backgroundJobs }), {
                engine: new PtcWorkflowEngine(workflowScope, PtcWorkflowEngine.Config({}), { parent: agent, authority, runtime }),
                authority,
              }))
            }
            const executor = ptc ?? new NativeToolExecutor(scoped)
            scoped.tools.setExecutor(executor)
            scoped.tools.bindSessionTools(executor, [
              ...registerSessionTextTools(scoped), ...registerSessionSearchTools(scoped), ...pwsh, ...lsp, ...children, ...jobs, ...workflow,
              ...mcp, ...externalMcp, ...remoteMcp,
            ], authority, ptc?.sessionTransport())
          })
        } catch (error: unknown) {
          authority.signal.throwIfAborted()
          console.warn('alakai web: could not prepare the strict Windows Session tools', inspect(error, { depth: 2 }))
          throw new WorkspaceIsolationUnavailableError()
        }
      },
    })
  })
}
