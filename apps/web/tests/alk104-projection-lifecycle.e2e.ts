/** Native Linux fixture driven by the live placement grant of a built Web Session. */
import { spawn } from 'node:child_process'
import { link, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold } from './scaffold.ts'

const fixture = fileURLToPath(new URL('./fixtures/alk104-fuse-projection.py', import.meta.url))

it.runIf(process.platform === 'linux' && process.env.ALAKAI_TEST_LINUX_FUSE === '1')(
  'revokes the namespace leader and detached descendant when the built Web Session loses its placement', async () => {
    const app = await launchWebScaffold({})
    onTestFinished(() => app.close())
    const { ctx } = app
    const workspace = await ctx.workspaceRegistry.create(app.workspaceCwd)
    const root = join(workspace.path, 'project-a')
    const sibling = join(workspace.path, 'project-b')
    await mkdir(root)
    await mkdir(sibling)
    await writeFile(join(root, 'inside.txt'), 'synthetic project data')
    const outside = join(sibling, 'outside.txt')
    await writeFile(outside, 'synthetic sibling data')
    await link(outside, join(root, 'hard-link-alias'))

    const { project } = await ctx.workspaceRegistry.addProject(workspace.id, root)
    const { sessionId } = await ctx.sessionController.create({
      placement: { kind: 'project', workspaceId: workspace.id, projectId: project.id },
    })
    const owner = ctx.agents.get(sessionId)
    if (owner === undefined) throw new Error('The placed Agent did not publish')
    const lifetime = new AbortController()
    onTestFinished(() => { lifetime.abort() })
    const authority = await ctx.agents.prepareSessionWorkspaceAuthority(sessionId, lifetime.signal)
    ctx.fs.bindSessionReader(owner, authority)
    const reader = ctx.fs.sessionReader(owner)
    if (reader === undefined) throw new Error('The built filesystem did not bind the Session reader')
    await expect(reader.readText(await reader.resolve('hard-link-alias'))).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    const input = await reader.readText(await reader.resolve('inside.txt'))
    const output = await reader.resolve('published.txt')

    await authority.verify(lifetime.signal)
    const processOwner = spawn('unshare', ['--user', '--map-root-user', '--mount', '--propagation', 'private', '--', 'python3', fixture, input], {
      env: { PATH: process.env.PATH, LC_ALL: 'C' },
      signal: AbortSignal.timeout(30_000),
    })
    const exited = Promise.withResolvers<{ code: number | null; signal: NodeJS.Signals | null }>()
    const ready = Promise.withResolvers<string>()
    const lines: string[] = []
    let stderr = ''
    const stdout = createInterface({ input: processOwner.stdout })
    stdout.on('line', (line) => {
      lines.push(line)
      if (line.startsWith('ready ')) ready.resolve(line.slice('ready '.length))
    })
    processOwner.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk })
    processOwner.once('error', (error) => { stderr += error.message })
    processOwner.once('close', (code, signal) => exited.resolve({ code, signal }))
    const stop = (): void => { processOwner.stdin.end() }
    // A child that exits before a successful write to the control pipe can close its read end first.
    processOwner.stdin.on('error', (error) => { stderr += error.message })
    authority.signal.addEventListener('abort', stop, { once: true })
    onTestFinished(async () => {
      authority.signal.removeEventListener('abort', stop)
      stop()
      await exited.promise
      stdout.close()
    })

    const staged = await Promise.race([ready.promise, exited.promise.then(({ code, signal }) => {
      throw new Error(`Projection exited before readiness (${code ?? signal}). ${stderr}`)
    })])
    expect(staged).toBe('projected update')
    expect(processOwner.exitCode).toBeNull()
    expect(await reader.writeText(output, staged, { kind: 'createIfAbsent' })).toMatchObject({ operation: 'create' })
    await expect(readFile(join(root, 'published.txt'), 'utf8')).resolves.toBe('projected update')

    await workspace.detachSession(sessionId)
    expect(authority.signal.reason).toMatchObject({ reason: 'not-attached' })
    expect({ ...await exited.promise, stderr }).toEqual({ code: 0, signal: null, stderr: '' })
    expect(lines).toEqual(['ready projected update', 'terminated'])
    await expect(authority.verify(lifetime.signal)).rejects.toMatchObject({ reason: 'not-attached' })
    await expect(readFile(outside, 'utf8')).resolves.toBe('synthetic sibling data')
  }, 120_000,
)
