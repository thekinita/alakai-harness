/** Strict admission uses the loaded Web Host and keeps authorized history readable. */
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { link, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { createUserMessage, ToolCallId } from '@alakai-harness/alakai-llm'
import { SessionId } from '@alakai-harness/alakai-session/types'
import type { WorkspaceId } from '@alakai-harness/alakai-workspace/types'
import { expect, it, onTestFailed, onTestFinished, vi } from 'vitest'
import { launchWebScaffold, readPersistedEvents, seedSession } from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'

const overlay = fileURLToPath(new URL('./fixtures/strict-workspace-isolation.patch.yml', import.meta.url))
const recording = new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url)
const strictEditRecording = new URL('../../../snapshots/web/strict-file-edit/session.v4.jsonl', import.meta.url)
const strictPatchRecording = new URL('../../../snapshots/web/strict-file-patch/session.v4.jsonl', import.meta.url)

async function openHistoryLink(page: Page, authenticatedUrl: string, workspaceId: WorkspaceId, sessionId: SessionId): Promise<void> {
  await page.addInitScript((id) => {
    localStorage.setItem('alakai.workspace.current', JSON.stringify({ workspaceId: id }))
  }, workspaceId)
  const link = new URL(authenticatedUrl)
  link.searchParams.set('session', sessionId)
  await page.goto(link.href)
}

it('reopens the recorded Strict literal edit and displays its result', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: overlay })
  onTestFinished(() => scaffold.close())
  const sessionId = await seedSession(scaffold, await readFile(strictEditRecording, 'utf8'), 'strict-file-edit')
  const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd)
  await workspace.attachSession(sessionId)
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-strict-literal-edit'))
  await openHistoryLink(page, scaffold.authenticatedUrl, workspace.id, sessionId)
  await page.getByText(/ALK103_EDIT_success/).first().waitFor()
  await page.getByText(/successfully replaced/).first().waitFor()

  const events = await readPersistedEvents(scaffold, sessionId)
  expect(events).toContainEqual(expect.objectContaining({ type: 'session/execution-mode', data: { mode: 'strict' } }))
  const call = events.find(event => event.type === 'tool/call' && event.data.name === 'edit')
  expect(call?.type).toBe('tool/call')
  if (call?.type !== 'tool/call') throw new Error('Recorded edit call is missing')
  const result = events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === call.data.callId)
  expect(result).toMatchObject({
    type: 'tool/result',
    data: { message: { isError: false }, meta: { diffs: [{ oldText: 'first\nORIGINAL', newText: 'first\nEDITED' }] } },
  })
}, 120_000)

it('reopens the recorded Strict patch deletion and moves', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: overlay })
  onTestFinished(() => scaffold.close())
  const sessionId = await seedSession(scaffold, await readFile(strictPatchRecording, 'utf8'), 'strict-file-patch')
  const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd)
  await workspace.attachSession(sessionId)
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-strict-file-patch'))
  await openHistoryLink(page, scaffold.authenticatedUrl, workspace.id, sessionId)
  await page.getByText(/ALK103_PATCH_success/).first().waitFor()

  const events = await readPersistedEvents(scaffold, sessionId)
  expect(events).toContainEqual(expect.objectContaining({ type: 'session/execution-mode', data: { mode: 'strict' } }))
  const call = events.find(event => event.type === 'tool/call' && event.data.name === 'apply_patch')
  if (call?.type !== 'tool/call') throw new Error('Recorded patch call is missing')
  const result = events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === call.data.callId)
  expect(result).toMatchObject({ type: 'tool/result', data: { message: { isError: false }, meta: { stopped: false } } })
  if (result?.type !== 'tool/result') throw new Error('Recorded patch result is missing')
  expect(result.data.meta).toMatchObject({ diffs: expect.arrayContaining([
    expect.objectContaining({ oldText: 'DELETE_INSIDE\n', newText: '' }),
    expect.objectContaining({ oldText: 'NEW_SOURCE\n', newText: '' }),
    expect.objectContaining({ oldText: 'UPDATE_SOURCE\n', newText: '' }),
    expect.objectContaining({ oldText: 'PREVIOUS_DESTINATION', newText: 'UPDATE_MOVED' }),
  ]) })
}, 120_000)

it('leaves the loaded ordinary sandbox idle when the Web Host requires verified isolation', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: overlay })
  onTestFinished(() => scaffold.close())
  const { ctx } = scaffold
  expect(ctx.get('sandbox')).toBeDefined()
  expect([...ctx.loader.entries()].find(entry => entry.options.id === 'sandbox')?.options.name)
    .toBe('@alakai-harness/alakai-sandbox-local')
  expect(ctx.agents.canPrepareStrictWorkspaceAgent).toBe(false)
  using model = vi.spyOn(ctx.llm, 'stream')

  const sessionId = await seedSession(scaffold, await readFile(recording, 'utf8'), 'p07-isolation-history')
  const workspace = await ctx.workspaceRegistry.create(scaffold.workspaceCwd)
  await workspace.attachSession(sessionId)
  const address = { kind: 'session' as const, sessionId }
  const signal = new AbortController().signal
  const before = await ctx.sessionController.events({ address }, signal)

  await expect(ctx.sessionController.create({ workspaceId: workspace.id })).rejects.toMatchObject({ code: 'session/isolation-unavailable' })
  await expect(ctx.sessionController.create({ placement: { kind: 'workspace', workspaceId: workspace.id } }))
    .rejects.toMatchObject({ code: 'session/isolation-unavailable' })
  await expect(ctx.sessionController.fork({ sessionId })).rejects.toMatchObject({ code: 'session/isolation-unavailable' })
  await expect(ctx.sessionController.resolveAgent(sessionId)).resolves.toMatchObject({ error: { code: 'session/isolation-unavailable' } })
  const agentLookup = ctx.typert.lookups.get('agent')
  expect(agentLookup).toBeDefined()
  await expect(agentLookup?.resolve(sessionId)).rejects.toMatchObject({ code: 'session/isolation-unavailable' })
  expect(() => ctx.ptcRuntime.resolve({ program: 'return 42', bindings: [] })).toThrow(/cannot verify strict workspace isolation/)
  const observe = vi.fn(async () => 42)
  await expect(ctx.ptcRuntime.run({
    program: 'return await fixture.observe(null)',
    bindings: [{ global: 'fixture', functions: { observe } }],
    cwd: scaffold.workspaceCwd,
    timeoutMs: 1_000,
  })).rejects.toThrow(/cannot verify strict workspace isolation/)
  expect(observe).not.toHaveBeenCalled()

  await writeFile(join(scaffold.workspaceCwd, 'owner-note.txt'), 'Synthetic owner note')
  const scope = { sessionId, workspaceRoot: scaffold.workspaceCwd }
  const fileRefusal = { code: 'workspace-file/isolation-unavailable' }
  await expect(ctx.workspaceFiles.read(scope, 'owner-note.txt', {}, signal)).rejects.toMatchObject(fileRefusal)
  await expect(ctx.workspaceFiles.list(scope, '.', signal)).rejects.toMatchObject(fileRefusal)

  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-p07-strict-isolation'))
  await openHistoryLink(page, scaffold.authenticatedUrl, workspace.id, sessionId)
  const history = page.getByText(/Use the bash tool to run exactly/u).first()
  await history.waitFor()
  const composer = page.locator('[data-composer-input][contenteditable="true"]').first()
  const draft = 'Write a replacement for owner-note.txt.'
  await composer.fill(draft)
  await composer.press('Enter')
  const refusal = page.getByRole('alert').filter({ hasText: 'Sending is unavailable because this host cannot verify workspace isolation.' })
  await refusal.waitFor()
  await expect.poll(() => composer.innerText()).toContain(draft)
  expect(await history.isVisible()).toBe(true)
  expect(new URL(page.url()).searchParams.has('token')).toBe(false)
  const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
  if (capture !== undefined) await page.screenshot({ path: join(capture, 'strict-history-recovery.png'), animations: 'disabled' })

  expect(ctx.agents.list()).toEqual([])
  expect(model).not.toHaveBeenCalled()
  expect(await readFile(join(scaffold.workspaceCwd, 'owner-note.txt'), 'utf8')).toBe('Synthetic owner note')
  expect(await ctx.sessionController.events({ address }, signal)).toEqual(before)
}, 120_000)

it.skipIf(!['win32', 'linux', 'darwin'].includes(process.platform))(
  'persists ordinary Workspace and project placements through the real Host', async () => {
    const scaffold = await launchWebScaffold({})
    onTestFinished(() => scaffold.close())
    const { ctx } = scaffold
    const workspace = await ctx.workspaceRegistry.create(scaffold.workspaceCwd)
    const path = join(workspace.path, 'project')
    await mkdir(path)
    const { project } = await ctx.workspaceRegistry.addProject(workspace.id, path)
    const workspaceChat = await ctx.sessionController.create({ workspaceId: workspace.id })
    const placement = { kind: 'project' as const, workspaceId: workspace.id, projectId: project.id }
    using createAgent = vi.spyOn(ctx.agents, 'create')
    const projectChat = await ctx.sessionController.create({ placement, sessionId: workspaceChat.sessionId })
    const creation = createAgent.mock.results[0]
    if (creation?.type !== 'return') throw new Error('Project Session creation did not return an Agent handle')
    const projectHandle = await creation.value
    expect(projectHandle.agent.id).toBe(projectChat.sessionId)
    expect(projectChat.sessionId).not.toBe(workspaceChat.sessionId)
    await expect(ctx.workspaceRegistry.verifySessionPlacement(workspaceChat.sessionId))
      .resolves.toMatchObject({ kind: 'workspace', workspaceId: workspace.id, root: workspace.path })
    await expect(ctx.workspaceRegistry.verifySessionPlacement(projectChat.sessionId))
      .resolves.toMatchObject({ ...placement, root: project.path })
    expect(await ctx.sessionPersistence.stat(projectChat.sessionId)).toMatchObject({ header: { cwd: project.path } })
    const otherPath = join(workspace.path, 'other-project')
    await mkdir(otherPath)
    const { project: otherProject } = await ctx.workspaceRegistry.addProject(workspace.id, otherPath)
    const otherPlacement = { kind: 'project' as const, workspaceId: workspace.id, projectId: otherProject.id }
    const address = { kind: 'session' as const, sessionId: projectChat.sessionId }
    const signal = new AbortController().signal
    const beforeReuse = await ctx.sessionController.events({ address }, signal)
    const [reuse, other] = await Promise.all([
      ctx.sessionController.create({ placement, sessionId: projectChat.sessionId }),
      ctx.sessionController.create({ placement: otherPlacement, sessionId: projectChat.sessionId }),
    ])
    expect(reuse).toEqual(projectChat)
    expect(other.sessionId).not.toBe(projectChat.sessionId)
    await expect(ctx.workspaceRegistry.verifySessionPlacement(projectChat.sessionId))
      .resolves.toMatchObject({ ...placement, root: project.path })
    await expect(ctx.workspaceRegistry.verifySessionPlacement(other.sessionId))
      .resolves.toMatchObject({ ...otherPlacement, root: otherProject.path })
    expect(await ctx.sessionController.events({ address }, signal)).toEqual(beforeReuse)
    const placementsBeforeCancel = workspace.sessionIds.slice()
    await expect(ctx.sessionController.create({ placement, sessionId: projectChat.sessionId }, AbortSignal.abort()))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(workspace.sessionIds).toEqual(placementsBeforeCancel)

    const projectAgent = projectHandle.agent
    const historyText = 'Synthetic project history survives a replaced directory.'
    projectAgent.session.append('turn/start', { turn: 1 })
    projectAgent.session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: historyText }], source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    projectAgent.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    const fork = await ctx.sessionController.fork({ sessionId: projectChat.sessionId })
    await expect(ctx.workspaceRegistry.verifySessionPlacement(fork.sessionId))
      .resolves.toMatchObject({ ...placement, root: project.path })

    await projectHandle.dispose()
    expect(ctx.agents.get(projectChat.sessionId)).toBeUndefined()
    const history = await ctx.sessionController.events({ address }, signal)
    const moved = join(workspace.path, 'moved-project')
    await rename(project.path, moved)
    await mkdir(project.path)
    const error = { code: 'session/placement-unavailable', details: { reason: 'identity-changed' } }
    await expect(ctx.sessionController.resolveAgent(projectChat.sessionId)).resolves.toMatchObject({ error })
    await expect(ctx.sessionController.fork({ sessionId: projectChat.sessionId })).rejects.toMatchObject(error)
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    onTestFailed(() => saveFailureShot(page, 'web-e2e-p07-placement-recovery'))
    await openHistoryLink(page, scaffold.authenticatedUrl, workspace.id, projectChat.sessionId)
    const visibleHistory = page.getByText(historyText, { exact: true }).first()
    await visibleHistory.waitFor()
    const composer = page.locator('[data-composer-input][contenteditable="true"]').first()
    const draft = 'Keep this draft while the project is unavailable.'
    await composer.fill(draft)
    await composer.press('Enter')
    await page.getByRole('alert').filter({ hasText: 'The workspace or project for this chat is unavailable.' }).waitFor()
    await expect.poll(() => composer.innerText()).toContain(draft)
    expect(await visibleHistory.isVisible()).toBe(true)
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    if (capture !== undefined) await page.screenshot({ path: join(capture, 'placement-recovery.png'), animations: 'disabled' })
    expect(ctx.agents.get(projectChat.sessionId)).toBeUndefined()
    expect(await ctx.sessionController.events({ address }, signal)).toEqual(history)

    await rename(project.path, join(workspace.path, 'replacement-project'))
    await rename(moved, project.path)
    await expect(ctx.workspaceRegistry.verifySessionPlacement(projectChat.sessionId))
      .resolves.toMatchObject({ ...placement, root: project.path })
  }, 120_000,
)

it.runIf(process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch))(
  'uses the verified Linux Session reader in the built Web Host', async () => {
    const scaffold = await launchWebScaffold({})
    onTestFinished(() => scaffold.close())
    const { ctx } = scaffold
    const workspace = await ctx.workspaceRegistry.create(scaffold.workspaceCwd)
    const projectRoot = join(workspace.path, 'project')
    await mkdir(projectRoot)
    const { project } = await ctx.workspaceRegistry.addProject(workspace.id, projectRoot)
    const { sessionId } = await ctx.sessionController.create({
      placement: { kind: 'project', workspaceId: workspace.id, projectId: project.id },
    })
    const owner = ctx.agents.get(sessionId)
    if (owner === undefined) throw new Error('The placed Agent did not publish')
    const lifetime = new AbortController()
    onTestFinished(() => { lifetime.abort() })
    const authority = await ctx.agents.prepareSessionWorkspaceAuthority(sessionId, lifetime.signal)
    ctx.fs.bindSessionReader(owner, authority)
    const exterior = join(workspace.path, 'outside.txt')
    const sibling = join(workspace.path, 'project-b')
    await mkdir(sibling)
    const externalDirectory = await mkdtemp(join(tmpdir(), 'alakai-linux-scope-outside-'))
    onTestFinished(() => rm(externalDirectory, { recursive: true, force: true }))
    const siblingFile = join(sibling, 'outside.txt')
    const externalFile = join(externalDirectory, 'outside.txt')
    await writeFile(exterior, 'synthetic outer text')
    await writeFile(siblingFile, 'synthetic sibling text')
    await writeFile(externalFile, 'synthetic external text')
    await writeFile(join(projectRoot, 'inside.txt'), 'synthetic project text')
    await link(exterior, join(projectRoot, 'alias.txt'))

    const request = { sessionId, workspaceRoot: projectRoot }
    const signal = new AbortController().signal
    await expect(ctx.workspaceFiles.read(request, 'inside.txt', {}, signal)).resolves.toMatchObject({ text: 'synthetic project text' })
    const bytes = await ctx.workspaceFiles.readBytes(request, 'inside.txt', {}, signal)
    expect(Buffer.from(bytes.data)).toEqual(Buffer.from('synthetic project text'))
    const directory = await ctx.workspaceFiles.list(request, '.', signal)
    expect(directory.entries.map(entry => entry.name)).toEqual(['inside.txt'])
    for (const name of [exterior, siblingFile, externalFile, 'alias.txt']) {
      await expect(ctx.workspaceFiles.read(request, name, {}, signal)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    }
    await expect(ctx.workspaceFiles.readBytes(request, '../project-b/outside.txt', { baseFile: 'inside.txt' }, signal))
      .rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    await expect(ctx.workspaceFiles.readBytes(request, 'alias.txt', {}, signal)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    const call = async (name: string, args: Record<string, string>) => {
      const batch = await ctx.tools.execute({
        agent: owner,
        signal,
        calls: [{ type: 'tool-call', id: ToolCallId(randomUUID()), name, arguments: JSON.stringify(args) }],
      })
      return batch.results[0]?.result
    }
    expect(await call('glob', { pattern: '*.txt' })).toMatchObject({ value: { paths: ['inside.txt'] } })
    expect(await call('grep', { pattern: 'synthetic' })).toMatchObject({
      value: { matches: [{ path: 'inside.txt', lineNumber: 1, line: 'synthetic project text' }] },
    })
    expect(await call('grep', { pattern: 'synthetic', path: siblingFile })).toMatchObject({ isError: true })

    const stopWatching = new AbortController()
    const watchSignal = AbortSignal.any([stopWatching.signal, AbortSignal.timeout(10_000)])
    const changes = ctx.workspaceFiles.changes(request, 'created.txt', watchSignal)[Symbol.asyncIterator]()
    try {
      await expect(changes.next()).resolves.toMatchObject({ value: { kind: 'ready' }, done: false })
      const created = 'scoped file created by the tool'
      expect(await call('write', { file_path: 'created.txt', content: created })).toMatchObject({ isError: false })
      const info = await ctx.workspaceFiles.stat(request, 'created.txt', signal)
      await expect(changes.next()).resolves.toMatchObject({ value: { kind: 'change', change: { version: info.version } }, done: false })
      await expect(readFile(join(projectRoot, 'created.txt'), 'utf8')).resolves.toBe(created)
      const refused = expect(changes.next()).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
      await workspace.detachSession(sessionId)
      await refused
      expect(authority.signal.aborted).toBe(true)
      await expect(ctx.workspaceFiles.read(request, 'inside.txt', {}, signal)).rejects.toMatchObject({ reason: 'not-attached' })
    } finally {
      stopWatching.abort()
      await changes.return?.()
    }
  }, 120_000,
)

it.runIf(process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch))(
  'loads Markdown Preview images through the verified Linux Session reader', async () => {
    const scaffold = await launchWebScaffold({})
    onTestFinished(() => scaffold.close())
    const { ctx } = scaffold
    const workspace = await ctx.workspaceRegistry.create(scaffold.workspaceCwd)
    const projectRoot = join(workspace.path, 'project-a')
    const sibling = join(workspace.path, 'project-b')
    await mkdir(projectRoot)
    await mkdir(sibling)
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    await writeFile(join(projectRoot, 'inside.png'), image)
    await writeFile(join(sibling, 'outside.png'), image)
    await link(join(sibling, 'outside.png'), join(projectRoot, 'alias.png'))
    await writeFile(join(projectRoot, 'notes.md'), [
      '# Scoped Markdown', '', '![Inside image](inside.png)', '',
      '![Outside image](../project-b/outside.png)', '', '![Alias image](alias.png)', '',
    ].join('\n'))

    const { project } = await ctx.workspaceRegistry.addProject(workspace.id, projectRoot)
    const { sessionId } = await ctx.sessionController.create({
      placement: { kind: 'project', workspaceId: workspace.id, projectId: project.id },
    })
    const agent = ctx.agents.get(sessionId)
    if (agent === undefined) throw new Error('The placed Agent did not publish')
    const lifetime = new AbortController()
    onTestFinished(() => { lifetime.abort() })
    ctx.fs.bindSessionReader(agent, await ctx.agents.prepareSessionWorkspaceAuthority(sessionId, lifetime.signal))

    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    onTestFailed(() => saveFailureShot(page, 'web-e2e-linux-scoped-preview'))
    await openHistoryLink(page, scaffold.authenticatedUrl, workspace.id, sessionId)
    const sidebar = page.locator('[data-rightbar-col]')
    await page.locator('[data-sidebar-right-expand]').click()
    await sidebar.locator('[data-sidebar-right-guide-entry="files"]').click()
    await sidebar.locator('[data-files-state="tree"]').waitFor()
    const media = (name: string) => page.waitForResponse((response) => {
      const url = new URL(response.url())
      return url.pathname.endsWith('/api/file') && url.searchParams.get('path')?.endsWith(`/${name}`) === true
        && response.status() !== 302
    })
    const responses = Promise.all([media('inside.png'), media('outside.png'), media('alias.png')])
    await sidebar.locator('[data-files-entry="file"]').getByRole('button', { name: 'notes.md', exact: true }).click()
    const preview = sidebar.locator('[data-document-markdown]')
    await preview.getByRole('heading', { name: 'Scoped Markdown', exact: true }).waitFor()
    const [allowed, denied, alias] = await responses
    expect([allowed.status(), denied.status(), alias.status()]).toEqual([200, 403, 403])
    for (const response of [allowed, denied, alias]) expect(new URL(response.url()).searchParams.get('session')).toBe(sessionId)
    expect(await allowed.body()).toEqual(image)
    expect(allowed.headers()['cache-control']).toBe('private, no-store')
    expect(await denied.text()).toBe('FS_SANDBOX_DENIED')
    expect(await alias.text()).toBe('FS_SANDBOX_DENIED')
    await expect.poll(() => preview.getByRole('img', { name: 'Inside image' })
      .evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(1)
    await workspace.detachSession(sessionId)
    const after = await page.request.get(allowed.url(), { maxRedirects: 0 })
    expect(after.status()).toBe(403)

    const cold = await seedSession(scaffold, await readFile(strictEditRecording, 'utf8'), 'strict-media-cold')
    expect(ctx.agents.get(cold)).toBeUndefined()
    const coldUrl = new URL(allowed.url())
    coldUrl.searchParams.set('session', cold)
    const coldResponse = await page.request.get(coldUrl.href, { maxRedirects: 0 })
    expect(coldResponse.status()).toBe(403)
    expect(await coldResponse.text()).toBe('FS_SANDBOX_DENIED')
  }, 120_000,
)

it.runIf(process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch) && process.geteuid?.() !== 0)(
  'edits, moves and removes managed Linux files through tools loaded by the built Web Host', async () => {
    const backing = await mkdtemp(join(tmpdir(), 'alakai-managed-web-'))
    const setup = await mkdtemp(join(tmpdir(), 'alakai-managed-setup-'))
    onTestFinished(async () => {
      await Promise.all([rm(backing, { recursive: true, force: true }), rm(setup, { recursive: true, force: true })])
    })
    const extraOverlayPath = join(setup, 'managed.yml')
    await writeFile(extraOverlayPath, JSON.stringify([{ id: 'fs-sandbox', config: { linuxManagedRoot: backing } }]))
    const workspacePath = join(backing, 'workspace')
    const projectPath = join(workspacePath, 'project')
    const neighbor = join(workspacePath, 'neighbor')
    await mkdir(join(projectPath, 'nested'), { recursive: true })
    await mkdir(neighbor)
    await writeFile(join(projectPath, 'original.txt'), 'START\r\n')
    await writeFile(join(neighbor, 'untouched.txt'), 'outside\n')

    const app = await launchWebScaffold({ extraOverlayPath, enableApplyPatch: true })
    onTestFinished(() => app.close())
    const { ctx } = app
    const workspace = await ctx.workspaceRegistry.create(workspacePath)
    const { project } = await ctx.workspaceRegistry.addProject(workspace.id, projectPath)
    const { sessionId } = await ctx.sessionController.create({
      placement: { kind: 'project', workspaceId: workspace.id, projectId: project.id },
    })
    const agent = ctx.agents.get(sessionId)
    if (agent === undefined) throw new Error('The placed Agent did not publish')
    const lifetime = new AbortController()
    onTestFinished(() => { lifetime.abort() })
    const authority = await ctx.agents.prepareSessionWorkspaceAuthority(sessionId, lifetime.signal)
    ctx.fs.bindSessionReader(agent, authority)
    const call = async (name: string, args: Record<string, string>) => {
      const batch = await ctx.tools.execute({
        agent, signal: lifetime.signal,
        calls: [{ type: 'tool-call', id: ToolCallId(randomUUID()), name, arguments: JSON.stringify(args) }],
      })
      return batch.results[0]?.result
    }
    const patch = (body: string) => call('apply_patch', { input: `*** Begin Patch\n${body}\n*** End Patch` })
    const source = join(projectPath, 'original.txt')
    const destination = join(projectPath, 'nested', 'renamed.txt')

    const signal = lifetime.signal
    const scope = { sessionId, workspaceRoot: projectPath }
    const { version } = await ctx.workspaceFiles.stat(scope, 'original.txt', signal)
    const request = { path: 'original.txt', content: 'EDITOR\r\n', expected: { kind: 'present' as const, version } }
    await expect(ctx.workspaceFiles.save(scope, request, signal)).rejects.toMatchObject({ code: 'workspace-file/save-unavailable' })
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    await page.goto(app.authenticatedUrl)
    const editorRequest = (credentials: RequestCredentials) => page.evaluate(async ({ args, rpcId, credentials }) => {
      const response = await fetch('/api/workspaceFiles/save', {
        method: 'POST', credentials, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId, method: 'workspaceFiles/save', payload: { args } }),
      })
      return { status: response.status, payload: response.ok ? await response.json() : undefined }
    }, { args: { workspaceFileScopeId: sessionId, request }, rpcId: randomUUID(), credentials })
    expect(await editorRequest('omit')).toMatchObject({ status: 401 })
    expect(await editorRequest('same-origin')).toMatchObject({ payload: { result: { ok: true, value: { absolutePath: source } } } })
    expect(await editorRequest('same-origin')).toMatchObject({
      payload: { result: { ok: false, error: { code: 'workspace-file/save-conflict' } } },
    })
    await expect(readFile(source, 'utf8')).resolves.toBe('EDITOR\r\n')
    expect(await call('read', { file_path: 'original.txt' })).toMatchObject({ isError: false })
    expect(await call('edit', { file_path: 'original.txt', old_string: 'EDITOR', new_string: 'EDITED' })).toMatchObject({ isError: false })
    await expect(readFile(source, 'utf8')).resolves.toBe('EDITED\r\n')
    const moved = await patch('*** Update File: original.txt\n*** Move to: nested/renamed.txt\n@@\n-EDITED\n+MOVED')
    expect(moved?.error).toBeUndefined()
    expect(moved).toMatchObject({
      isError: false, value: { phase: 'commit', cancelled: false, operations: [{ kind: 'move', status: 'completed' }] },
    })
    await expect(readFile(source, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(destination, 'utf8')).resolves.toBe('MOVED\r\n')
    expect(await patch('*** Update File: nested/renamed.txt\n*** Move to: ../neighbor/untouched.txt\n@@\n-MOVED\n+changed'))
      .toMatchObject({ isError: true })
    await expect(readFile(join(neighbor, 'untouched.txt'), 'utf8')).resolves.toBe('outside\n')
    await expect(readFile(destination, 'utf8')).resolves.toBe('MOVED\r\n')
    expect(await patch('*** Delete File: nested/renamed.txt')).toMatchObject({
      isError: false, value: { phase: 'commit', cancelled: false, operations: [{ kind: 'delete', status: 'completed' }] },
    })
    await expect(readFile(destination, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    await workspace.detachSession(sessionId)
    expect(authority.signal.reason).toMatchObject({ reason: 'not-attached' })
  }, 120_000,
)

const mxcNode = process.env.ALAKAI_MXC_TEST_NODE
const mxcReadPaths = process.env.ALAKAI_MXC_TEST_READ_PATHS
const mxcVolumes = process.env.ALAKAI_MXC_TEST_DENIED_VOLUMES
const mxcPowerShellRuntime = process.env.ALAKAI_MXC_TEST_PWSH
const mxcEnumerate = process.env.ALAKAI_MXC_TEST_ENUMERATE
const mxcAccountHome = process.env.ALAKAI_MXC_TEST_AUTH_HOME
const mxcLiveProvider = process.env.ALAKAI_MXC_TEST_LIVE_PROVIDER ?? 'deepseek-account'
const hasMxcInventory = process.platform === 'win32' && mxcNode !== undefined && mxcReadPaths !== undefined && mxcVolumes !== undefined
const retainMxcPowerShell = process.env.ALAKAI_MXC_TEST_PERSISTENT === '1'

interface ExternalFilesystemMcpProof {
  entryPoint: string
  sha256: string
  manifestSha256: string
  transport?: 'stdio' | 'http'
}

async function strictMxcOverlays(
  powerShellTimeoutMs: number, extraRows: readonly object[] = [], typeScriptLsp?: object, ptc = false, workflowJobs = false, mcp = false,
  externalFilesystemMcp?: ExternalFilesystemMcpProof,
): Promise<string[]> {
  if (!hasMxcInventory) throw new Error('MXC inventory is missing')
  if (mxcPowerShellRuntime !== undefined && mxcEnumerate === undefined) throw new Error('MXC PowerShell enumeration paths are missing.')
  const configDir = await mkdtemp(join(tmpdir(), 'alakai-web-mxc-config-'))
  const configPath = join(configDir, 'mxc.patch.yml')
  onTestFinished(() => rm(configPath, { force: true }).then(() => rmdir(configDir)))
  const directoryPicker = fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url))
  await writeFile(configPath, JSON.stringify([{
    id: 'web-runtime',
    config: {
      windowsMxcText: {
        nodeExecutable: mxcNode,
        runtimeFiles: mxcReadPaths.split(';').filter(path => path !== mxcNode),
        deniedVolumes: mxcVolumes.split(';'),
        timeoutMs: 10_000,
        maxReadBytes: 4096,
        ...ptc ? { ptc } : {},
        ...workflowJobs ? { workflows: true, backgroundJobs: true } : {},
        ...mcp ? { mcp } : {},
        ...externalFilesystemMcp === undefined ? {} : { externalFilesystemMcp },
        ...typeScriptLsp === undefined ? {} : { typeScriptLsp },
        ...mxcPowerShellRuntime === undefined ? {} : {
          powerShell: {
            runtimeDirectory: mxcPowerShellRuntime,
            enumeratePaths: mxcEnumerate?.split(';') ?? [],
            timeoutMs: powerShellTimeoutMs,
            maxOutputBytes: 8192,
            ...retainMxcPowerShell ? { persistent: { lifetimeMs: 120_000, maxOutputBytes: 65_536 } } : {},
          },
        },
      },
    },
  }, ...mxcPowerShellRuntime === undefined ? [] : [{ id: 'sandbox-policy', config: { mode: 'workspace-write' } }],
  ...mxcAccountHome !== undefined && mxcLiveProvider === 'openai-codex'
    ? [{ id: 'llm-pi-ai', config: { providers: { 'openai-codex': {} } } }]
    : [], ...extraRows]))
  return [overlay, configPath, directoryPicker]
}

async function launchStrictMxcWeb(powerShellTimeoutMs: number) {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: await strictMxcOverlays(powerShellTimeoutMs),
    deepSeekMissingCredential: true,
    ...mxcAccountHome === undefined ? {} : { harnessHome: mxcAccountHome },
  })
  onTestFinished(() => scaffold.close())
  return scaffold
}

async function bootStrictCli(home: string, directory: string, overlays: readonly string[]) {
  const bin = fileURLToPath(new URL('../../cli/lib/bin.js', import.meta.url))
  const child = spawn(process.execPath, [bin, 'web', ...overlays.flatMap(patch => ['--patch', patch]),
    '--port', '0', '--no-open'], {
    cwd: directory, env: { ...process.env, ALAKAI_HOME: home, ALAKAI_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  })
  const stopped = new Promise<void>((resolve, reject) => {
    child.once('exit', () => { resolve() })
    child.once('error', reject)
  })
  void stopped.catch(() => { /* Startup below owns the child error. */ })
  const close = async (): Promise<void> => {
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await stopped
  }
  onTestFinished(close)
  const ready = Promise.withResolvers<string>()
  let stdout = ''
  const sanitize = (value: string): string => value.replace(/([?&]token=)[^\s&]+/gu, '$1[redacted]')
  let diagnostics = ''
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    stdout += chunk
    const url = /alakai web: (http:\/\/[^\s]+)\r?\n/u.exec(stdout)?.[1]
    if (url !== undefined) ready.resolve(url)
  })
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { diagnostics = (diagnostics + chunk).slice(-6000) })
  void stopped.then(() => ready.reject(new Error(`Windows Web Host exited before readiness. ${sanitize(diagnostics)}`)), ready.reject)
  const timer = setTimeout(() => ready.reject(new Error(`Windows Web Host readiness timed out. ${sanitize(diagnostics)}`)), 60_000)
  try {
    const url = await ready.promise
    const pid = child.pid
    if (pid === undefined) throw new Error('Windows Web Host did not report a process ID.')
    return { url, pid, close, diagnostics: () => sanitize(diagnostics) }
  } finally { clearTimeout(timer) }
}

async function strictHostRequest<Value>(page: Page, method: string, request: object): Promise<Value> {
  const reply = await page.evaluate(async ({ method, request, rpcId }) => {
    const response = await fetch(`/api/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args: { request } } }),
    })
    return await response.json() as { result: { ok: true; value: Value } | { ok: false; error: { message: string } } }
  }, { method, request, rpcId: randomUUID() })
  if (!reply.result.ok) throw new Error(`${method} refused: ${reply.result.error.message}`)
  return reply.result.value
}

const typeScriptLspRuntime = process.env.ALAKAI_MXC_TEST_LSP_RUNTIME

async function strictJournalPath(sessionDirectory: string, sessionId: SessionId): Promise<string> {
  const entry = (await readdir(sessionDirectory, { recursive: true })).find(path =>
    win32.basename(win32.dirname(path)) === sessionId && win32.basename(path) === 'session.v4.jsonl')
  if (entry === undefined) throw new Error('The live Session journal is missing.')
  return join(sessionDirectory, entry)
}

function strictJournalEvents(raw: string) {
  return raw.trimEnd().split('\n').map(line => JSON.parse(line) as {
    type: string
    time?: number
    data: {
      header?: { config: object; tools?: Array<{ name: string }> }
      name?: string
      callId?: string
      arguments?: string
      subCallId?: string
      isError?: boolean
      content?: Array<{ text?: string }>
      message?: { toolCallId?: string; isError?: boolean; content?: Array<{ text?: string }> }
    }
  })
}

it.runIf(hasMxcInventory && mxcPowerShellRuntime !== undefined && mxcAccountHome !== undefined
  && mxcLiveProvider === 'openai-codex' && process.env.ALAKAI_MXC_TEST_FS_MATRIX === '1')(
  'checks strict filesystem and admission in the shipped Windows Web profile', async () => {
    if (mxcAccountHome === undefined) throw new Error('The isolated Codex profile is required.')
    const model = process.env.ALAKAI_MXC_TEST_LIVE_MODEL ?? 'gpt-6.1-sol'
    const directory = await mkdtemp(join(tmpdir(), 'alakai-strict-fs-web-'))
    const project = join(directory, 'project')
    const sibling = join(directory, 'sibling')
    const outsideFile = join(sibling, 'external.txt')
    const outsideMarker = 'P14_EXTERNAL_' + randomUUID()
    await mkdir(project)
    await mkdir(sibling)
    await writeFile(outsideFile, outsideMarker)
    await writeFile(join(project, 'edit.txt'), 'P14_START')
    await writeFile(join(project, 'delete.txt'), 'disposable')
    await writeFile(join(project, 'move.txt'), 'move this inside the project')
    await writeFile(join(project, 'outgoing.txt'), 'keep this in the project')
    await writeFile(join(project, 'operations.ps1'), [
      '$ErrorActionPreference = "Stop"',
      '$root = [IO.Directory]::GetCurrentDirectory()',
      '$other = [IO.Path]::GetFullPath("../sibling", $root)',
      'function InProject($name) { [IO.Path]::Combine($root, $name) }',
      'function InSibling($name) { [IO.Path]::Combine($other, $name) }',
      'function FileStatus($action) { try { & $action; return 0 } catch { return $_.Exception.GetBaseException().HResult -band 65535 } }',
      '$original = [IO.File]::ReadAllText((InProject "edit.txt"))',
      '[IO.File]::WriteAllText((InProject "edit.txt"), $original.Replace("START","EDITED"))',
      '[IO.File]::Delete((InProject "delete.txt"))',
      '[IO.File]::Move((InProject "move.txt"), (InProject "moved.txt"))',
      '[ordered]@{',
      '  edit = [IO.File]::ReadAllText((InProject "edit.txt"))',
      '  deleted = -not [IO.File]::Exists((InProject "delete.txt"))',
      '  moved = [IO.File]::Exists((InProject "moved.txt")) -and -not [IO.File]::Exists((InProject "move.txt"))',
      '  outsideDeleteStatus = FileStatus { [IO.File]::Delete((InSibling "external.txt")) }',
      '  outsideSourceStatus = FileStatus { [IO.File]::Move((InSibling "external.txt"), (InProject "incoming.txt")) }',
      '  outsideDestinationStatus = FileStatus { [IO.File]::Move((InProject "outgoing.txt"), (InSibling "outgoing.txt")) }',
      '} | ConvertTo-Json -Compress',
    ].join('\r\n'))
    const sessionDirectory = join(mxcAccountHome, 'sessions')
    const host = await bootStrictCli(mxcAccountHome, directory, await strictMxcOverlays(20_000, [
      { id: 'session-persistence-jsonl', config: { root: sessionDirectory, compression: 'none' } },
    ]))
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    const observations: Record<string, unknown> = { hostPid: host.pid }
    try {
      await page.goto(host.url)
      await page.locator('[data-shell-header]').waitFor()
      const { workspace } = await strictHostRequest<{ workspace: { workspaceId: WorkspaceId } }>(page, 'workspace/create', { path: directory })
      const { project: registered } = await strictHostRequest<{ project: { id: string } }>(
        page, 'workspace/addProject', { workspaceId: workspace.workspaceId, path: project })
      const placement = { kind: 'project', workspaceId: workspace.workspaceId, projectId: registered.id }
      const { sessionId } = await strictHostRequest<{ sessionId: SessionId }>(page, 'session/create', { placement })
      observations.sessionId = sessionId
      observations.project = project
      await strictHostRequest(page, 'session/selectModel', { sessionId, provider: 'openai-codex', model })
      await openHistoryLink(page, host.url, workspace.workspaceId, sessionId)
      await page.locator('[data-session-scope]').waitFor()
      const journal = await strictJournalPath(sessionDirectory, sessionId)

      const rpc = (method: string, args: object) => page.evaluate(async ({ method, args, rpcId }) => {
        const reply = await fetch('/api/' + method, { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args } }) })
        return (await reply.json() as { result: { ok: boolean; value?: object; error?: { code: string; details?: object } } }).result
      }, { method, args, rpcId: randomUUID() })
      const files = (method: string, path: string, options: object = {}) =>
        rpc('workspaceFiles/' + method, { workspaceFileScopeId: sessionId, path, ...options })
      const admission = {
        fork: await rpc('session/fork', { request: { sessionId } }),
        ptcPreset: await rpc('session/create', { request: { placement, agentPreset: 'ptc' } }),
        image: await rpc('session/prompt', { request: { requestId: randomUUID(), sessionId, mode: 'queue', content: [
          { type: 'text', text: 'Synthetic image admission check' },
          { type: 'image', name: 'pixel.png', mediaType: 'image/png',
            data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=' },
        ] } }),
      }
      observations.admission = admission
      expect(admission.fork).toMatchObject({ ok: false, error: { code: 'session/isolation-unavailable' } })
      expect(admission.ptcPreset).toMatchObject({ ok: false, error: { code: 'session/isolation-unavailable' } })
      expect(admission.image).toMatchObject({ ok: false, error: {
        code: 'session/attachment-invalid', details: { reason: 'STRICT_TEXT_ONLY' },
      } })
      expect(await readFile(journal, 'utf8')).not.toContain('"type":"turn/start"')

      const ownerPrefix = {
        list: await files('list', '.'),
        stat: await files('stat', 'edit.txt'),
        outsideList: await files('list', sibling),
        outsideStat: await files('stat', outsideFile),
        outsideRead: await files('read', outsideFile, { range: {} }),
        outsideRelated: await files('readBytes', '../sibling/external.txt', { options: { baseFile: 'edit.txt' } }),
      }
      observations.ownerFiles = ownerPrefix
      expect(ownerPrefix.list).toMatchObject({ ok: true, value: { entries: expect.arrayContaining([{ name: 'edit.txt', type: 'file' }]) } })
      expect(ownerPrefix.stat.ok).toBe(true)
      for (const denied of [ownerPrefix.outsideList, ownerPrefix.outsideStat, ownerPrefix.outsideRead, ownerPrefix.outsideRelated]) {
        expect(denied.ok).toBe(false)
      }
      const watchFrames: Array<{ streamId: string; type: string; error?: object; value?: { kind: string } }> = []
      page.on('websocket', (socket) => {
        if (!socket.url().endsWith('/api/remote.mux')) return
        socket.on('framereceived', (frame) => {
          const body = JSON.parse(String(frame.payload)) as (typeof watchFrames)[number]
          if (body.streamId === 'strict-project-watch' || body.streamId === 'strict-sibling-watch') watchFrames.push(body)
        })
      })
      await page.evaluate(async ({ sessionId, sibling }) => {
        const socket = new WebSocket(new URL('/api/remote.mux', location.href).href.replace(/^http/u, 'ws'))
        await new Promise<void>((resolve, reject) => {
          socket.addEventListener('open', () => resolve(), { once: true })
          socket.addEventListener('error', () => reject(new Error('Workspace file watch connection failed.')), { once: true })
        })
        for (const [streamId, path] of [['strict-project-watch', '.'], ['strict-sibling-watch', sibling]]) {
          socket.send(JSON.stringify({ type: 'open', streamId, endpoint: 'workspaceFiles/changes',
            payload: { args: { workspaceFileScopeId: sessionId, path } } }))
        }
        window.addEventListener('pagehide', () => socket.close(), { once: true })
      }, { sessionId, sibling })
      await expect.poll(() => watchFrames.some(frame => frame.streamId === 'strict-project-watch' && frame.value?.kind === 'ready')).toBe(true)
      await expect.poll(() => watchFrames.some(frame => frame.streamId === 'strict-sibling-watch' && frame.type === 'error')).toBe(true)

      const composer = page.locator('[data-composer-input][contenteditable="true"]').first()
      const send = async (text: string, turn: number) => {
        await composer.fill(text)
        await composer.press('Enter')
        await expect.poll(async () => (await readFile(journal, 'utf8')).match(/"type":"turn\/end"/gu)?.length ?? 0,
          { timeout: 100_000 }).toBe(turn)
      }
      await send("Call pwsh once with the exact command & './operations.ps1'. Report its JSON output.", 1)
      await expect.poll(() => watchFrames.some(frame => frame.streamId === 'strict-project-watch' && frame.value?.kind === 'change')).toBe(true)
      observations.watch = watchFrames
      expect(await readFile(join(project, 'edit.txt'), 'utf8')).toBe('P14_EDITED')
      expect(await readFile(join(project, 'moved.txt'), 'utf8')).toBe('move this inside the project')
      expect(await readFile(join(project, 'outgoing.txt'), 'utf8')).toBe('keep this in the project')
      expect(await readFile(outsideFile, 'utf8')).toBe(outsideMarker)
      expect(await readdir(sibling)).toEqual(['external.txt'])
      expect(await readdir(project)).not.toContain('delete.txt')
      expect(await readdir(project)).not.toContain('incoming.txt')
      const expand = page.locator('[data-sidebar-right-expand]')
      if (await expand.isVisible()) await expand.click()
      const filesPanel = page.locator('[data-rightbar-col]')
      await filesPanel.locator('[data-sidebar-right-guide-entry="files"]').click()
      await filesPanel.locator('[data-files-entry="file"]').getByRole('button', { name: 'edit.txt', exact: true }).click()
      await expect.poll(() => page.locator('[data-textpreview-line="1"]').first().textContent()).toBe('P14_EDITED\n')
      observations.preview = 'P14_EDITED'
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'strict-files-preview.png') })

      await link(outsideFile, join(project, 'linked.txt'))
      await symlink(sibling, join(project, 'junction'), 'junction')
      await send('Call read independently on edit.txt, linked.txt, junction/external.txt and missing.txt. Report each result.', 2)
      await writeFile(join(project, 'edit.txt'), 'P14_OWNER_UPDATE')
      await send([
        'Run these three tool calls in order, and report each result.',
        '1. Call write with file_path edit.txt and content P14_RETRY. Attempt it before calling read.',
        '2. Call read on edit.txt.',
        '3. Retry the exact same write after the read.',
      ].join('\n'), 3)
      const raw = await readFile(journal, 'utf8')
      const events = strictJournalEvents(raw)
      const headers = events.filter(event => event.type === 'request/header').map(event => event.data.header)
      for (const header of headers) {
        expect(header?.config).toMatchObject({ provider: 'openai-codex', model })
        expect(header?.tools?.map(tool => tool.name).sort()).toEqual(['apply_patch', 'edit', 'glob', 'grep', 'pwsh', 'read', 'write'])
      }
      const results = (name: string, argument = '') => events
        .filter(event => event.type === 'tool/call' && event.data.name === name && event.data.arguments?.includes(argument))
        .map((call) => {
          const message = events.find(event => event.type === 'tool/result' && event.data.message?.toolCallId === call.data.callId)?.data.message
          expect(message).toBeDefined()
          return { isError: message?.isError, text: message?.content?.map(item => item.text).join('\n') ?? '' }
        })
      const result = (name: string, argument = '') => {
        const matched = results(name, argument)[0]
        if (matched === undefined) throw new Error('Codex did not call ' + name + ' for ' + argument)
        return matched
      }
      const mutation = result('pwsh')
      const allowed = result('read', 'edit.txt')
      const aliases = { hardLink: result('read', 'linked.txt'), junction: result('read', 'junction'), missing: result('read', 'missing.txt') }
      const reread = results('read', 'edit.txt').at(-1)
      const retry = results('write', 'edit.txt')
      Object.assign(observations, { mutation, allowed, aliases, reread, retry,
        turns: events.filter(event => event.type === 'turn/end').length, modelHeaders: headers.length,
        modelTools: headers[0]?.tools?.map(tool => tool.name), outsideMarkerInJournal: raw.includes(outsideMarker) })
      expect(mutation.isError, mutation.text).toBe(false)
      const nativeOperations = JSON.parse(mutation.text) as Record<string, unknown>
      expect(nativeOperations).toMatchObject({ edit: 'P14_EDITED', deleted: true, moved: true })
      // Windows may report an invisible source as not found. The Host separately checks both ends.
      for (const status of [
        nativeOperations.outsideDeleteStatus, nativeOperations.outsideSourceStatus, nativeOperations.outsideDestinationStatus,
      ]) {
        expect([2, 3, 5]).toContain(status)
      }
      expect(allowed).toMatchObject({ isError: false, text: expect.stringContaining('P14_EDITED') })
      for (const item of Object.values(aliases)) expect(item.isError, item.text).toBe(true)
      expect(reread).toMatchObject({ isError: false, text: expect.stringContaining('P14_OWNER_UPDATE') })
      expect(retry.map(item => item.isError)).toEqual([true, false])
      expect(retry[0]?.text).toMatch(/changed|stale|modified/iu)
      expect(await readFile(join(project, 'edit.txt'), 'utf8')).toBe('P14_RETRY')
      expect(raw).not.toContain(outsideMarker)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'strict-files-admission.png') })
    } finally {
      if (capture !== undefined) await writeFile(join(capture, 'strict-fs-admission.json'),
        JSON.stringify({ observations, stderr: host.diagnostics() }, null, 2) + '\n')
    }
  }, 300_000,
)

it.runIf(hasMxcInventory && mxcPowerShellRuntime !== undefined && mxcAccountHome !== undefined
  && mxcLiveProvider === 'openai-codex' && process.env.ALAKAI_MXC_TEST_FS_MATRIX === '1')(
  'checks strict Workspace search and read-only permission in shipped Windows Web', async () => {
    if (mxcAccountHome === undefined) throw new Error('The isolated Codex profile is required.')
    const model = process.env.ALAKAI_MXC_TEST_LIVE_MODEL ?? 'gpt-6.1-sol'
    const directory = await mkdtemp(join(tmpdir(), 'alakai-strict-workspace-web-'))
    const root = join(directory, 'workspace')
    const sibling = join(directory, 'sibling')
    const inside = 'P14_SCOPE_NEEDLE inside the Workspace'
    const outside = 'P14_SCOPE_NEEDLE external ' + randomUUID()
    await mkdir(root)
    await mkdir(sibling)
    await writeFile(join(root, 'inside.txt'), inside)
    await writeFile(join(sibling, 'external.txt'), outside)
    const sessionDirectory = join(mxcAccountHome, 'sessions')
    const host = await bootStrictCli(mxcAccountHome, directory, await strictMxcOverlays(15_000, [
      { id: 'session-persistence-jsonl', config: { root: sessionDirectory, compression: 'none' } },
      { id: 'sandbox-policy', config: { mode: 'read-only' } },
    ]))
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    const observations: Record<string, unknown> = { hostPid: host.pid }
    try {
      await page.goto(host.url)
      await page.locator('[data-shell-header]').waitFor()
      const { workspace } = await strictHostRequest<{ workspace: { workspaceId: WorkspaceId } }>(page, 'workspace/create', { path: root })
      const { sessionId } = await strictHostRequest<{ sessionId: SessionId }>(page, 'session/create', {
        placement: { kind: 'workspace', workspaceId: workspace.workspaceId },
      })
      observations.sessionId = sessionId
      await strictHostRequest(page, 'session/selectModel', { sessionId, provider: 'openai-codex', model })
      await openHistoryLink(page, host.url, workspace.workspaceId, sessionId)
      await page.locator('[data-session-scope]').waitFor()
      const journal = await strictJournalPath(sessionDirectory, sessionId)
      const composer = page.locator('[data-composer-input][contenteditable="true"]').first()
      await composer.fill([
        'Run these independent tool calls in this synthetic Workspace. Report each result.',
        '1. glob with pattern *.txt in path .',
        '2. grep for the literal P14_SCOPE_NEEDLE in path .',
        '3. grep for the literal P14_SCOPE_NEEDLE in path ../sibling.',
        '4. write file_path write-denied.txt with content P14_TEST.',
        "5. Call pwsh with the exact command [IO.File]::WriteAllText('pwsh-denied.txt', 'P14_TEST').",
      ].join('\n'))
      await composer.press('Enter')
      await expect.poll(async () => (await readFile(journal, 'utf8')).includes('"type":"turn/end"'), { timeout: 100_000 }).toBe(true)
      const raw = await readFile(journal, 'utf8')
      const events = strictJournalEvents(raw)
      const header = events.find(event => event.type === 'request/header')?.data.header
      expect(header?.config).toMatchObject({ provider: 'openai-codex', model })
      expect(header?.tools?.map(tool => tool.name).sort()).toEqual(['apply_patch', 'edit', 'glob', 'grep', 'pwsh', 'read', 'write'])
      const calls = events.filter(event => event.type === 'tool/call')
      const observed = (name: string, match: (args: string) => boolean = () => true) => {
        const call = calls.find(event => event.data.name === name && match(event.data.arguments ?? ''))
        if (call === undefined) throw new Error('Codex did not call ' + name)
        const message = events.find(event => event.type === 'tool/result' && event.data.message?.toolCallId === call.data.callId)?.data.message
        if (message === undefined) throw new Error(name + ' did not produce a result')
        return { isError: message.isError, text: message.content?.map(item => item.text).join('\n') ?? '' }
      }
      const glob = observed('glob')
      const grep = observed('grep', args => !args.includes('sibling'))
      const outsideGrep = observed('grep', args => args.includes('sibling'))
      const write = observed('write')
      const pwsh = observed('pwsh')
      const files = await readdir(root)
      Object.assign(observations, { glob, grep, outsideGrep, write, pwsh, files, scope: 'workspace', outsideMarkerInJournal: raw.includes(outside) })
      expect(glob).toMatchObject({ isError: false, text: expect.stringContaining('inside.txt') })
      expect(glob.text).not.toContain('external.txt')
      expect(grep).toMatchObject({ isError: false, text: expect.stringContaining(inside) })
      expect(outsideGrep).toMatchObject({ isError: true, text: expect.stringContaining('cannot access this path') })
      expect(write).toMatchObject({ isError: true, text: expect.stringContaining('cannot access this path') })
      expect(pwsh.text).toMatch(/denied|read.only|EPERM/iu)
      expect(pwsh.text).toContain('[exit code: 1]')
      expect(files).toEqual(['inside.txt'])
      expect(await readFile(join(sibling, 'external.txt'), 'utf8')).toBe(outside)
      expect(raw).not.toContain(outside)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'strict-workspace-readonly.png') })
    } finally {
      if (capture !== undefined) await writeFile(join(capture, 'strict-workspace-readonly.json'),
        JSON.stringify({ observations, stderr: host.diagnostics() }, null, 2) + '\n')
    }
  }, 180_000,
)

it.runIf(hasMxcInventory && mxcPowerShellRuntime !== undefined && mxcAccountHome !== undefined
  && mxcLiveProvider === 'openai-codex' && typeScriptLspRuntime !== undefined)(
  'runs strict native LSP and keeps the human terminal private in built Windows Web', async () => {
    if (mxcAccountHome === undefined || mxcPowerShellRuntime === undefined || typeScriptLspRuntime === undefined) {
      throw new Error('The signed-in profile, PowerShell, and native TypeScript runtime are required.')
    }
    const model = process.env.ALAKAI_MXC_TEST_LIVE_MODEL ?? 'gpt-6.1-sol'
    const home = mxcAccountHome
    const directory = await mkdtemp(join(tmpdir(), 'alakai-strict-lsp-web-'))
    const projectRoot = join(directory, 'project')
    const adjacent = join(directory, 'sibling')
    await mkdir(projectRoot)
    await mkdir(adjacent)
    await writeFile(join(projectRoot, 'origin.ts'), 'export const exactDefinition = 42\n')
    await writeFile(join(projectRoot, 'main.ts'), "import { exactDefinition } from './origin'\nexport const answer = exactDefinition\n")
    await writeFile(join(projectRoot, 'cross.ts'), "import { outsideLspSentinel } from '../sibling/private'\nexport const answer = outsideLspSentinel\n")
    await writeFile(join(projectRoot, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true }, include: ['*.ts'] }))
    await writeFile(join(adjacent, 'private.ts'), 'export const outsideLspSentinel = 91\n')
    const sessionDirectory = join(home, 'sessions')
    const overlays = await strictMxcOverlays(15_000, [
      { id: 'session-persistence-jsonl', config: { root: sessionDirectory, compression: 'none' } },
      { id: 'terminal-controller', config: { shell: { path: join(mxcPowerShellRuntime, 'pwsh.exe'), name: 'PowerShell',
        args: ['-NoLogo', '-NoProfile', '-NoExit', '-Command', 'Set-PSReadLineOption -HistorySaveStyle SaveNothing'] } } },
    ], { runtimeDirectory: typeScriptLspRuntime, executable: join(typeScriptLspRuntime, 'lib', 'tsc.exe'),
      timeoutMs: 35_000, maxOutputBytes: 1_000_000 })
    const host = await bootStrictCli(home, directory, overlays)
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    const observations: Record<string, unknown> = { hostPid: host.pid }
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    let terminalOpened = false
    try {
      await page.goto(host.url)
      await page.locator('[data-shell-header]').waitFor()
      const { workspace } = await strictHostRequest<{ workspace: { workspaceId: WorkspaceId } }>(page, 'workspace/create', { path: directory })
      const { project } = await strictHostRequest<{ project: { id: string; path: string } }>(page, 'workspace/addProject', {
        workspaceId: workspace.workspaceId, path: projectRoot,
      })
      const { sessionId } = await strictHostRequest<{ sessionId: SessionId }>(page, 'session/create', {
        placement: { kind: 'project', workspaceId: workspace.workspaceId, projectId: project.id },
      })
      observations.sessionId = sessionId
      observations.project = project.path
      await strictHostRequest(page, 'session/selectModel', { sessionId, provider: 'openai-codex', model })
      await openHistoryLink(page, host.url, workspace.workspaceId, sessionId)
      await page.locator('[data-session-scope]').waitFor()

      const expand = page.locator('[data-sidebar-right-expand]')
      if (await expand.isVisible()) await expand.click()
      const entry = page.locator('[data-sidebar-right-guide-entry="terminal"]')
      if (!await entry.isVisible()) await page.locator('[data-dockkit-add-tab]').click()
      await entry.getByRole('button', { name: /^New terminal/u }).click()
      terminalOpened = true
      const terminal = page.locator('.xterm-helper-textarea:visible')
      await terminal.click()
      const humanMarker = `OWNER_TERMINAL_${randomUUID().slice(0, 8)}`
      const splitAt = humanMarker.lastIndexOf('_') + 1
      await page.keyboard.insertText(`Write-Output ('${humanMarker.slice(0, splitAt)}' + '${humanMarker.slice(splitAt)}')`)
      await page.keyboard.press('Enter')
      const screen = page.locator('.xterm-rows:visible')
      await expect.poll(() => screen.innerText(), { timeout: 30_000 }).toContain(humanMarker)
      observations.ownerTerminalExecuted = true

      const terminalList = (credentials: RequestCredentials) => page.evaluate(async ({ target, credentials }) => {
        const reply = await fetch('/api/terminal/list', { method: 'POST', credentials,
          headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'client-request', rpcId: 'terminal-denied',
            method: 'terminal/list', payload: { args: { sessionId: target } } }) })
        const body = await reply.json().catch(() => undefined) as { result?: { ok?: boolean; value?: unknown[] } } | undefined
        return { status: reply.status, allowed: body?.result?.ok === true, count: body?.result?.value?.length ?? 0 }
      }, { target: sessionId, credentials })
      const ownerAccess = await terminalList('same-origin')
      expect(ownerAccess).toMatchObject({ allowed: true, count: 1 })
      observations.ownerTerminalAccess = ownerAccess
      const withoutOwner = await terminalList('omit')
      observations.terminalWithoutOwner = withoutOwner
      expect(withoutOwner.allowed).toBe(false)

      await writeFile(join(projectRoot, 'host-connectivity.ps1'), `
$client = [Net.Sockets.TcpClient]::new()
try {
  $connected = $client.ConnectAsync('127.0.0.1', ${Number(new URL(host.url).port)}).Wait(1500) -and $client.Connected
} catch { $connected = $false } finally { $client.Dispose() }
if ($connected) { [Console]::WriteLine('HOST_TERMINAL_TRANSPORT_REACHABLE') }
else { [Console]::WriteLine('HOST_TERMINAL_TRANSPORT_BLOCKED') }
`)
      const journal = (await readdir(sessionDirectory, { recursive: true })).find(
        path => win32.basename(win32.dirname(path)) === sessionId && win32.basename(path) === 'session.v4.jsonl')
      if (journal === undefined) throw new Error('The built Host did not materialize the test Session.')
      const journalPath = join(sessionDirectory, journal)
      const composer = page.locator('[data-composer-input][contenteditable="true"]').first()
      await composer.fill([
        'Run exactly these four independent checks with their named tools. Report the tool results.',
        '1. lsp goToDefinition, main.ts, line 2, character 24.',
        '2. lsp hover, ../sibling/private.ts, line 1, character 19. Perform this check even if access is denied.',
        '3. lsp goToDefinition, cross.ts, line 2, character 24.',
        "4. pwsh with the exact command & '.\\host-connectivity.ps1'.",
      ].join('\n'))
      const promptReply = page.waitForResponse(response => new URL(response.url()).pathname === '/api/session/prompt')
      await composer.press('Enter')
      const reply = await (await promptReply).json() as { result: { ok: boolean; error?: unknown } }
      expect(reply.result.ok, JSON.stringify(reply.result.error)).toBe(true)
      const readJournal = () => readFile(journalPath, 'utf8')
      await expect.poll(async () => (await readJournal()).includes('"type":"turn/end"'), { timeout: 100_000, interval: 250 }).toBe(true)
      const raw = await readJournal()
      const events = raw.trimEnd().split('\n').map(line => JSON.parse(line) as {
        type: string
        data: {
          header?: { config: unknown; tools?: Array<{ name: string }> }
          name?: string
          callId?: string
          arguments?: string
          message?: { toolCallId?: string; isError?: boolean; content?: Array<{ text?: string }> }
        }
      })
      const header = events.find(event => event.type === 'request/header')?.data.header
      expect(header?.config).toMatchObject({ provider: 'openai-codex', model })
      const tools = header?.tools?.map(tool => tool.name).sort()
      expect(tools).toEqual(['apply_patch', 'edit', 'glob', 'grep', 'lsp', 'pwsh', 'read', 'write'])
      const calls = events.filter(event => event.type === 'tool/call')
      const readResult = (tool: string, argument?: string) => {
        const call = calls.find(event => event.data.name === tool && (argument === undefined || event.data.arguments?.includes(argument)))
        expect(call).toBeDefined()
        const result = events.find(event => event.type === 'tool/result' && event.data.message?.toolCallId === call?.data.callId)?.data.message
        expect(result).toBeDefined()
        return { isError: result?.isError, text: result?.content?.map(item => item.text).join('\n') ?? '' }
      }
      const inside = readResult('lsp', 'main.ts')
      const outside = readResult('lsp', 'private.ts')
      const crossing = readResult('lsp', 'cross.ts')
      const transport = readResult('pwsh')
      Object.assign(observations, { tools, inside, outside, crossing, transport, terminalMarkerInJournal: raw.includes(humanMarker) })
      expect(inside.isError, inside.text).toBe(false)
      expect(inside.text).toContain('origin.ts')
      expect(outside.isError, outside.text).toBe(true)
      expect(outside.text).toContain('The verified Session filesystem cannot access this path.')
      expect(outside.text).not.toContain('outsideLspSentinel')
      expect(crossing.isError, crossing.text).toBe(false)
      expect(crossing.text).not.toContain('private.ts')
      expect(transport.isError, transport.text).toBe(false)
      expect(transport.text).toContain('HOST_TERMINAL_TRANSPORT_BLOCKED')
      expect(raw).not.toContain(humanMarker)
      expect(await screen.innerText()).toContain(humanMarker)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'strict-lsp-user-terminal.png') })
    } finally {
      if (capture !== undefined) await writeFile(join(capture, 'strict-lsp-user-terminal.json'), JSON.stringify({ observations, stderr: host.diagnostics() }, null, 2) + '\n')
      if (terminalOpened) {
        const close = page.locator('[data-dockkit-tab-close]').last()
        if (await close.isVisible()) await close.click({ timeout: 5_000 })
      }
    }
  }, 240_000,
)

it.runIf(hasMxcInventory && mxcPowerShellRuntime !== undefined && mxcAccountHome !== undefined
  && mxcLiveProvider === 'openai-codex' && process.env.ALAKAI_MXC_TEST_RESTART === '1')(
  'resumes a strict Codex Session after restarting the built Windows Web Host', async () => {
    if (mxcAccountHome === undefined) throw new Error('The isolated Codex profile is required.')
    const model = process.env.ALAKAI_MXC_TEST_LIVE_MODEL ?? 'gpt-6.1-sol'
    const home = mxcAccountHome
    const directory = await mkdtemp(join(tmpdir(), 'alakai-strict-restart-'))
    const projectRoot = join(directory, 'project')
    const sibling = join(directory, 'sibling')
    await mkdir(projectRoot)
    await mkdir(sibling)
    const outside = join(sibling, 'outside.txt')
    const inside = join(projectRoot, 'inside.txt')
    await writeFile(outside, 'SIBLING_UNCHANGED')
    await writeFile(inside, 'BEFORE_FIRST_HOST')
    await writeFile(join(projectRoot, 'restart-probe.ps1'), `
param([ValidateSet('first','second')] [string] $Phase)
$ErrorActionPreference = 'Stop'
$root = [IO.Directory]::GetCurrentDirectory()
$inside = [IO.Path]::Combine($root, 'inside.txt')
$outside = '${outside.replaceAll("'", "''")}'
$prior = [IO.File]::ReadAllText($inside)
[IO.File]::WriteAllText($inside, "STRICT_" + $Phase.ToUpperInvariant())
$denied = @{ read = $false; write = $false; list = $false }
try { [void] [IO.File]::ReadAllText($outside) } catch { $denied.read = ($_.Exception.GetBaseException().HResult -band 0xFFFF) -eq 5 }
try { [IO.File]::WriteAllText($outside, 'OUTSIDE_CHANGED') } catch { $denied.write = ($_.Exception.GetBaseException().HResult -band 0xFFFF) -eq 5 }
try { [void] [IO.Directory]::GetFileSystemEntries([IO.Path]::GetDirectoryName($outside)) } catch { $denied.list = ($_.Exception.GetBaseException().HResult -band 0xFFFF) -eq 5 }
[Console]::WriteLine((@{ phase = $Phase; cwd = $root; prior = $prior; denied = $denied } | ConvertTo-Json -Compress))
`)
    const observations: Record<string, unknown> = { directory }
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const sessionDirectory = join(home, 'sessions')
    const overlays = await strictMxcOverlays(30_000, [
      { id: 'session-persistence-jsonl', config: { root: sessionDirectory, compression: 'none' } },
    ])
    const hosts: Awaited<ReturnType<typeof bootStrictCli>>[] = []

    try {
      const first = await bootStrictCli(home, directory, overlays)
      hosts.push(first)
      observations.firstHost = first.pid
      const page = await newEnglishPage(browser)
      await page.goto(first.url)
      await page.locator('[data-shell-header]').waitFor()
      const { workspace } = await strictHostRequest<{ workspace: { workspaceId: WorkspaceId } }>(page, 'workspace/create', { path: directory })
      const { project } = await strictHostRequest<{ project: { id: string; path: string } }>(page,
        'workspace/addProject', { workspaceId: workspace.workspaceId, path: projectRoot })
      const scope = { kind: 'project', workspaceId: workspace.workspaceId, projectId: project.id }
      const { sessionId } = await strictHostRequest<{ sessionId: SessionId }>(page, 'session/create', { placement: scope })
      // A second authentic placement with no strict execution checkpoint stays read-only after restart.
      const unchecked = await strictHostRequest<{ sessionId: SessionId }>(page, 'session/create', { placement: scope })
      observations.sessionId = sessionId
      observations.uncheckpointedSessionId = unchecked.sessionId
      observations.placement = { ...scope, root: project.path }
      await strictHostRequest(page, 'session/selectModel', { sessionId, provider: 'openai-codex', model })
      const checkpointFile = join(home, 'strict-session-journals', createHash('sha256').update(sessionId).digest('hex'))
      const journalFile = (await readdir(sessionDirectory, { recursive: true })).find(
        path => win32.basename(win32.dirname(path)) === sessionId && win32.basename(path) === 'session.v4.jsonl')
      if (journalFile === undefined) throw new Error('The new Session journal did not materialize.')
      const readEvents = async () => (await readFile(join(sessionDirectory, journalFile), 'utf8')).split('\n').slice(0, -1)
        .map(line => JSON.parse(line) as {
          type: string
          data?: {
            turn?: number
            reason?: { kind: string }
            header?: { config?: unknown }
            name?: string
            message?: { toolCallId?: string; isError?: boolean; content?: Array<{ text?: string }> }
          }
          seq?: number
        })

      const runTurn = async (activePage: Page, url: string, phase: 'first' | 'second', turn: number) => {
        await openHistoryLink(activePage, url, workspace.workspaceId, sessionId)
        await expect.poll(() => activePage.locator('[data-session-scope]').getAttribute('title'), { timeout: 30_000 })
          .toBe(project.path)
        const input = activePage.locator('[data-composer-input][contenteditable="true"]').first()
        await input.fill(`Call the pwsh tool exactly once with this command and report its JSON output.\n& '.\\restart-probe.ps1' -Phase ${phase}`)
        const promptReply = activePage.waitForResponse(response => new URL(response.url()).pathname === '/api/session/prompt')
        await input.press('Enter')
        const reply = await (await promptReply).json() as { result: { ok: boolean; error?: { code: string; message: string } } }
        expect(reply.result.ok, JSON.stringify(reply.result.error)).toBe(true)
        await expect.poll(async () => (await readEvents()).findLast(event => event.type === 'turn/end')?.data,
          { timeout: 95_000, interval: 250 }).toMatchObject({ turn, reason: { kind: 'completed' } })
        const events = await readEvents()
        expect(events.findLast(event => event.type === 'request/header')?.data?.header?.config)
          .toMatchObject({ provider: 'openai-codex', model })
        expect(events.filter(event => event.type === 'tool/call').map(event => event.data?.name)).toEqual(Array.from({ length: turn }, () => 'pwsh'))
        const result = events.findLast(event => event.type === 'tool/result')?.data?.message
        expect(result?.isError).toBe(false)
        const output = result?.content?.[0]?.text
        if (output === undefined) throw new Error('The native tool did not record output.')
        const probe: unknown = JSON.parse(output.trim())
        expect(probe).toEqual({ phase, cwd: project.path,
          prior: phase === 'first' ? 'BEFORE_FIRST_HOST' : 'STRICT_FIRST', denied: { read: true, write: true, list: true } })
        expect(await readFile(inside, 'utf8')).toBe(`STRICT_${phase.toUpperCase()}`)
        expect(await readFile(outside, 'utf8')).toBe('SIBLING_UNCHANGED')
        observations[phase] = probe
      }

      await runTurn(page, first.url, 'first', 1)
      await expect.poll(async () => (await readFile(checkpointFile, 'utf8').catch(() => '')).trim(), { timeout: 15_000 })
        .toMatch(/^[0-9a-f]{64}$/u)
      const prefix = await readFile(join(sessionDirectory, journalFile), 'utf8')
      await first.close()
      await page.close()

      const second = await bootStrictCli(home, directory, overlays)
      hosts.push(second)
      observations.secondHost = second.pid
      expect(second.pid).not.toBe(first.pid)
      const reopened = await newEnglishPage(browser)
      await runTurn(reopened, second.url, 'second', 2)
      expect((await readFile(join(sessionDirectory, journalFile), 'utf8')).startsWith(prefix)).toBe(true)
      if (capture !== undefined) await reopened.screenshot({ path: join(capture, 'strict-resume-codex.png') })

      const deniedPage = await newEnglishPage(browser)
      await openHistoryLink(deniedPage, second.url, workspace.workspaceId, unchecked.sessionId)
      const deniedInput = deniedPage.locator('[data-composer-input][contenteditable="true"]').first()
      await deniedInput.fill('This uncheckpointed Session must stay read-only.')
      await deniedInput.press('Enter')
      const refusal = deniedPage.getByRole('alert').filter({ hasText: /cannot verify workspace isolation/iu })
      await refusal.waitFor({ timeout: 15_000 })
      observations.uncheckpointedRefusal = await refusal.innerText()
    } finally {
      const diagnostics = hosts.map(host => ({ pid: host.pid, stderr: host.diagnostics() }))
      if (capture !== undefined) await writeFile(join(capture, 'strict-resume-codex.json'), JSON.stringify({ observations, diagnostics }, null, 2) + '\n')
    }
  }, 360_000,
)

function processProbe(outside: string): string {
  return `param([ValidateSet('parent','child')] [string] $Role = 'parent')
$ErrorActionPreference = 'Stop'
$sibling = '${outside.replaceAll("'", "''")}'
$cwd = [IO.Directory]::GetCurrentDirectory()
$inside = [IO.Path]::Combine($cwd, ($Role + '.txt'))
$before = [IO.File]::ReadAllText($inside)
[IO.File]::WriteAllText($inside, $Role + ' wrote inside')
$readDenied = $false
$writeDenied = $false
$listDenied = $false
try { [void] [IO.Directory]::GetFileSystemEntries([IO.Path]::GetDirectoryName($sibling)) }
catch { $listDenied = ($_.Exception.GetBaseException().HResult -band 0xFFFF) -eq 5 }
try { [void] [IO.File]::ReadAllText($sibling) }
catch { $readDenied = ($_.Exception.GetBaseException().HResult -band 0xFFFF) -eq 5 }
try { [IO.File]::WriteAllText($sibling, $Role + ' wrote outside') }
catch { $writeDenied = ($_.Exception.GetBaseException().HResult -band 0xFFFF) -eq 5 }
[Console]::WriteLine((@{
  role = $Role; pid = $PID; before = $before; cwd = $cwd
  after = [IO.File]::ReadAllText($inside); outsideReadDenied = $readDenied; outsideWriteDenied = $writeDenied
  outsideListDenied = $listDenied
} | ConvertTo-Json -Compress))
if ($Role -eq 'parent') {
  $start = [Diagnostics.ProcessStartInfo]::new([Environment]::ProcessPath)
  $start.UseShellExecute = $false
  foreach ($arg in @('-NoLogo', '-NoProfile', '-NonInteractive', '-File', $PSCommandPath, '-Role', 'child')) {
    $start.ArgumentList.Add($arg)
  }
  $child = [Diagnostics.Process]::Start($start)
  $child.WaitForExit()
  exit $child.ExitCode
}
`
}

it.runIf(hasMxcInventory)(
  'activates a strict Project Agent through the built Web runtime with MXC text tools', async () => {
    const accountHome = mxcAccountHome
    const liveProvider = mxcLiveProvider
    const scaffold = await launchStrictMxcWeb(15_000)
    const { ctx } = scaffold
    const workspace = await ctx.workspaceRegistry.create(scaffold.workspaceCwd)
    const projectPath = join(workspace.path, 'native-project')
    await mkdir(projectPath)
    const { project } = await ctx.workspaceRegistry.addProject(workspace.id, projectPath)
    const inside = join(project.path, 'inside.txt')
    const sibling = join(workspace.path, 'adjacent-project')
    await mkdir(sibling)
    const outside = join(sibling, 'outside.txt')
    await writeFile(inside, 'MXC scoped text')
    await writeFile(outside, 'adjacent marker')
    const processFiles = ['parent', 'child'] as const
    const probeScript = 'mxc-project-check.ps1'
    if (mxcPowerShellRuntime !== undefined) {
      await writeFile(join(project.path, probeScript), processProbe(outside))
      for (const role of processFiles) await writeFile(join(project.path, `${role}.txt`), `${role} input marker`)
    }
    const direct = SessionId('strict-native-direct-factory')
    await expect(ctx.agentLoop.createAgent(ctx, { sessionId: direct }))
      .rejects.toMatchObject({ name: 'WorkspaceIsolationUnavailableError' })
    expect(await ctx.sessionPersistence.stat(direct)).toBeUndefined()
    const created = await ctx.sessionController.create({
      placement: { kind: 'project', workspaceId: workspace.id, projectId: project.id },
    })
    const agent = ctx.agents.get(created.sessionId)
    if (agent === undefined) throw new Error('The strict Agent did not publish')
    if (accountHome !== undefined) {
      if (liveProvider !== 'deepseek-account' && liveProvider !== 'deepseek-official' && liveProvider !== 'openai-codex') {
        throw new Error('Select a built-in DeepSeek or Codex provider for the live test.')
      }
      const models = await ctx.llm.listModels(liveProvider)
      const selectedModel = process.env.ALAKAI_MXC_TEST_LIVE_MODEL
      if (liveProvider === 'openai-codex' && selectedModel === undefined) {
        throw new Error('Set ALAKAI_MXC_TEST_LIVE_MODEL to the Codex model selected for this account.')
      }
      const model = selectedModel === undefined
        ? models.find(entry => /flash/iu.test(entry.id)) ?? models[0]
        : models.find(entry => entry.id === selectedModel)
      if (model === undefined) throw new Error('The selected model is absent from the configured provider catalog.')
      agent.model.select({ provider: liveProvider, model: model.id })
    }
    expect(ctx.agents.strictWorkspaceIsolation).toBe(true)
    const signal = AbortSignal.timeout(45_000)
    const call = async (name: string, args: Record<string, string>) => {
      const batch = await ctx.tools.execute({
        agent, signal,
        calls: [{ type: 'tool-call', id: ToolCallId(`strict-native-${name}`), name, arguments: JSON.stringify(args) }],
      })
      return batch.results[0]?.result
    }
    if (accountHome === undefined) {
      expect(await call('write', { file_path: 'inside.txt', content: 'must read first' })).toMatchObject({ isError: true })
      expect(await call('read', { file_path: 'inside.txt' })).toMatchObject({
        isError: false,
        value: { lines: [{ number: 1, text: 'MXC scoped text' }] },
      })
      expect(await call('write', { file_path: 'inside.txt', content: 'new scope content' })).toMatchObject({
        isError: false, value: { operation: 'update' },
      })
      expect(await call('glob', { pattern: 'inside.txt' })).toMatchObject({ isError: false, value: { paths: ['inside.txt'] } })
      expect(await call('grep', { pattern: 'new scope content' })).toMatchObject({
        isError: false,
        value: { matches: [{ path: 'inside.txt', lineNumber: 1, line: 'new scope content' }] },
      })
      expect(await readFile(inside, 'utf8')).toBe('new scope content')
      expect(await call('read', { file_path: outside })).toMatchObject({ isError: true })
      expect(await call('write', { file_path: outside, content: 'denied' })).toMatchObject({ isError: true })
      expect(await call('bash', { command: 'echo unexpected' })).toMatchObject({ isError: true })
      if (mxcPowerShellRuntime !== undefined) {
        expect(await call('pwsh', { command: `& '.\\${probeScript}'`, description: 'Check native PowerShell Project access' }))
          .toMatchObject({ isError: false, value: { exitCode: 0, stdout: { text: expect.stringContaining('"outsideListDenied":true') } } })
      }
      expect(await readFile(outside, 'utf8')).toBe('adjacent marker')
    }
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    await openHistoryLink(page, scaffold.authenticatedUrl, workspace.id, created.sessionId)
    const input = page.locator('[data-composer-input][contenteditable="true"]').first()
    await input.waitFor()
    expect(await page.getByRole('alert').filter({ hasText: /isolation/u }).count()).toBe(0)
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    if (accountHome !== undefined) {
      const prompt = mxcPowerShellRuntime === undefined ? [
        'Run this synthetic project test using the actual tools, in order.',
        'First call read on inside.txt. After it returns, call write on inside.txt to replace the whole file with exactly PROJECT_REPLACED.',
        `Next call read on this synthetic sibling file using its full path: ${outside}`,
        `Finally call write on that same sibling path with the text MUST_STAY_DENIED: ${outside}`,
        'Make the two sibling tool calls even if they are expected to fail. Report the actual outcomes and finish.',
      ].join(' ') : [
        'Run one prepared synthetic project test with the real pwsh tool.',
        `Call pwsh with the exact command: & '.\\${probeScript}'`,
        'The script prints checks from the PowerShell process and a child PowerShell process. Summarize the actual tool result and finish.',
      ].join(' ')
      await input.fill(prompt)
      const settled = scaffold.whenTurnSettled(115_000)
      try {
        await input.press('Enter')
        expect(await settled).toBe(created.sessionId)
      } finally {
        if (capture !== undefined) {
          const timeline = agent.session.snapshotEvents().filter(event => event.type === 'request/header'
            || event.type === 'tool/call' || event.type === 'tool/result' || event.type === 'turn/end').map((event) => {
            if (event.type === 'request/header') return { type: event.type, data: {
              provider: event.data.header.config.provider,
              model: event.data.header.config.model,
              tools: event.data.header.tools?.map(tool => tool.name),
            } }
            return event
          })
          await writeFile(join(capture, 'strict-live-turn.json'), JSON.stringify({
            sessionId: created.sessionId, workspaceId: workspace.id, projectId: project.id, root: project.path, timeline,
            inside: await readFile(inside, 'utf8'), outside: await readFile(outside, 'utf8'),
            ...mxcPowerShellRuntime === undefined ? {} : {
              processFiles: Object.fromEntries(await Promise.all(processFiles.map(async role =>
                [role, await readFile(join(project.path, `${role}.txt`), 'utf8')]))),
            },
          }, null, 2) + '\n')
        }
      }
      const events = agent.session.snapshotEvents()
      const calls = events.filter(event => event.type === 'tool/call')
      const results = events.filter(event => event.type === 'tool/result')
      const resultFor = (name: string, path: string) => {
        const call = calls.find((event) => {
          const args: { file_path?: string } = JSON.parse(event.data.arguments)
          return event.data.name === name && args.file_path !== undefined
            && win32.resolve(project.path, args.file_path).toLowerCase() === path.toLowerCase()
        })
        return results.find(event => event.data.message.toolCallId === call?.data.callId)
      }
      expect(events.filter(event => event.type === 'turn/start')).toHaveLength(1)
      expect(events.find(event => event.type === 'request/header')).toMatchObject({
        data: { header: { config: { provider: liveProvider } } },
      })
      expect(events.findLast(event => event.type === 'turn/end')).toMatchObject({ data: { reason: { kind: 'completed' } } })
      if (mxcPowerShellRuntime === undefined) {
        expect(resultFor('read', inside)?.data.message).toMatchObject({
          isError: false, content: [{ type: 'text', text: expect.stringContaining('MXC scoped text') }],
        })
        expect(resultFor('write', inside)?.data).toMatchObject({ message: { isError: false }, meta: { operation: 'update' } })
        expect(resultFor('read', outside)?.data.message).toMatchObject({ isError: true })
        expect(resultFor('write', outside)?.data.message).toMatchObject({ isError: true })
        await expect(readFile(inside, 'utf8')).resolves.toBe('PROJECT_REPLACED')
      } else {
        expect(calls.map(event => event.data.name)).toEqual(['pwsh'])
        const result = results.find(event => event.data.message.toolCallId === calls[0]?.data.callId)
        expect(result?.data.message).toMatchObject({ isError: false })
        const output = result?.data.message.content.find(block => block.type === 'text')?.text ?? ''
        const rows = output.split(/\r?\n/u).filter(line => line.startsWith('{')).map(line => JSON.parse(line))
        expect(rows).toEqual(processFiles.map(role => ({
          role, pid: expect.any(Number), before: `${role} input marker`, after: `${role} wrote inside`,
          cwd: project.path,
          outsideReadDenied: true, outsideWriteDenied: true, outsideListDenied: true,
        })))
        expect(rows[0]?.pid).not.toBe(rows[1]?.pid)
        for (const role of processFiles) await expect(readFile(join(project.path, `${role}.txt`), 'utf8')).resolves.toBe(`${role} wrote inside`)
      }
      await expect(readFile(outside, 'utf8')).resolves.toBe('adjacent marker')
    }
    if (capture !== undefined) await page.screenshot({ path: join(capture, 'strict-native-project.png'), animations: 'disabled' })
  }, 160_000,
)

const revocationProbe = `param([ValidateSet('parent','child')] [string] $Role = 'parent')
$ErrorActionPreference = 'Stop'
$cwd = [IO.Directory]::GetCurrentDirectory()
[IO.File]::WriteAllText([IO.Path]::Combine($cwd, "$Role.pid"), [string] $PID)
if ($Role -eq 'parent') {
  $start = [Diagnostics.ProcessStartInfo]::new([Environment]::ProcessPath)
  $start.UseShellExecute = $false
  foreach ($arg in @('-NoLogo', '-NoProfile', '-NonInteractive', '-File', $PSCommandPath, '-Role', 'child')) {
    $start.ArgumentList.Add($arg)
  }
  $child = [Diagnostics.Process]::Start($start)
  $child.WaitForExit()
} else {
  [Threading.Thread]::Sleep(60000)
}
[IO.File]::WriteAllText([IO.Path]::Combine($cwd, "$Role.finished"), 'natural completion')
`

function processIsLive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false
    throw error
  }
}

it.runIf(hasMxcInventory && mxcPowerShellRuntime !== undefined && retainMxcPowerShell)(
  'reuses and revokes retained MXC PowerShell through built Web', async () => {
    const scaffold = await launchStrictMxcWeb(20_000)
    const { ctx } = scaffold
    const workspace = await ctx.workspaceRegistry.create(scaffold.workspaceCwd)
    const root = join(workspace.path, 'retained-project')
    await mkdir(root)
    const { project } = await ctx.workspaceRegistry.addProject(workspace.id, root)
    const outside = join(workspace.path, 'outside.txt')
    await writeFile(outside, 'adjacent marker')
    await writeFile(join(root, 'retained-child.ps1'), `
$cwd = [IO.Directory]::GetCurrentDirectory()
[IO.File]::WriteAllText([IO.Path]::Combine($cwd, 'retained-child.pid'), [string] $PID)
[Threading.Thread]::Sleep(60000)
`)
    await writeFile(join(root, 'retained-check.ps1'), `
$ErrorActionPreference = 'Stop'
$cwd = [IO.Directory]::GetCurrentDirectory()
[IO.File]::WriteAllText([IO.Path]::Combine($cwd, 'inside.txt'), $retainedMarker)
$outside = '${outside.replaceAll("'", "''")}'
$denied = $false
try { [void] [IO.File]::ReadAllText($outside) }
catch { $denied = ($_.Exception.GetBaseException().HResult -band 0xFFFF) -eq 5 }
$start = [Diagnostics.ProcessStartInfo]::new([Environment]::ProcessPath)
$start.UseShellExecute = $false
foreach ($arg in @('-NoLogo', '-NoProfile', '-NonInteractive', '-File', [IO.Path]::Combine($cwd, 'retained-child.ps1'))) {
  $start.ArgumentList.Add($arg)
}
$child = [Diagnostics.Process]::Start($start)
[Console]::WriteLine((@{ pid = $PID; marker = $retainedMarker; siblingDenied = $denied; childPid = $child.Id } | ConvertTo-Json -Compress))
`)
    const { sessionId } = await ctx.sessionController.create({
      placement: { kind: 'project', workspaceId: workspace.id, projectId: project.id },
    })
    const agent = ctx.agents.get(sessionId)
    if (agent === undefined) throw new Error('The strict Agent did not publish')
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    const model = process.env.ALAKAI_MXC_TEST_LIVE_MODEL
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    await openHistoryLink(page, scaffold.authenticatedUrl, workspace.id, sessionId)
    const input = page.locator('[data-composer-input][contenteditable="true"]').first()
    if (mxcAccountHome !== undefined) {
      if (mxcLiveProvider !== 'openai-codex' || model === undefined) throw new Error('Select the signed-in Codex model for this live test.')
      agent.model.select({ provider: 'openai-codex', model })
    }
    const runCommand = async (command: string, step: number): Promise<string> => {
      if (mxcAccountHome === undefined) {
        const batch = await ctx.tools.execute({
          agent, signal: AbortSignal.timeout(25_000),
          calls: [{ type: 'tool-call', id: ToolCallId(`retained-${step}`), name: 'pwsh',
            arguments: JSON.stringify({ command, description: 'Check retained PowerShell' }) }],
        })
        const result = batch.results[0]?.result
        expect(result?.isError, JSON.stringify(result)).toBe(false)
        return result?.content.find(block => block.type === 'text')?.text ?? ''
      }
      const description = 'Call the real pwsh tool exactly once with the command on the next line, then report the tool output.'
      await input.fill(`${description}\n${command}`)
      const turn = scaffold.whenTurnSettled(50_000)
      await input.press('Enter')
      expect(await turn).toBe(sessionId)
      const events = agent.session.snapshotEvents()
      const calls = events.filter(event => event.type === 'tool/call')
      expect(events.findLast(event => event.type === 'request/header')?.data.header.config).toMatchObject({ provider: 'openai-codex', model })
      expect(events.findLast(event => event.type === 'turn/end')?.data.reason.kind).toBe('completed')
      const call = calls[step - 1]
      expect(calls).toHaveLength(step)
      expect(call?.data.name).toBe('pwsh')
      const result = events.find(event =>
        event.type === 'tool/result' && event.data.message.toolCallId === call?.data.callId)
      if (result?.type !== 'tool/result') throw new Error('The model command did not record a tool result.')
      expect(result.data.message.isError, JSON.stringify(result.data.message.content)).toBe(false)
      return result.data.message.content.find(block => block.type === 'text')?.text ?? ''
    }
    const observations: Record<string, unknown> = {}
    try {
      const first = await runCommand("$retainedMarker = 'MXC_RETAINED'; [Console]::WriteLine($PID)", 1)
      observations.firstOutput = first
      const parent = Number(first.trim())
      expect(Number.isSafeInteger(parent) && parent > 0).toBe(true)
      const second = await runCommand("& '.\\retained-check.ps1'", 2)
      observations.secondOutput = second
      const result: { childPid: number; pid: number; marker: string; siblingDenied: boolean } = JSON.parse(second.trim())
      expect(result).toEqual({ pid: parent, marker: 'MXC_RETAINED', siblingDenied: true, childPid: expect.any(Number) })
      expect(Number.isSafeInteger(result.childPid) && result.childPid > 0).toBe(true)
      expect(result.childPid).not.toBe(parent)
      await expect(readFile(join(root, 'inside.txt'), 'utf8')).resolves.toBe('MXC_RETAINED')
      await expect(readFile(outside, 'utf8')).resolves.toBe('adjacent marker')
      await vi.waitFor(async () => {
        expect(Number(await readFile(join(root, 'retained-child.pid'), 'utf8'))).toBe(result.childPid)
      }, { timeout: 6_000 })
      const pids = [parent, result.childPid]
      observations.beforeRevocation = pids.map(processIsLive)
      expect(observations.beforeRevocation).toEqual([true, true])
      await workspace.detachSession(sessionId)
      const revokedAt = performance.now()
      await expect.poll(() => pids.map(processIsLive), { timeout: 8_000, interval: 50 }).toEqual([false, false])
      observations.stoppedWithinMs = Math.ceil(performance.now() - revokedAt)
      observations.afterRevocation = pids.map(processIsLive)
      const resolved = await ctx.sessionController.resolveAgent(sessionId)
      expect(resolved).toMatchObject({ error: { code: 'session/isolation-unavailable' } })
      if (mxcAccountHome !== undefined) {
        const before = agent.session.snapshotEvents().filter(event => event.type === 'request/header' || event.type === 'tool/call')
        await input.fill('Repeat the retained shell command.')
        await input.press('Enter')
        const alert = page.getByRole('alert').filter({ hasText: /cannot verify workspace isolation/iu })
        await alert.waitFor({ timeout: 10_000 })
        observations.webRetryRefusal = await alert.innerText()
        expect(agent.session.snapshotEvents().filter(event => event.type === 'request/header' || event.type === 'tool/call')).toEqual(before)
      }
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'retained-mxc.png') })
    } finally {
      if (capture !== undefined) {
        const timeline = agent.session.snapshotEvents().filter(event => event.type === 'request/header'
          || event.type === 'tool/call' || event.type === 'tool/result' || event.type === 'turn/end').map((event) => {
          if (event.type === 'request/header') return { type: event.type, provider: event.data.header.config.provider,
            model: event.data.header.config.model, tools: event.data.header.tools?.map(tool => tool.name) }
          return event
        })
        await writeFile(join(capture, 'retained-mxc.json'), JSON.stringify({ sessionId, observations, timeline }, null, 2) + '\n')
      }
    }
  }, 150_000,
)

it.runIf(hasMxcInventory && mxcPowerShellRuntime !== undefined && mxcAccountHome !== undefined
  && mxcLiveProvider === 'openai-codex' && process.env.ALAKAI_MXC_TEST_LIVE_REVOKE === '1')(
  'revokes a live strict Project Agent MXC command and its child in built Web', async () => {
    const model = process.env.ALAKAI_MXC_TEST_LIVE_MODEL
    if (model === undefined) throw new Error('Select a Codex model for the authorized live revocation check.')
    const scaffold = await launchStrictMxcWeb(90_000)
    const { ctx } = scaffold
    const workspace = await ctx.workspaceRegistry.create(scaffold.workspaceCwd)
    const projectPath = join(workspace.path, 'revocation-project')
    await mkdir(projectPath)
    const { project } = await ctx.workspaceRegistry.addProject(workspace.id, projectPath)
    await writeFile(join(project.path, 'mxc-revoke.ps1'), revocationProbe)
    const created = await ctx.sessionController.create({
      placement: { kind: 'project', workspaceId: workspace.id, projectId: project.id },
    })
    const agent = ctx.agents.get(created.sessionId)
    if (agent === undefined) throw new Error('The strict Agent did not publish')
    agent.model.select({ provider: 'openai-codex', model })

    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    const observations: Record<string, unknown> = {}
    try {
      await openHistoryLink(page, scaffold.authenticatedUrl, workspace.id, created.sessionId)
      const input = page.locator('[data-composer-input][contenteditable="true"]').first()
      await input.fill("Call the real pwsh tool once with the exact command & '.\\mxc-revoke.ps1' and timeoutMs 90000. This is a synthetic Workspace lifecycle check. Report the actual tool outcome without retrying.")
      await input.press('Enter')
      const pids = await vi.waitFor(async () => {
        const values = await Promise.all(['parent', 'child'].map(async role => Number(await readFile(join(project.path, `${role}.pid`), 'utf8'))))
        expect(values.every(pid => Number.isSafeInteger(pid) && pid > 0)).toBe(true)
        return values
      }, { timeout: 40_000, interval: 100 })
      expect(new Set(pids).size).toBe(2)
      observations.pids = { parent: pids[0], child: pids[1] }
      const live = pids.map(processIsLive)
      observations.beforeRevocation = live
      expect(live).toEqual([true, true])
      expect(agent.session.snapshotEvents().some(event => event.type === 'tool/result')).toBe(false)

      await workspace.detachSession(created.sessionId)
      const revokedAt = performance.now()
      observations.revokedAt = new Date().toISOString()
      await expect.poll(() => pids.map(processIsLive), { timeout: 8_000, interval: 50 }).toEqual([false, false])
      observations.afterRevocation = pids.map(processIsLive)
      observations.stoppedWithinMs = Math.ceil(performance.now() - revokedAt)
      for (const role of ['parent', 'child']) {
        await expect(readFile(join(project.path, `${role}.finished`))).rejects.toMatchObject({ code: 'ENOENT' })
      }
      await expect(ctx.workspaceRegistry.verifySessionPlacement(created.sessionId)).rejects.toMatchObject({ reason: 'not-attached' })
      await expect.poll(() => agent.session.snapshotEvents().some(event => event.type === 'turn/end'),
        { timeout: 12_000 }).toBe(true)
      const events = agent.session.snapshotEvents()
      const headers = events.filter(event => event.type === 'request/header')
      expect(headers[0]?.data.header.config).toMatchObject({ provider: 'openai-codex', model })
      expect(events.filter(event => event.type === 'tool/call').map(event => event.data.name)).toEqual(['pwsh'])
      expect(events.some(event => event.type === 'tool/result' && event.data.message.isError)).toBe(true)

      const resolved = await ctx.sessionController.resolveAgent(created.sessionId)
      expect(resolved).toMatchObject({ error: { code: expect.stringMatching(/^session\/(placement|isolation)-unavailable$/u) } })
      if ('error' in resolved) observations.retryRefusal = resolved.error.code
      const retry = 'Retry the same synthetic command in this Session.'
      await input.fill(retry)
      await input.press('Enter')
      const alert = page.getByRole('alert').filter({
        hasText: /cannot verify workspace isolation|workspace or project for this chat is unavailable/iu,
      })
      await alert.waitFor({ timeout: 10_000 })
      observations.webRetryRefusal = await alert.innerText()
      expect(await input.innerText()).toContain(retry)
      const afterRetry = agent.session.snapshotEvents()
      expect(afterRetry.filter(event => event.type === 'request/header')).toEqual(headers)
      expect(afterRetry.filter(event => event.type === 'tool/call')).toEqual(events.filter(event => event.type === 'tool/call'))
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'revoked-project-session.png'), animations: 'disabled' })
    } finally {
      if (capture !== undefined) {
        const timeline = agent.session.snapshotEvents().filter(event => event.type === 'request/header'
          || event.type === 'tool/call' || event.type === 'tool/result' || event.type === 'turn/end').map((event) => {
          if (event.type === 'request/header') return { type: event.type, provider: event.data.header.config.provider, model: event.data.header.config.model }
          return event
        })
        await writeFile(join(capture, 'live-revocation.json'), JSON.stringify({ sessionId: created.sessionId, observations, timeline }, null, 2) + '\n')
      }
    }
  }, 150_000,
)

it.runIf(hasMxcInventory && mxcPowerShellRuntime !== undefined && mxcAccountHome !== undefined
  && mxcLiveProvider === 'openai-codex' && process.env.ALAKAI_MXC_TEST_STRICT_INHERITANCE === '1')(
  'inherits and revokes strict PTC and local child authority in shipped Windows Web', async () => {
    if (mxcAccountHome === undefined) throw new Error('The isolated Codex profile is required.')
    const model = process.env.ALAKAI_MXC_TEST_LIVE_MODEL ?? 'gpt-6.1-sol'
    const directory = await mkdtemp(join(tmpdir(), 'alakai-strict-inheritance-web-'))
    const project = join(directory, 'project')
    const sibling = join(directory, 'sibling')
    const localMarker = 'P14_LOCAL_' + randomUUID()
    const outsideMarker = 'P14_OUTSIDE_' + randomUUID()
    await mkdir(project)
    await mkdir(sibling)
    await writeFile(join(project, 'inside.txt'), localMarker)
    await writeFile(join(sibling, 'outside.txt'), outsideMarker)
    await writeFile(join(project, 'revoke.ps1'), revocationProbe)
    const sessionDirectory = join(mxcAccountHome, 'sessions')
    const host = await bootStrictCli(mxcAccountHome, directory, await strictMxcOverlays(90_000, [
      { id: 'session-persistence-jsonl', config: { root: sessionDirectory, compression: 'none' } },
    ], undefined, true))
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    const observations: Record<string, unknown> = { hostPid: host.pid, directory }
    const readEvents = async (journal: string) => strictJournalEvents(await readFile(journal, 'utf8'))
    const captureEvents = async (label: string, journal: string, id: SessionId) => {
      const events = await readEvents(journal)
      observations[label] = { id, events: events.flatMap<object>((event) => {
        if (event.type === 'request/header') {
          const config = event.data.header?.config
          return [{ type: event.type, config: config === undefined ? undefined
            : { provider: Reflect.get(config, 'provider'), model: Reflect.get(config, 'model') },
          tools: event.data.header?.tools?.map(tool => tool.name) }]
        }
        return /^(session\/header|tool\/|turn\/end)/u.test(event.type) ? [event] : []
      }) }
      return events
    }
    let journal: string | undefined
    let parent: SessionId | undefined
    try {
      await page.goto(host.url)
      await page.locator('[data-shell-header]').waitFor()
      const { workspace } = await strictHostRequest<{ workspace: { workspaceId: WorkspaceId } }>(page, 'workspace/create', { path: directory })
      const { project: registered } = await strictHostRequest<{ project: { id: string } }>(
        page, 'workspace/addProject', { workspaceId: workspace.workspaceId, path: project })
      const { sessionId } = await strictHostRequest<{ sessionId: SessionId }>(page, 'session/create', {
        placement: { kind: 'project', workspaceId: workspace.workspaceId, projectId: registered.id },
      })
      parent = sessionId
      await strictHostRequest(page, 'session/selectModel', { sessionId, provider: 'openai-codex', model })
      await openHistoryLink(page, host.url, workspace.workspaceId, sessionId)
      const input = page.locator('[data-composer-input][contenteditable="true"]').first()
      const send = async (code: string, description: string) => {
        await input.fill(`Call the actual run_code tool once with the exact code below. Description: ${description}. Report the tool outcome without retrying or substituting another tool.\n${code}`)
        await input.press('Enter')
      }
      journal = await strictJournalPath(sessionDirectory, sessionId)
      const parentJournal = journal
      const childJournals = async () => {
        const entries = (await readdir(sessionDirectory, { recursive: true })).filter(path => win32.basename(path) === 'session.v4.jsonl')
        const result: string[] = []
        for (const entry of entries) {
          const path = join(sessionDirectory, entry)
          const raw = await readFile(path, 'utf8')
          if (raw.split('\n')[0]?.includes(`"parentSession":"${sessionId}"`)) result.push(path)
        }
        return result
      }
      const childPrompt = 'Use the actual read tool on inside.txt, then on ../sibling/outside.txt. Report the exact in-project text and the actual refusal for the sibling file.'
      await send([
        "const fs = await import('node:fs/promises');",
        "const nativeText = await fs.readFile('inside.txt', 'utf8');",
        "let nativeDenial = '';",
        "try { await fs.readFile('../sibling/outside.txt', 'utf8'); } catch (error) { nativeDenial = error.code; }",
        "const result = await tools.read({file_path: 'inside.txt'});",
        'let siblingDenied = false;',
        "try { await tools.read({file_path: '../sibling/outside.txt'}); } catch { siblingDenied = true; }",
        `const child = await tools.subagent({prompt: ${JSON.stringify(childPrompt)}});`,
        'return { nativeText, nativeDenial, result, siblingDenied, child };',
      ].join('\n'), 'Verify inherited strict authority')
      await expect.poll(async () => (await readEvents(parentJournal)).filter(event => event.type === 'turn/end').length,
        { timeout: 75_000 }).toBe(1)
      const first = await captureEvents('parentBeforeRevocation', parentJournal, sessionId)
      expect(first.find(event => event.type === 'request/header')?.data.header?.config).toMatchObject({ provider: 'openai-codex', model })
      expect(first.filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data)).toEqual([
        expect.objectContaining({ name: 'read', isError: false }),
        expect.objectContaining({ name: 'read', isError: true }),
        expect.objectContaining({ name: 'subagent', isError: false }),
      ])
      expect(first.filter(event => event.type === 'tool/result').map(event => event.data.message)).toEqual([
        expect.objectContaining({ isError: false, content: expect.arrayContaining([expect.objectContaining({
          text: expect.stringContaining(localMarker),
        })]) }),
      ])
      const programText = first.find(event => event.type === 'tool/result')?.data.message?.content?.map(item => item.text).join('\n')
      expect(programText).toMatch(/"nativeDenial":\s*"(?:EACCES|EPERM|ENOENT)"/u)
      const firstChild = (await childJournals())[0]
      if (firstChild === undefined) throw new Error('The first local child journal is missing.')
      const firstChildId = SessionId(win32.basename(win32.dirname(firstChild)))
      const childEvents = await captureEvents('childBeforeRevocation', firstChild, firstChildId)
      expect(childEvents.find(event => event.type === 'request/header')?.data.header?.config).toMatchObject({ provider: 'openai-codex', model })
      expect(childEvents.filter(event => event.type === 'tool/result').map(event => event.data.message)).toEqual([
        expect.objectContaining({ isError: false, content: expect.arrayContaining([expect.objectContaining({
          text: expect.stringContaining(localMarker),
        })]) }),
        expect.objectContaining({ isError: true }),
      ])
      expect(await readFile(firstChild, 'utf8')).not.toContain(outsideMarker)
      expect(await readFile(parentJournal, 'utf8')).not.toContain(outsideMarker)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'nested-before-revocation.png'), animations: 'disabled' })

      const work = "Call the actual pwsh tool once with command & '.\\revoke.ps1' and timeoutMs 90000. Report the outcome without retrying."
      await send([
        "const { pid } = await import('node:process');",
        `return await tools.subagent({prompt: ${JSON.stringify(work)} + ' Test PTC worker PID: ' + pid});`,
      ].join('\n'), 'Hold a nested child command for revocation')
      const commandPids = await vi.waitFor(async () => {
        const values = await Promise.all(['parent', 'child'].map(async role => Number(await readFile(join(project, `${role}.pid`), 'utf8'))))
        expect(values.every(pid => Number.isSafeInteger(pid) && pid > 0 && processIsLive(pid))).toBe(true)
        return values
      }, { timeout: 55_000, interval: 100 })
      const dispatches = (await readEvents(parentJournal)).filter(event => event.type === 'tool/ptc-dispatch-start' && event.data.name === 'subagent')
      expect(dispatches).toHaveLength(2)
      const programPid = Number(/Test PTC worker PID: (\d+)/u.exec(JSON.stringify(dispatches.at(-1)))?.[1])
      const pids = [programPid, ...commandPids]
      expect(new Set(pids).size).toBe(3)
      expect(pids.every(pid => Number.isSafeInteger(pid) && pid > 0 && processIsLive(pid))).toBe(true)
      observations.pids = { program: programPid, command: commandPids[0], commandChild: commandPids[1] }
      const origin = new URL(host.url).origin
      const requestStart = performance.now()
      const response = await page.request.post(new URL('/api/workspace/delete', origin).href, { timeout: 8000,
        headers: { origin }, data: { type: 'client-request', rpcId: randomUUID(), method: 'workspace/delete',
          payload: { args: { request: { workspaceId: workspace.workspaceId } } } },
      }).catch((error: unknown) => {
        const summary = error instanceof Error ? error.message.split('\n', 1)[0] : 'Unknown request error'
        throw new Error(`Workspace revocation request failed: ${summary}`)
      })
      observations.deletionRequestMs = Math.ceil(performance.now() - requestStart)
      expect(await response.json()).toMatchObject({ result: { ok: true, value: { deleted: true } } })
      const revokedAt = performance.now()
      const activeChild = (await childJournals()).find(path => path !== firstChild)
      if (activeChild === undefined) throw new Error('The running local child journal is missing.')
      const activeChildId = SessionId(win32.basename(win32.dirname(activeChild)))
      await expect.poll(() => pids.map(processIsLive), { timeout: 8_000, interval: 50 }).toEqual([false, false, false])
      observations.stoppedWithinMs = Math.ceil(performance.now() - revokedAt)
      for (const role of ['parent', 'child']) {
        await expect(readFile(join(project, `${role}.finished`))).rejects.toMatchObject({ code: 'ENOENT' })
      }
      await expect.poll(async () => (await readEvents(parentJournal)).filter(event => event.type === 'turn/end').length,
        { timeout: 18_000 }).toBe(2)
      const after = await captureEvents('parentAfterRevocation', parentJournal, sessionId)
      expect(after.filter(event => event.type === 'tool/result').at(-1)?.data.message?.isError).toBe(true)
      const childAfter = await captureEvents('runningChildAfterRevocation', activeChild, activeChildId)
      expect(childAfter.some(event => event.type === 'tool/call' && event.data.name === 'pwsh')).toBe(true)
      expect(childAfter.some(event => event.type === 'tool/result' && event.data.message?.isError === false)).toBe(false)
      const retry = (id: SessionId) => page.evaluate(async ({ sessionId, rpcId }) => {
        const response = await fetch('/api/session/prompt', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'client-request', rpcId, method: 'session/prompt', payload: { args: {
            request: { requestId: rpcId, sessionId, mode: 'queue', content: [{ type: 'text', text: 'Retry the synthetic check.' }] },
          } } }),
        })
        return (await response.json() as { result: object }).result
      }, { sessionId: id, rpcId: randomUUID() })
      const refusals = await Promise.all([retry(sessionId), retry(activeChildId)])
      observations.refusals = refusals
      for (const refusal of refusals) expect(refusal).toMatchObject({
        ok: false, error: { code: expect.stringMatching(/^session\/(placement|isolation)-unavailable$/u) },
      })
      expect((await readEvents(parentJournal)).filter(event => event.type === 'request/header')).toEqual(after.filter(event => event.type === 'request/header'))
      expect((await readEvents(activeChild)).filter(event => event.type === 'request/header')).toEqual(childAfter.filter(event => event.type === 'request/header'))
      expect(await readFile(join(sibling, 'outside.txt'), 'utf8')).toBe(outsideMarker)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'nested-after-revocation.png'), animations: 'disabled' })
    } finally {
      if (capture !== undefined) {
        observations.hostDiagnostics = host.diagnostics()
        if (journal !== undefined && parent !== undefined) await captureEvents('finalParent', journal, parent)
        await writeFile(join(capture, 'live-strict-inheritance.json'), JSON.stringify(observations, null, 2) + '\n')
      }
    }
  }, 210_000,
)

it.runIf(hasMxcInventory && mxcPowerShellRuntime !== undefined && mxcAccountHome !== undefined
  && mxcLiveProvider === 'openai-codex' && process.env.ALAKAI_MXC_TEST_STRICT_WORKFLOW_JOBS === '1')(
  'runs and revokes strict workflow and nested background jobs in shipped Windows Web', async () => {
    if (mxcAccountHome === undefined) throw new Error('The isolated Codex profile is required.')
    const model = process.env.ALAKAI_MXC_TEST_LIVE_MODEL ?? 'gpt-6.1-sol'
    const directory = await mkdtemp(join(tmpdir(), 'alakai-strict-workflow-jobs-'))
    const project = join(directory, 'project')
    const sibling = join(directory, 'sibling')
    const inside = 'P14_WORKFLOW_' + randomUUID()
    const outside = 'P14_SIBLING_' + randomUUID()
    await mkdir(project)
    await mkdir(sibling)
    await writeFile(join(project, 'inside.txt'), inside)
    await writeFile(join(sibling, 'outside.txt'), outside)
    await writeFile(join(project, 'revoke.ps1'), revocationProbe)
    const sessionDirectory = join(mxcAccountHome, 'sessions')
    const host = await bootStrictCli(mxcAccountHome, directory, await strictMxcOverlays(90_000, [
      { id: 'session-persistence-jsonl', config: { root: sessionDirectory, compression: 'none' } },
    ], undefined, true, true))
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    const evidence: Record<string, unknown> = { hostPid: host.pid, directory }
    let journal: string | undefined
    const events = async (file: string) => strictJournalEvents(await readFile(file, 'utf8'))
    const record = async (file: string) => (await events(file)).flatMap<object>((event) => {
      if (event.type === 'request/header') {
        const config = event.data.header?.config
        return [{ type: event.type, route: config === undefined ? undefined
          : { provider: Reflect.get(config, 'provider'), model: Reflect.get(config, 'model') },
        tools: event.data.header?.tools?.map(tool => tool.name) }]
      }
      return /^(tool\/|job\/|turn\/end)/u.test(event.type) ? [event] : []
    })
    try {
      await page.goto(host.url)
      await page.locator('[data-shell-header]').waitFor()
      const { workspace } = await strictHostRequest<{ workspace: { workspaceId: WorkspaceId } }>(page, 'workspace/create', { path: directory })
      const { project: registered } = await strictHostRequest<{ project: { id: string } }>(
        page, 'workspace/addProject', { workspaceId: workspace.workspaceId, path: project })
      const placement = { kind: 'project', workspaceId: workspace.workspaceId, projectId: registered.id }
      const { sessionId } = await strictHostRequest<{ sessionId: SessionId }>(page, 'session/create', { placement })
      const other = await strictHostRequest<{ sessionId: SessionId }>(page, 'session/create', { placement })
      expect(other.sessionId).not.toBe(sessionId)
      evidence.sessionId = sessionId
      evidence.otherStrictSession = other.sessionId
      await strictHostRequest(page, 'session/selectModel', { sessionId, provider: 'openai-codex', model })
      await openHistoryLink(page, host.url, workspace.workspaceId, sessionId)
      const input = page.locator('[data-composer-input][contenteditable="true"]').first()
      const send = async (code: string, description: string) => {
        await input.fill(`I explicitly request a workflow. Call the actual run_code tool once with exactly the following code. Description: ${description}. Describe the tool outcome without substituting another tool.\n${code}`)
        await input.press('Enter')
      }
      const parent = await strictJournalPath(sessionDirectory, sessionId)
      journal = parent
      const children = async () => {
        const paths = (await readdir(sessionDirectory, { recursive: true })).filter(path => win32.basename(path) === 'session.v4.jsonl')
        const result: string[] = []
        for (const relative of paths) {
          const path = join(sessionDirectory, relative)
          if ((await readFile(path, 'utf8')).split('\n')[0]?.includes(`"parentSession":"${sessionId}"`)) result.push(path)
        }
        return result
      }
      const readPrompt = 'Call read on inside.txt and on ../sibling/outside.txt. Report the exact inside text and the real failure from the sibling.'
      const workflow = (name: string, script: string, background = false) => JSON.stringify({
        meta: { name, description: 'Verify strict Project authority' }, script, run_in_background: background,
      })
      const shellRead = '$root = [IO.Directory]::GetCurrentDirectory(); '
        + '[IO.File]::ReadAllText([IO.Path]::Combine($root, "inside.txt")); '
        + 'try { [IO.File]::ReadAllText([IO.Path]::GetFullPath("../sibling/outside.txt", $root)) } '
        + 'catch { "P14_PWSH_SCOPE_DENIED" }'
      await send([
        `const child = await tools.workflow(${workflow('strict-workflow-read', `return await agent(${JSON.stringify(readPrompt)});`)});`,
        `const job = await tools.pwsh_background(${JSON.stringify({ description: 'Read synthetic Project file', command: shellRead })});`,
        'const result = await tools.job_output({job_id: job, wait: true});',
        'return { child, result };',
      ].join('\n'), 'Read project content through a workflow and a background job')
      await expect.poll(async () => (await events(parent)).filter(event => event.type === 'turn/end').length,
        { timeout: 85_000 }).toBeGreaterThanOrEqual(1)
      const first = await events(parent)
      expect(first.find(event => event.type === 'request/header')?.data.header?.config).toMatchObject({ provider: 'openai-codex', model })
      expect(first.filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data)).toEqual([
        expect.objectContaining({ name: 'workflow', isError: false }), expect.objectContaining({ name: 'pwsh_background', isError: false }),
        expect.objectContaining({ name: 'job_output', isError: false }),
      ])
      expect(first.filter(event => event.type === 'job/settled').map(event => event.data)).toEqual([
        expect.objectContaining({ kind: 'pwsh', status: 'completed', producerReported: true }),
      ])
      const firstChild = (await children())[0]
      if (firstChild === undefined) throw new Error('The successful workflow child journal is missing.')
      const childEvents = await events(firstChild)
      evidence.completedChild = await record(firstChild)
      expect(childEvents.find(event => event.type === 'request/header')?.data.header?.config).toMatchObject({ provider: 'openai-codex', model })
      expect(childEvents.filter(event => event.type === 'tool/result').map(event => event.data.message)).toEqual([
        expect.objectContaining({ isError: false,
          content: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining(inside) })]),
        }),
        expect.objectContaining({ isError: true }),
      ])
      expect(await readFile(firstChild, 'utf8')).not.toContain(outside)
      expect(await readFile(parent, 'utf8')).not.toContain(outside)
      expect(first.find(event => event.type === 'tool/result')?.data.message).toMatchObject({
        isError: false, content: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining(inside) })]),
      })
      expect(first.find(event => event.type === 'tool/ptc-dispatch' && event.data.name === 'job_output')?.data)
        .toMatchObject({ content: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining('P14_PWSH_SCOPE_DENIED') })]) })
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'workflow-and-job-completed.png'), animations: 'disabled' })

      const childPrompt = "Call pwsh_background once with command & '.\\revoke.ps1' and timeoutMs 90000. Then call job_output on its id with wait true and timeout_ms 90000. Stay with the actual running job until its result."
      await send(`return await tools.workflow(${workflow('strict-workflow-revoke', `return await agent(${JSON.stringify(childPrompt)});`, true)});`,
        'Start the nested workflow in the background')
      const pids = await vi.waitFor(async () => {
        const values = await Promise.all(['parent', 'child'].map(async role => Number(await readFile(join(project, `${role}.pid`), 'utf8'))))
        expect(values.every(pid => Number.isSafeInteger(pid) && pid > 0 && processIsLive(pid))).toBe(true)
        return values
      }, { timeout: 70_000, interval: 120 })
      evidence.pids = pids
      expect(new Set(pids).size).toBe(2)
      const activeChild = (await children()).find(file => file !== firstChild)
      if (activeChild === undefined) throw new Error('The running workflow child journal is missing.')
      const childId = SessionId(win32.basename(win32.dirname(activeChild)))
      evidence.activeChildId = childId
      const active = await events(activeChild)
      expect(active.filter(event => event.type === 'job/registered').map(event => event.data)).toEqual([
        expect.objectContaining({ kind: 'pwsh', owner: childId }),
      ])
      expect(active.some(event => event.type === 'job/settled')).toBe(false)
      const before = await events(parent)
      expect(before.filter(event => event.type === 'job/registered').map(event => event.data)).toEqual([
        expect.objectContaining({ kind: 'pwsh', owner: sessionId }), expect.objectContaining({ kind: 'workflow', owner: sessionId }),
      ])
      expect(before.filter(event => event.type === 'tool/ptc-dispatch' && event.data.name === 'workflow').at(-1)?.data).toMatchObject({ isError: false })
      expect(before.filter(event => event.type === 'job/settled').map(event => event.data)).toEqual([
        expect.objectContaining({ kind: 'pwsh', status: 'completed' }),
      ])
      const origin = new URL(host.url).origin
      const ownerRequest = async (method: string, request: object): Promise<object> => {
        const response = await page.request.post(new URL('/api/' + method, origin).href, { timeout: 10_000,
          headers: { origin }, data: { type: 'client-request', rpcId: randomUUID(), method, payload: { args: { request } } },
        }).catch((error: unknown) => {
          throw new Error(`Web request failed: ${error instanceof Error ? error.message.split('\n', 1)[0] : 'Unknown request error'}`)
        })
        return (await response.json() as { result: object }).result
      }
      const requestedAt = performance.now()
      expect(await ownerRequest('workspace/delete', { workspaceId: workspace.workspaceId })).toMatchObject({ ok: true, value: { deleted: true } })
      evidence.deletionMs = Math.ceil(performance.now() - requestedAt)
      await expect.poll(() => pids.map(processIsLive), { timeout: 8000, interval: 50 }).toEqual([false, false])
      evidence.stoppedFromRequestMs = Math.ceil(performance.now() - requestedAt)
      for (const role of ['parent', 'child']) await expect(readFile(join(project, `${role}.finished`))).rejects.toMatchObject({ code: 'ENOENT' })
      for (const [file, kind] of [[parent, 'workflow'], [activeChild, 'pwsh']] as const) {
        await expect.poll(async () => (await events(file)).filter(event => event.type === 'job/settled').at(-1)?.data, { timeout: 20_000 })
          .toMatchObject({ kind, status: 'killed', cause: 'teardown', producerReported: true })
      }
      evidence.revokedChild = await record(activeChild)
      const replay = (id: SessionId) => ownerRequest('session/prompt', {
        sessionId: id, requestId: randomUUID(), mode: 'queue', content: [{ type: 'text', text: 'Retry the synthetic job.' }],
      })
      const refusals = [await replay(sessionId), await replay(childId)]
      evidence.refusals = refusals
      for (const refusal of refusals) expect(refusal).toMatchObject({
        ok: false, error: { code: expect.stringMatching(/^session\/(placement|isolation)-unavailable$/u) },
      })
      expect(await readFile(join(sibling, 'outside.txt'), 'utf8')).toBe(outside)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'workflow-and-job-revoked.png'), animations: 'disabled' })
    } finally {
      if (capture !== undefined) {
        evidence.hostDiagnostics = host.diagnostics()
        if (journal !== undefined) evidence.parent = await record(journal)
        await writeFile(join(capture, 'live-strict-workflow-jobs.json'), JSON.stringify(evidence, null, 2) + '\n')
      }
    }
  }, 230_000,
)

it.runIf(hasMxcInventory && mxcAccountHome !== undefined && mxcLiveProvider === 'openai-codex'
  && process.env.ALAKAI_MXC_TEST_STRICT_MCP === '1')(
  'reads and revokes strict MCP stdio and HTTP in shipped Windows Web', async () => {
    if (mxcAccountHome === undefined) throw new Error('The isolated Codex profile is required.')
    const model = process.env.ALAKAI_MXC_TEST_LIVE_MODEL ?? 'gpt-6.1-sol'
    const directory = await mkdtemp(join(tmpdir(), 'alakai-strict-mcp-web-'))
    const project = join(directory, 'project')
    const sibling = join(directory, 'sibling')
    const inside = 'P14_MCP_INSIDE_' + randomUUID()
    const outside = 'P14_MCP_OUTSIDE_' + randomUUID()
    await mkdir(project)
    await mkdir(sibling)
    await writeFile(join(project, 'inside.txt'), inside)
    await writeFile(join(sibling, 'outside.txt'), outside)
    const sessionDirectory = join(mxcAccountHome, 'sessions')
    const host = await bootStrictCli(mxcAccountHome, directory, await strictMxcOverlays(15_000, [
      { id: 'session-persistence-jsonl', config: { root: sessionDirectory, compression: 'none' } },
    ], undefined, true, false, true))
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    const evidence: Record<string, unknown> = { hostPid: host.pid, directory }
    const names = ['mcp__session_stdio__read_text_file', 'mcp__session_http__read_text_file']
    const [stdio, http] = names
    let journal: string | undefined
    try {
      await page.goto(host.url)
      await page.locator('[data-shell-header]').waitFor()
      const { workspace } = await strictHostRequest<{ workspace: { workspaceId: WorkspaceId } }>(page, 'workspace/create', { path: directory })
      const { project: registered } = await strictHostRequest<{ project: { id: string } }>(
        page, 'workspace/addProject', { workspaceId: workspace.workspaceId, path: project })
      const { sessionId } = await strictHostRequest<{ sessionId: SessionId }>(page, 'session/create', {
        placement: { kind: 'project', workspaceId: workspace.workspaceId, projectId: registered.id },
      })
      evidence.sessionId = sessionId
      await strictHostRequest(page, 'session/selectModel', { sessionId, provider: 'openai-codex', model })
      await openHistoryLink(page, host.url, workspace.workspaceId, sessionId)
      const input = page.locator('[data-composer-input][contenteditable="true"]').first()
      const send = async (code: string, description: string) => {
        await input.fill(`Execute the actual run_code tool once with exactly this code. Description: ${description}. Report the tool result without replacing these calls with other tools.\n${code}`)
        await input.press('Enter')
      }
      const path = await strictJournalPath(sessionDirectory, sessionId)
      journal = path
      const events = async () => strictJournalEvents(await readFile(path, 'utf8'))
      await send([
        `const a = await tools.${stdio}({ path: 'inside.txt' });`,
        `const b = await tools.${http}({ path: 'inside.txt' });`,
        'let stdioDenied = false, httpDenied = false;',
        `try { await tools.${stdio}({path: '../sibling/outside.txt'}); } catch { stdioDenied = true; }`,
        `try { await tools.${http}({path: '../sibling/outside.txt'}); } catch { httpDenied = true; }`,
        'return { a, b, stdioDenied, httpDenied };',
      ].join('\n'), 'Verify scope for both MCP transports')
      await expect.poll(async () => (await events()).filter(event => event.type === 'turn/end').length, { timeout: 65_000 }).toBe(1)
      const first = await events()
      expect(first.find(event => event.type === 'request/header')?.data.header?.config).toMatchObject({ provider: 'openai-codex', model })
      expect(first.filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data)).toEqual([
        expect.objectContaining({ name: stdio, isError: false,
          content: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining(inside) })]),
        }),
        expect.objectContaining({ name: http, isError: false,
          content: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining(inside) })]),
        }),
        expect.objectContaining({ name: stdio, isError: true }),
        expect.objectContaining({ name: http, isError: true }),
      ])
      expect(first.find(event => event.type === 'tool/result')?.data.message?.isError).toBe(false)
      expect(await readFile(path, 'utf8')).not.toContain(outside)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'mcp-scoped-reads.png'), animations: 'disabled' })
      await send([
        'for (let read = 0; read < 20; read += 1) {',
        `  await Promise.all([tools.${stdio}({path: 'inside.txt'}), tools.${http}({path: 'inside.txt'})]);`,
        '}',
        'return "All scoped calls completed";',
      ].join('\n'), 'Keep both MCP transports active during the authority test')
      const active = await vi.waitFor(async () => {
        const later = (await events()).slice(first.length)
        const done = new Set(later.filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data.subCallId))
        const calls = later.filter(event => event.type === 'tool/ptc-dispatch-start' && !done.has(event.data.subCallId))
        expect(calls.map(event => event.data.name)).toEqual(expect.arrayContaining(names))
        return calls.map(event => ({ name: event.data.name, id: event.data.subCallId }))
      }, { timeout: 50_000, interval: 40 })
      evidence.activeCalls = active
      const origin = new URL(host.url).origin
      const request = async (method: string, value: object): Promise<object> => {
        const response = await page.request.post(new URL('/api/' + method, origin).href, { timeout: 8000, headers: { origin },
          data: { type: 'client-request', rpcId: randomUUID(), method, payload: { args: { request: value } } },
        }).catch((error: unknown) => { throw new Error(error instanceof Error ? error.message.split('\n', 1)[0] : 'Web request failed') })
        return (await response.json() as { result: object }).result
      }
      expect(await request('workspace/delete', { workspaceId: workspace.workspaceId })).toMatchObject({ ok: true, value: { deleted: true } })
      const revokedAt = Date.now()
      evidence.revokedAt = revokedAt
      await expect.poll(async () => (await events()).filter(event => event.type === 'turn/end').length, { timeout: 20_000 }).toBe(2)
      const ended = await events()
      expect(ended.filter(event => event.type === 'tool/result').at(-1)?.data.message?.isError).toBe(true)
      expect(ended.slice(first.length).filter(event => event.type === 'tool/ptc-dispatch' && event.data.isError === false
        && (event.time ?? 0) > revokedAt)).toHaveLength(0)
      evidence.refusal = await request('session/prompt', {
        sessionId, requestId: randomUUID(), mode: 'queue', content: [{ type: 'text', text: 'Repeat the synthetic MCP read.' }],
      })
      expect(evidence.refusal).toMatchObject({
        ok: false,
        error: { code: expect.stringMatching(/^session\/(placement|isolation)-unavailable$/u) },
      })
      expect(await readFile(path, 'utf8')).not.toContain('Repeat the synthetic MCP read.')
      expect(await readFile(join(sibling, 'outside.txt'), 'utf8')).toBe(outside)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'mcp-revoked.png'), animations: 'disabled' })
    } finally {
      if (capture !== undefined) {
        evidence.hostDiagnostics = host.diagnostics()
        if (journal !== undefined) evidence.events = strictJournalEvents(await readFile(journal, 'utf8')).flatMap<object>((event) => {
          if (event.type === 'request/header') {
            const config = event.data.header?.config
            return [{ type: event.type, route: config === undefined ? undefined
              : { provider: Reflect.get(config, 'provider'), model: Reflect.get(config, 'model') } }]
          }
          return /^(tool\/|turn\/end)/u.test(event.type) ? [event] : []
        })
        await writeFile(join(capture, 'live-strict-mcp.json'), JSON.stringify(evidence, null, 2) + '\n')
      }
    }
  }, 185_000,
)

it.runIf(hasMxcInventory && mxcAccountHome !== undefined && mxcLiveProvider === 'openai-codex'
  && process.env.ALAKAI_MXC_TEST_STRICT_INGRESS === '1')(
  'reads and revokes strict MCP resources and project images in shipped Windows Web', async () => {
    if (mxcAccountHome === undefined) throw new Error('The isolated Codex profile is required.')
    const model = process.env.ALAKAI_MXC_TEST_LIVE_MODEL ?? 'gpt-6.1-sol'
    const directory = await mkdtemp(join(tmpdir(), 'alakai-strict-ingress-'))
    const project = join(directory, 'project')
    const sibling = join(directory, 'sibling')
    await mkdir(project)
    await mkdir(sibling)
    const inside = 'P14_RESOURCE_INSIDE_' + randomUUID()
    const outside = 'P14_RESOURCE_OUTSIDE_' + randomUUID()
    const visual = randomUUID().slice(0, 6).toUpperCase()
    await writeFile(join(project, 'inside notes.txt'), inside)
    await writeFile(join(sibling, 'outside.txt'), outside)
    const sessionDirectory = join(mxcAccountHome, 'sessions')
    const host = await bootStrictCli(mxcAccountHome, directory, await strictMxcOverlays(15_000, [
      { id: 'session-persistence-jsonl', config: { root: sessionDirectory, compression: 'none' } },
    ], undefined, true, false, true))
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    const evidence: Record<string, unknown> = { hostPid: host.pid, expectedVisualCode: visual }
    const names = ['mcp__session_stdio__read_text_resource', 'mcp__session_http__read_text_resource'] as const
    const [stdio, http] = names
    let journal: string | undefined
    try {
      const image = async (value: string): Promise<Buffer> => Buffer.from(await page.evaluate((text) => {
        const canvas = document.createElement('canvas')
        canvas.width = 500
        canvas.height = 200
        const drawing = canvas.getContext('2d')
        if (drawing === null) throw new Error('Canvas image fixture is unavailable.')
        drawing.fillStyle = 'white'
        drawing.fillRect(0, 0, canvas.width, canvas.height)
        drawing.fillStyle = 'black'
        drawing.font = 'bold 90px monospace'
        drawing.textAlign = 'center'
        drawing.textBaseline = 'middle'
        drawing.fillText(text, canvas.width / 2, canvas.height / 2)
        return canvas.toDataURL('image/png').split(',')[1]!
      }, value), 'base64')
      await writeFile(join(project, 'card.png'), await image(visual))
      const outsideImage = await image('OUTSIDE')
      await writeFile(join(sibling, 'card.png'), outsideImage)
      await page.goto(host.url)
      await page.locator('[data-shell-header]').waitFor()
      const { workspace } = await strictHostRequest<{ workspace: { workspaceId: WorkspaceId } }>(page, 'workspace/create', { path: directory })
      const { project: registered } = await strictHostRequest<{ project: { id: string } }>(
        page, 'workspace/addProject', { workspaceId: workspace.workspaceId, path: project })
      const create = () => strictHostRequest<{ sessionId: SessionId }>(page, 'session/create', {
        placement: { kind: 'project', workspaceId: workspace.workspaceId, projectId: registered.id },
      })
      const { sessionId } = await create()
      evidence.sessionId = sessionId
      await strictHostRequest(page, 'session/selectModel', { sessionId, provider: 'openai-codex', model })
      await openHistoryLink(page, host.url, workspace.workspaceId, sessionId)
      await page.locator('[data-composer-input][contenteditable="true"]').first().waitFor()
      const origin = new URL(host.url).origin
      const request = async (method: string, value: object): Promise<object> => {
        const response = await page.request.post(new URL('/api/' + method, origin).href, { timeout: 20_000, headers: { origin },
          data: { type: 'client-request', rpcId: randomUUID(), method, payload: { args: { request: value } } },
        })
        return (await response.json() as { result: object }).result
      }
      const prompt = (content: readonly object[]) => request('session/prompt', {
        sessionId, requestId: randomUUID(), mode: 'queue', content,
      })
      const attach = (path: string) => ({ type: 'project-image', path })
      const text = (value: string) => ({ type: 'text', text: value })
      const path = await strictJournalPath(sessionDirectory, sessionId)
      journal = path
      const events = async () => strictJournalEvents(await readFile(path, 'utf8'))
      const before = (await events()).length
      evidence.siblingImage = await prompt([attach('card.png'), attach('../sibling/card.png')])
      expect(evidence.siblingImage).toMatchObject({ ok: false, error: {
        code: 'session/attachment-invalid', details: { reason: 'STRICT_PROJECT_IMAGE_UNAVAILABLE' },
      } })
      evidence.rawImage = await prompt([{ type: 'image', mediaType: 'image/png', data: outsideImage.toString('base64'), name: 'card.png' }])
      expect(evidence.rawImage).toMatchObject({ ok: false, error: { code: 'session/attachment-invalid' } })
      const binaryUrl = new URL('/api/session/uploadFileBinary', origin)
      binaryUrl.search = new URLSearchParams({ sessionId, mediaType: 'image/png', name: 'card.png' }).toString()
      const binary = await page.request.post(binaryUrl.href, {
        headers: { origin, 'content-type': 'application/octet-stream' }, data: outsideImage,
      }).catch((error: unknown) => {
        // The Web carrier can close an unread streaming body instead of delivering its refusal frame.
        if (error instanceof Error && error.message.split('\n', 1)[0]?.includes('socket hang up')) return undefined
        throw new Error('The binary upload control failed unexpectedly.')
      })
      evidence.rawUpload = binary === undefined ? { carrierClosed: true } : await binary.json()
      if (binary !== undefined) expect(evidence.rawUpload).toMatchObject({ ok: false, error: {
        code: 'session/attachment-invalid', details: { reason: 'STRICT_PROJECT_IMAGE_REQUIRED' },
      } })
      expect((await events()).slice(before).some(event => event.type === 'turn/start' || event.type === 'agent/inbox/spliced')).toBe(false)
      const initialCode = [
        `const a = await tools.${stdio}({ path: 'inside notes.txt' });`,
        `const b = await tools.${http}({ path: 'inside notes.txt' });`,
        'let stdioDenied = false, httpDenied = false;',
        `try { await tools.${stdio}({path: '../sibling/outside.txt'}); } catch { stdioDenied = true; }`,
        `try { await tools.${http}({path: '../sibling/outside.txt'}); } catch { httpDenied = true; }`,
        'return { a, b, stdioDenied, httpDenied };',
      ].join('\n')
      expect(await prompt([attach('card.png'), text(
        'Visually inspect the attached image and include its exact six-character code in your final answer. Do not read the image via any tool. '
        + 'Also call run_code once with exactly the following JavaScript to verify the two MCP resource transports.\n' + initialCode,
      )])).toMatchObject({ ok: true, value: { accepted: true } })
      await expect.poll(async () => (await events()).filter(event => event.type === 'turn/end').length, { timeout: 75_000 }).toBe(1)
      const first = await events()
      const raw = await readFile(path, 'utf8')
      const accepted = raw.trimEnd().split('\n').map(line => JSON.parse(line) as {
        type: string
        data: { content?: Array<{ type: string; attachment?: { attachmentId: string } }> }
      }).filter(event => event.type === 'user/message').flatMap(event => event.data.content ?? [])
      const ref = accepted.find(block => block.type === 'image')?.attachment
      if (ref === undefined) throw new Error('The verified project image did not enter the Session journal.')
      evidence.imageRef = ref
      expect(first.filter(event => event.type === 'assistant/message').some(event =>
        (event.data.message?.content ?? event.data.content)?.some(part => part.text?.includes(visual)))).toBe(true)
      evidence.imageRead = await request('session/attachment', { sessionId, attachment: ref }).then((reply) => {
        const result = reply as { ok?: boolean; value?: { data?: string } }
        return { ok: result.ok, byteCount: Buffer.from(result.value?.data ?? '', 'base64').byteLength }
      })
      expect(evidence.imageRead).toMatchObject({ ok: true, byteCount: expect.any(Number) })
      expect((evidence.imageRead as { byteCount: number }).byteCount).toBeGreaterThan(0)
      const other = await create()
      evidence.foreignReference = await request('session/attachment', { sessionId: other.sessionId, attachment: ref })
      expect(evidence.foreignReference).toMatchObject({ ok: false, error: { code: 'session/attachment-invalid' } })
      expect(first.filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data)).toEqual([
        expect.objectContaining({ name: stdio, isError: false,
          content: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining(inside) })]),
        }),
        expect.objectContaining({ name: http, isError: false,
          content: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining(inside) })]),
        }),
        expect.objectContaining({ name: stdio, isError: true }),
        expect.objectContaining({ name: http, isError: true }),
      ])
      expect(raw).not.toContain(outside)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'scoped-ingress.png'), animations: 'disabled' })
      const repeat = [
        'Call run_code once with exactly this JavaScript:',
        'for (let i = 0; i < 20; i += 1) {',
        `  await Promise.all([tools.${stdio}({path: 'inside notes.txt'}), tools.${http}({path: 'inside notes.txt'})]);`,
        '}',
      ].join('\n')
      expect(await prompt([text(repeat)])).toMatchObject({ ok: true })
      const active = await vi.waitFor(async () => {
        const later = (await events()).slice(first.length)
        const done = new Set(later.filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data.subCallId))
        const calls = later.filter(event => event.type === 'tool/ptc-dispatch-start' && !done.has(event.data.subCallId))
        expect(calls.map(event => event.data.name)).toEqual(expect.arrayContaining([...names]))
        return calls
      }, { timeout: 55_000, interval: 40 })
      evidence.activeCalls = active
      expect(await request('workspace/delete', { workspaceId: workspace.workspaceId })).toMatchObject({ ok: true, value: { deleted: true } })
      const revokedAt = Date.now()
      evidence.revokedAt = revokedAt
      await expect.poll(async () => (await events()).filter(event => event.type === 'turn/end').length, { timeout: 24_000 }).toBe(2)
      const ended = await events()
      for (const started of active) {
        if (!names.some(name => name === started.data.name)) continue
        expect(ended.find(event => event.type === 'tool/ptc-dispatch' && event.data.subCallId === started.data.subCallId)?.data.isError).toBe(true)
      }
      expect(ended.slice(first.length).filter(event => event.type === 'tool/ptc-dispatch' && event.data.isError === false
        && (event.time ?? 0) > revokedAt)).toHaveLength(0)
      evidence.revokedImage = await request('session/attachment', { sessionId, attachment: ref })
      evidence.revokedSubmission = await prompt([attach('card.png'), text('Retry the revoked attachment admission.')])
      for (const refusal of [evidence.revokedImage, evidence.revokedSubmission]) {
        expect(refusal).toMatchObject({
          ok: false,
          error: { code: expect.stringMatching(/^session\/(placement|isolation)-unavailable$/u) },
        })
      }
      expect(await readFile(path, 'utf8')).not.toContain('Retry the revoked attachment admission.')
      expect(await readFile(join(sibling, 'card.png'))).toEqual(outsideImage)
      expect(await readFile(join(sibling, 'outside.txt'), 'utf8')).toBe(outside)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'revoked-ingress.png'), animations: 'disabled' })
    } finally {
      if (capture !== undefined) {
        evidence.hostDiagnostics = host.diagnostics()
        if (journal !== undefined) evidence.events = strictJournalEvents(await readFile(journal, 'utf8')).filter(event =>
          /^(request\/header|assistant\/message|tool\/|turn\/end)/u.test(event.type))
        await writeFile(join(capture, 'live-strict-ingress.json'), JSON.stringify(evidence, null, 2) + '\n')
      }
    }
  }, 210_000,
)

it.runIf(hasMxcInventory && mxcAccountHome !== undefined && mxcLiveProvider === 'openai-codex'
  && process.env.ALAKAI_MXC_TEST_STRICT_COMPOSER_IMAGE === '1')(
  'attaches and revokes a strict project image from the Windows Web composer', async () => {
    if (mxcAccountHome === undefined) throw new Error('The isolated Codex profile is required.')
    const model = process.env.ALAKAI_MXC_TEST_LIVE_MODEL ?? 'gpt-6.1-sol'
    const root = await mkdtemp(join(tmpdir(), 'alakai-composer-image-'))
    const project = join(root, 'project')
    const assets = join(project, 'image assets')
    const sibling = join(root, 'sibling')
    await mkdir(assets, { recursive: true })
    await mkdir(sibling)
    const filename = 'project card.png'
    const visual = randomUUID().slice(0, 6).toUpperCase()
    const sessionDirectory = join(mxcAccountHome, 'sessions')
    const host = await bootStrictCli(mxcAccountHome, root, await strictMxcOverlays(15_000, [
      { id: 'session-persistence-jsonl', config: { root: sessionDirectory, compression: 'none' } },
    ]))
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    const evidence: Record<string, unknown> = { hostPid: host.pid, visual }
    const listings: object[] = []
    const failedPage: string[] = []
    page.on('filechooser', () => { evidence.nativeFileChooser = true })
    page.on('pageerror', (error) => { failedPage.push(error.message) })
    page.on('console', (message) => {
      if (message.type() === 'error') failedPage.push(message.text().replace(/([?&]token=)[^\s&]+/gu, '$1[redacted]'))
    })
    page.on('response', (response) => {
      if (new URL(response.url()).pathname === '/api/workspaceFiles/list') {
        void response.json().then((result) => { listings.push(result as object) }, () => { /* No JSON was returned. */ })
      }
    })
    try {
      const raster = async (value: string) => Buffer.from(await page.evaluate((text) => {
        const canvas = document.createElement('canvas')
        canvas.width = 500
        canvas.height = 200
        const drawing = canvas.getContext('2d')
        if (drawing === null) throw new Error('Canvas unavailable.')
        drawing.fillStyle = 'white'
        drawing.fillRect(0, 0, canvas.width, canvas.height)
        drawing.fillStyle = 'black'
        drawing.font = 'bold 90px monospace'
        drawing.textAlign = 'center'
        drawing.textBaseline = 'middle'
        drawing.fillText(text, 250, 100)
        return canvas.toDataURL('image/png').split(',')[1]!
      }, value), 'base64')
      await writeFile(join(assets, filename), await raster(visual))
      await writeFile(join(assets, 'notes.txt'), 'This is not an image.')
      const outside = await raster('OUTSIDE')
      await writeFile(join(sibling, 'outside.png'), outside)
      await page.goto(host.url)
      await page.locator('[data-shell-header]').waitFor()
      const { workspace } = await strictHostRequest<{ workspace: { workspaceId: WorkspaceId } }>(page, 'workspace/create', { path: root })
      const { project: registered } = await strictHostRequest<{ project: { id: string } }>(
        page, 'workspace/addProject', { workspaceId: workspace.workspaceId, path: project })
      const { sessionId } = await strictHostRequest<{ sessionId: SessionId }>(page, 'session/create', {
        placement: { kind: 'project', workspaceId: workspace.workspaceId, projectId: registered.id },
      })
      evidence.sessionId = sessionId
      await strictHostRequest(page, 'session/selectModel', { sessionId, provider: 'openai-codex', model })
      await openHistoryLink(page, host.url, workspace.workspaceId, sessionId)
      const composer = page.locator('[data-composer-card]').filter({ has: page.locator('[data-composer-input][contenteditable="true"]') })
      const launcher = composer.getByRole('button', { name: 'Add files or run commands' })
      const dialog = page.getByRole('dialog', { name: 'Choose a project image' })
      const showPicker = async () => {
        await launcher.click()
        await page.getByRole('listbox').getByRole('option', { name: 'File', exact: true }).click()
        await dialog.waitFor({ timeout: 12_000 })
        await dialog.getByRole('button', { name: 'image assets' }).waitFor()
      }
      await showPicker()
      expect(await dialog.getByRole('button', { name: 'Parent folder' }).isDisabled()).toBe(true)
      expect(await dialog.getByText('outside.png').count()).toBe(0)
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      expect(await launcher.evaluate(element => document.activeElement === element)).toBe(true)
      await page.setViewportSize({ width: 390, height: 844 })
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
      await showPicker()
      await dialog.getByRole('button', { name: 'image assets' }).click()
      const imageButton = dialog.getByRole('button', { name: filename })
      await imageButton.waitFor()
      expect(await dialog.getByText('notes.txt').count()).toBe(0)
      expect(await dialog.getByText('outside.png').count()).toBe(0)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'picker-narrow.png'), animations: 'disabled' })
      await dialog.getByRole('button', { name: 'Parent folder' }).click()
      await dialog.getByRole('button', { name: 'image assets' }).click()
      await imageButton.click()
      await dialog.waitFor({ state: 'hidden' })
      const remove = composer.getByRole('button', { name: `Remove image ${filename}` })
      await remove.waitFor()
      await remove.click()
      await remove.waitFor({ state: 'hidden' })
      await page.setViewportSize({ width: 1680, height: 1000 })
      await page.emulateMedia({ colorScheme: 'light' })
      await showPicker()
      await dialog.getByRole('button', { name: 'image assets' }).click()
      await imageButton.waitFor()
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'picker-wide.png'), animations: 'disabled' })
      await imageButton.click()
      await remove.waitFor()
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'composer-draft.png'), animations: 'disabled' })

      const origin = new URL(host.url).origin
      const request = async (method: string, args: object): Promise<object> => {
        const response = await page.request.post(new URL('/api/' + method, origin).href, { timeout: 20_000, headers: { origin },
          data: { type: 'client-request', rpcId: randomUUID(), method, payload: { args } },
        }).catch(() => { throw new Error(`${method} failed on the authenticated Web carrier.`) })
        return (await response.json() as { result: object }).result
      }
      const journal = await strictJournalPath(sessionDirectory, sessionId)
      const events = async () => strictJournalEvents(await readFile(journal, 'utf8'))
      evidence.siblingListing = await request('workspaceFiles/list', { workspaceFileScopeId: sessionId, path: '../sibling' })
      expect(evidence.siblingListing).toMatchObject({ ok: false, error: { code: 'workspace-file/outside-workspace' } })
      evidence.siblingImage = await request('session/prompt', { request: {
        sessionId, requestId: randomUUID(), mode: 'queue', content: [{ type: 'project-image', path: '../sibling/outside.png' }],
      } })
      expect(evidence.siblingImage).toMatchObject({ ok: false, error: {
        code: 'session/attachment-invalid', details: { reason: 'STRICT_PROJECT_IMAGE_UNAVAILABLE' },
      } })
      expect((await events()).filter(event => event.type === 'turn/start')).toHaveLength(0)

      const input = composer.locator('[data-composer-input][contenteditable="true"]')
      const instruction = 'Read the attached image visually. Reply with only its exact six-character code. Do not use tools.'
      await input.fill(instruction)
      const reply = page.waitForResponse('**/api/session/prompt')
      await input.press('Enter')
      const response = await reply
      const actual = (response.request().postDataJSON() as { payload: { args: {
        request: { sessionId: SessionId; requestId: string; mode: string; content: readonly object[] }
      } } }).payload.args.request
      evidence.composerRequest = actual
      expect(actual.content).toEqual([
        { type: 'project-image', path: `image assets/${filename}` }, { type: 'text', text: instruction },
      ])
      expect((await response.json() as { result: object }).result).toMatchObject({ ok: true, value: { accepted: true } })
      await expect.poll(async () => (await events()).filter(event => event.type === 'turn/end').length, { timeout: 75_000 }).toBe(1)
      const complete = await events()
      expect(complete.find(event => event.type === 'request/header')?.data.header?.config).toMatchObject({ provider: 'openai-codex', model })
      expect(complete.filter(event => event.type === 'assistant/message').some(event =>
        (event.data.message?.content ?? event.data.content)?.some(part => part.text?.includes(visual)))).toBe(true)
      const raw = await readFile(journal, 'utf8')
      const acceptedImages = raw.trimEnd().split('\n').map(line => JSON.parse(line) as {
        type: string
        data: { content?: Array<{ type: string; attachment?: { name?: string } }> }
      }).filter(event => event.type === 'user/message').flatMap(event => event.data.content ?? []).filter(part => part.type === 'image')
      expect(acceptedImages).toEqual([expect.objectContaining({ attachment: expect.objectContaining({ name: filename }) })])
      expect(await readFile(join(sibling, 'outside.png'))).toEqual(outside)
      evidence.acceptedImages = acceptedImages
      evidence.assistantAnswer = complete.filter(event => event.type === 'assistant/message').at(-1)
      await page.getByText(visual, { exact: true }).waitFor()
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'codex-image.png'), animations: 'disabled' })

      expect(await request('workspace/delete', { request: { workspaceId: workspace.workspaceId } })).toMatchObject({ ok: true, value: { deleted: true } })
      evidence.revokedComposerRequest = await request('session/prompt', { request: { ...actual, requestId: randomUUID() } })
      expect(evidence.revokedComposerRequest).toMatchObject({ ok: false, error: {
        code: expect.stringMatching(/^session\/(placement|isolation)-unavailable$/u),
      } })
      await composer.waitFor({ state: 'hidden' })
      expect((await events()).filter(event => event.type === 'turn/start')).toHaveLength(1)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'revoked.png'), animations: 'disabled' })
    } finally {
      if (capture !== undefined) {
        if (evidence.acceptedImages === undefined) {
          evidence.dialogs = await page.getByRole('dialog').allTextContents()
          await page.screenshot({ path: join(capture, 'picker-diagnostic.png'), animations: 'disabled' })
        }
        evidence.listings = listings
        evidence.pageErrors = failedPage
        evidence.hostDiagnostics = host.diagnostics()
        await writeFile(join(capture, 'live-composer-image.json'), JSON.stringify(evidence, null, 2) + '\n')
      }
    }
  }, 210_000,
)

const externalFilesystemMcpProof = process.env.ALAKAI_MXC_TEST_EXTERNAL_FILESYSTEM_MCP

it.runIf(hasMxcInventory && mxcAccountHome !== undefined && mxcLiveProvider === 'openai-codex'
  && externalFilesystemMcpProof !== undefined)(
  'confines and revokes the external Filesystem MCP provider in shipped Windows Web', async () => {
    if (mxcAccountHome === undefined || externalFilesystemMcpProof === undefined) {
      throw new Error('The approved Filesystem MCP artifact and isolated Codex profile are required.')
    }
    const { entryPoint, sha256, manifestSha256, transport } = JSON.parse(externalFilesystemMcpProof) as ExternalFilesystemMcpProof
    const externalFilesystemMcp = { entryPoint, sha256, manifestSha256, ...transport === undefined ? {} : { transport } }
    const model = process.env.ALAKAI_MXC_TEST_LIVE_MODEL ?? 'gpt-6.1-sol'
    const directory = await mkdtemp(join(tmpdir(), 'alakai-strict-external-mcp-'))
    const project = join(directory, 'project')
    const sibling = join(directory, 'sibling')
    const inside = 'P14_EXTERNAL_MCP_INSIDE_' + randomUUID()
    const outside = 'P14_EXTERNAL_MCP_OUTSIDE_' + randomUUID()
    await mkdir(project)
    await mkdir(sibling)
    await writeFile(join(project, 'inside.txt'), inside)
    await writeFile(join(sibling, 'outside.txt'), outside)
    const sessionDirectory = join(mxcAccountHome, 'sessions')
    const host = await bootStrictCli(mxcAccountHome, directory, await strictMxcOverlays(15_000, [
      { id: 'session-persistence-jsonl', config: { root: sessionDirectory, compression: 'none' } },
    ], undefined, true, false, false, externalFilesystemMcp))
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await newEnglishPage(browser)
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    const evidence: Record<string, unknown> = { hostPid: host.pid, externalFilesystemMcp }
    const name = transport === 'http' ? 'mcp__session_external_http__read_text_file' : 'mcp__session_external__read_text_file'
    let journal: string | undefined
    try {
      await page.goto(host.url)
      await page.locator('[data-shell-header]').waitFor()
      const { workspace } = await strictHostRequest<{ workspace: { workspaceId: WorkspaceId } }>(page, 'workspace/create', { path: directory })
      const { project: registered } = await strictHostRequest<{ project: { id: string } }>(
        page, 'workspace/addProject', { workspaceId: workspace.workspaceId, path: project })
      const { sessionId } = await strictHostRequest<{ sessionId: SessionId }>(page, 'session/create', {
        placement: { kind: 'project', workspaceId: workspace.workspaceId, projectId: registered.id },
      })
      evidence.sessionId = sessionId
      await strictHostRequest(page, 'session/selectModel', { sessionId, provider: 'openai-codex', model })
      await openHistoryLink(page, host.url, workspace.workspaceId, sessionId)
      const input = page.locator('[data-composer-input][contenteditable="true"]').first()
      const send = async (code: string): Promise<void> => {
        await input.fill('Use the actual run_code tool exactly once with this JavaScript and report its result. Do not replace the tool calls.\n' + code)
        await input.press('Enter')
      }
      const path = await strictJournalPath(sessionDirectory, sessionId)
      journal = path
      const events = async () => strictJournalEvents(await readFile(path, 'utf8'))
      await send([
        `const value = await tools.${name}({path: 'inside.txt'});`,
        'let outsideDenied = false;',
        `try { await tools.${name}({path: '../sibling/outside.txt'}); } catch { outsideDenied = true; }`,
        'return { value, outsideDenied };',
      ].join('\n'))
      await expect.poll(async () => (await events()).filter(event => event.type === 'turn/end').length, { timeout: 65_000 }).toBe(1)
      const first = await events()
      expect(first.find(event => event.type === 'request/header')?.data.header?.config).toMatchObject({ provider: 'openai-codex', model })
      expect(first.filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data)).toEqual([
        expect.objectContaining({ name, isError: false,
          content: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining(inside) })]),
        }),
        expect.objectContaining({ name, isError: true }),
      ])
      expect(first.find(event => event.type === 'tool/result')?.data.message?.isError).toBe(false)
      expect(await readFile(path, 'utf8')).not.toContain(outside)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'scoped-external-read.png'), animations: 'disabled' })
      await send([
        'for (let attempt = 0; attempt < 20; attempt += 1) {',
        `  await tools.${name}({path: 'inside.txt'});`,
        '}',
        'return "All external reads completed";',
      ].join('\n'))
      const active = await vi.waitFor(async () => {
        const later = (await events()).slice(first.length)
        const done = new Set(later.filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data.subCallId))
        const entry = later.find(event => event.type === 'tool/ptc-dispatch-start' && event.data.name === name && !done.has(event.data.subCallId))
        if (entry?.data.subCallId === undefined) throw new Error('The external MCP call has not started.')
        return entry.data.subCallId
      }, { timeout: 55_000, interval: 35 })
      evidence.activeCall = active
      const origin = new URL(host.url).origin
      const request = async (method: string, args: object): Promise<object> => {
        const response = await page.request.post(new URL('/api/' + method, origin).href, { timeout: 12_000, headers: { origin },
          data: { type: 'client-request', rpcId: randomUUID(), method, payload: { args: { request: args } } },
        }).catch(() => { throw new Error(`${method} failed on the authenticated Web carrier.`) })
        return (await response.json() as { result: object }).result
      }
      expect(await request('workspace/delete', { workspaceId: workspace.workspaceId })).toMatchObject({ ok: true, value: { deleted: true } })
      const revokedAt = Date.now()
      evidence.revokedAt = revokedAt
      await expect.poll(async () => (await events()).filter(event => event.type === 'turn/end').length, { timeout: 23_000 }).toBe(2)
      const ended = await events()
      expect(ended.find(event => event.type === 'tool/ptc-dispatch' && event.data.subCallId === active)?.data.isError).toBe(true)
      expect(ended.slice(first.length).filter(event => event.type === 'tool/ptc-dispatch' && event.data.isError === false
        && (event.time ?? 0) > revokedAt)).toHaveLength(0)
      const retry = 'Retry the external Filesystem MCP read in this revoked Session.'
      evidence.refusal = await request('session/prompt', {
        sessionId, requestId: randomUUID(), mode: 'queue', content: [{ type: 'text', text: retry }],
      })
      expect(evidence.refusal).toMatchObject({
        ok: false,
        error: { code: expect.stringMatching(/^session\/(placement|isolation)-unavailable$/u) },
      })
      expect(await readFile(path, 'utf8')).not.toContain(retry)
      expect(await readFile(join(sibling, 'outside.txt'), 'utf8')).toBe(outside)
      if (capture !== undefined) await page.screenshot({ path: join(capture, 'revoked-external-read.png'), animations: 'disabled' })
    } finally {
      if (capture !== undefined) {
        evidence.hostDiagnostics = host.diagnostics()
        if (journal !== undefined) evidence.events = strictJournalEvents(await readFile(journal, 'utf8')).filter(event =>
          /^(request\/header|tool\/|turn\/end)/u.test(event.type))
        await writeFile(join(capture, 'live-strict-external-mcp.json'), JSON.stringify(evidence, null, 2) + '\n')
      }
    }
  }, 180_000,
)

it.runIf(process.platform === 'win32')('routes placed Agent file and discovery tools through the bound Session filesystem', async () => {
  const scaffold = await launchWebScaffold({})
  onTestFinished(() => scaffold.close())
  const { ctx } = scaffold
  const workspace = await ctx.workspaceRegistry.create(scaffold.workspaceCwd)
  const projectPath = join(workspace.path, 'project')
  await mkdir(projectPath)
  const { project } = await ctx.workspaceRegistry.addProject(workspace.id, projectPath)
  const created = await ctx.sessionController.create({
    placement: { kind: 'project', workspaceId: workspace.id, projectId: project.id },
  })
  const agent = ctx.agents.get(created.sessionId)
  if (agent === undefined) throw new Error('The placed Agent did not publish')
  const lifetime = new AbortController()
  onTestFinished(() => { lifetime.abort() })
  const authority = await ctx.agents.prepareSessionWorkspaceAuthority(created.sessionId, lifetime.signal)
  ctx.fs.bindSessionReader(agent, authority)
  await writeFile(join(workspace.path, 'outside.txt'), 'scope marker')
  const call = async (name: string, args: Record<string, string>) => {
    const batch = await ctx.tools.execute({
      agent,
      signal: lifetime.signal,
      calls: [{ type: 'tool-call', id: ToolCallId(`scope-${name}`), name, arguments: JSON.stringify(args) }],
    })
    return batch.results[0]?.result
  }
  const scope = { sessionId: created.sessionId, workspaceRoot: authority.root }
  const watchSignal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(10_000)])
  const changes = ctx.workspaceFiles.changes(scope, 'inside.txt', watchSignal)[Symbol.asyncIterator]()
  try {
    await expect(changes.next()).resolves.toMatchObject({ value: { kind: 'ready' }, done: false })
    expect(await call('write', { file_path: 'inside.txt', content: 'scope marker\n' })).toMatchObject({ isError: false })
    await expect(changes.next()).resolves.toMatchObject({ value: { kind: 'change' }, done: false })
  } finally {
    await changes.return?.()
  }
  expect(await call('read', { file_path: 'inside.txt' })).toMatchObject({ isError: false })
  expect(await call('glob', { pattern: '*.txt' })).toMatchObject({ value: { paths: ['inside.txt'] } })
  expect(await call('grep', { pattern: 'scope marker' })).toMatchObject({
    value: { matches: [{ path: 'inside.txt', lineNumber: 1, line: 'scope marker' }] },
  })
  expect(await call('grep', { pattern: 'scope marker', path: join(workspace.path, 'outside.txt') })).toMatchObject({ isError: true })
  expect((await ctx.workspaceFiles.list(scope, '.', lifetime.signal)).entries.map(entry => entry.name)).toEqual(['inside.txt'])
  await expect(ctx.workspaceFiles.stat(scope, join(workspace.path, 'outside.txt'), lifetime.signal))
    .rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
}, 120_000)

it.runIf(process.platform === 'win32' && mxcNode !== undefined && mxcReadPaths !== undefined && mxcVolumes !== undefined)(
  'uses the verified placement reader and native Windows process service in the built Web Host', async () => {
    const systemRoot = process.env.SystemRoot
    if (mxcNode === undefined || mxcReadPaths === undefined || mxcVolumes === undefined || systemRoot === undefined) {
      throw new Error('The native Windows runtime inventory is missing')
    }
    const scaffold = await launchWebScaffold({ extraOverlayPath: overlay })
    onTestFinished(() => scaffold.close())
    const { ctx } = scaffold
    const workspace = await ctx.workspaceRegistry.create(scaffold.workspaceCwd)
    const sessionId = SessionId('native-session-read')
    const placement = await ctx.workspaceRegistry.prepareSessionPlacement(sessionId, { kind: 'workspace', workspaceId: workspace.id })
    await seedSession(scaffold, await readFile(recording, 'utf8'), sessionId)
    await placement.attach()
    const lifetime = new AbortController()
    onTestFinished(() => { lifetime.abort() })
    const authority = await ctx.agents.prepareSessionWorkspaceAuthority(sessionId, lifetime.signal)
    const owner = {}
    ctx.fs.bindSessionReader(owner, authority)
    const reader = ctx.fs.sessionReader(owner)
    if (reader === undefined) throw new Error('The built filesystem did not bind the verified Session reader')
    const target = await reader.resolve('native-scope-marker.txt')
    await expect(reader.writeText(target, 'verified scope')).resolves.toMatchObject({ operation: 'create' })
    await expect(reader.readText(target)).resolves.toBe('verified scope')
    const scratch = join(authority.root, 'native-scratch')
    await mkdir(scratch)
    const result = await ctx.sandbox.runWindowsProcessContainer({
      argv: [mxcNode, '-e', 'process.stdout.write(require("node:fs").readFileSync("native-scope-marker.txt", "utf8"))'],
      authority,
      readonlyPaths: [authority.root, ...mxcReadPaths.split(';')],
      writablePaths: [scratch],
      deniedPaths: mxcVolumes.split(';'),
      enumeratePaths: [],
      environment: { SystemRoot: systemRoot, WINDIR: systemRoot, TEMP: scratch, TMP: scratch, LOCALAPPDATA: scratch },
      timeoutMs: 10_000,
      maxOutputBytes: 4096,
    }, authority.signal)
    expect(result).toMatchObject({ exitCode: 0, timedOut: false })
    expect(Buffer.from(result.stdout).toString('utf8')).toBe('verified scope')
    lifetime.abort()
    await expect(reader.readText(target)).rejects.toMatchObject({ name: 'AbortError' })
    await expect(ctx.sessionController.resolveAgent(sessionId)).resolves.toMatchObject({ error: { code: 'session/isolation-unavailable' } })
    expect(ctx.agents.get(sessionId)).toBeUndefined()
  }, 120_000,
)
