/** Node PTC provider with uniform admission and configurable evaluation and process ownership. */
import { Context } from '@deepseek-ai/cordis'
import { PtcRuntime } from '@alakai-harness/alakai-ptc-runtime'
import type { PtcProgramFormat, PtcRunRequest, PtcRunResult, PtcRunSpec } from '@alakai-harness/alakai-ptc-runtime'
import type { SandboxMode } from '@alakai-harness/alakai-sandbox'
import type {} from '@alakai-harness/alakai-sandbox-policy'
import type {} from '@alakai-harness/alakai-fs'
import type { Agent } from '@alakai-harness/alakai-agent'
import { resolveLaunch } from './launch.ts'
import { NodeConfig, validateConfig } from './config.ts'
import { createExecution } from './execution.ts'
import { PolicyProcesses } from './policy-processes.ts'
import type { Config, ResolvedConfig } from './config.ts'
import type { StrictNodePtcProcess } from './strict-process.ts'
export type { Config } from './config.ts'
export type { LaunchConfig } from './launch.ts'
export type { StrictNodePtcProcess } from './strict-process.ts'

interface LiveRun { controller: AbortController; finished: Promise<void> }

/** Node execution under file policy, with optional owner-scoped retained memory. */
export class NodePtcRuntime extends PtcRuntime {
  static inject = ['fs', 'subprocess', 'sandbox', 'sandboxPolicy']
  static Config = NodeConfig
  readonly language = 'typescript'
  readonly isolation = 'process'
  private readonly execution: ReturnType<typeof createExecution>
  private readonly processes: PolicyProcesses

  override get programFormat(): PtcProgramFormat { return this.execution.mode.format }
  override get retainsState(): boolean { return this.execution.mode.retainsState }
  override get executionInstructions(): string { return this.execution.mode.executionInstructions }
  private readonly config: ResolvedConfig
  private readonly live = new Set<LiveRun>()
  private readonly strictSpecs = new WeakMap<PtcRunSpec, StrictNodePtcProcess>()
  private readonly strictProcesses = new WeakMap<Agent, StrictNodePtcProcess>()
  private disposed = false

  constructor(ctx: Context, config: Config) {
    super(ctx)
    this.config = { ...config, launch: resolveLaunch(config.launch) } as ResolvedConfig
    validateConfig(this.config)
    this.processes = new PolicyProcesses(ctx)
    this.execution = createExecution(ctx, this.config, this.processes)
    ctx.effect(() => async () => {
      this.disposed = true
      const active = [...this.live]
      for (const run of active) run.controller.abort('runtime disposed')
      const results = await Promise.allSettled([this.execution.dispose(), ...active.map(run => run.finished)])
      const failed = results.find(result => result.status === 'rejected')
      if (failed?.status === 'rejected') throw failed.reason
    }, 'Node ptc-runtime cleanup')
  }

  override get sandboxMode(): SandboxMode | undefined { return this.ctx.sandboxPolicy.defaultMode }

  override release(owner: object): Promise<void> {
    return this.execution.release(owner)
  }

  override get timeout(): { defaultMs: number; maxMs: number } {
    return { defaultMs: Math.min(this.config.timeoutMs, this.config.maxTimeoutMs), maxMs: this.config.maxTimeoutMs }
  }

  /**
   * Resolve directory, deadline and file policy for the selected execution mode.
   * @param request - Program, bindings, optional cwd/deadline, and resolved authority.
   * @returns Complete execution inputs with a capped numeric budget or an explicit null deadline.
   * @throws When the Host requires unavailable strict Workspace isolation.
   */
  resolve(request: PtcRunRequest): PtcRunSpec {
    if (this.disposed) {
      const source = this.retainsState ? 'persistent PTC' : 'ptc-runtime-node'
      throw new Error(`${source}: resolve after disposal`)
    }
    const strict = this.strictProcess(request.stateOwner)
    const spec = this.execution.resolve(request)
    if (strict !== undefined) {
      if (spec.cwd !== strict.authority.root || spec.timeoutMs === null || this.retainsState
        || this.config.launch.kind !== 'node-script' || this.config.launch.bootstrapPath !== undefined
        || spec.sandboxPolicy?.additionalWritableRoots?.length) throw new Error('Unsupported strict Node PTC execution options')
      this.strictSpecs.set(spec, strict)
    }
    return spec
  }

  /**
   * Bind a Host-verified launcher to exactly one Agent scope before publication.
   * @param ctx - Owning Agent scope for this registration.
   * @param agent - Exact Agent permitted to use the launcher.
   * @param launcher - Verified native launcher and authority.
   */
  bindStrictProcess(ctx: Context, agent: Agent, launcher: StrictNodePtcProcess): void {
    ctx.effect(() => {
      if (this.strictProcesses.has(agent)) throw new Error('Strict Node PTC launcher is already bound')
      this.strictProcesses.set(agent, launcher)
      return () => { this.strictProcesses.delete(agent) }
    }, 'ptc-runtime-node.bindStrictProcess()')
  }

  private strictProcess(owner: object | undefined): StrictNodePtcProcess | undefined {
    const agents = this.ctx.get('agents', false)
    if (agents?.requiresStrictExecution() !== true) return undefined
    const agent = agents.currentInitiator()
    const strict = agent === undefined ? undefined : this.strictProcesses.get(agent)
    if (agent === undefined || agent !== owner || agents.get(agent.id) !== agent
      || strict === undefined || agents.strictAuthority(agent) !== strict.authority) agents.assertExecutionAvailable()
    return strict
  }

  /**
   * Run a resolved program under the configured execution mode.
   * Session mode changes cancel admitted calls before process launch as well as active programs.
   * @param spec - Inputs returned by resolve for the configured mode.
   * @returns Logs, JSON completion or failure; retained processes remain until release or invalidation.
   * @throws When the Host requires unavailable strict Workspace isolation.
   */
  async run(spec: PtcRunSpec): Promise<PtcRunResult> {
    if (this.disposed) throw new Error('ptc-runtime-node: run after disposal')
    const strict = this.strictProcess(spec.stateOwner)
    if (strict !== undefined) {
      if (this.strictSpecs.get(spec) !== strict || spec.cwd !== strict.authority.root) {
        throw new Error('Strict Node PTC requires a freshly resolved Session request')
      }
      this.strictSpecs.delete(spec)
    }
    const controller = new AbortController()
    const completion = Promise.withResolvers<void>()
    const unregister = spec.sandboxPolicy === undefined ? undefined : this.processes.register(spec.sandboxPolicy, async () => {
      controller.abort(new Error('sandbox mode changed'))
      await completion.promise
    })
    const live = { controller, finished: completion.promise }
    this.live.add(live)
    try {
      await this.processes.wait(spec.sandboxPolicy?.sessionId)
      // Disposal can begin while a previous policy's process cleanup is pending.
      // oxlint-disable-next-line typescript/no-unnecessary-condition
      if (this.disposed) throw new Error(`${this.retainsState ? 'persistent PTC' : 'ptc-runtime-node'}: run after disposal`)
      const signal = AbortSignal.any([controller.signal, ...spec.signal === undefined ? [] : [spec.signal],
        ...strict === undefined ? [] : [strict.authority.signal]])
      await strict?.authority.verify(signal)
      const result = await this.execution.run({ ...spec, signal }, strict)
      await strict?.authority.verify(signal)
      return result
    } finally {
      unregister?.()
      this.live.delete(live)
      completion.resolve()
    }
  }
}

export default NodePtcRuntime
