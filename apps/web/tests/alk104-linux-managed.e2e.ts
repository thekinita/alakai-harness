/** Native Linux Strict acceptance through the built Web composition. */
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cp, link, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { createUserMessage, ToolCallId } from '@alakai-harness/alakai-llm'
import { SessionId } from '@alakai-harness/alakai-session/types'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { MockAdapter, textResponse, toolCallResponse } from '../../../packages/core/agent-loop/tests/mock-adapter.ts'
import { launchWebScaffold, seedSession } from './scaffold.ts'
import { newEnglishPage } from './support.ts'

const execute = promisify(execFile)
const nativeLinux = it.runIf(process.platform === 'linux' && process.env.ALAKAI_TEST_LINUX_FUSE === '1' && process.geteuid?.() !== 0)
const repository = fileURLToPath(new URL('../../../', import.meta.url))

async function createImage(image: string): Promise<void> {
  for (const name of ['bin', 'workspace', 'tmp', 'proc', 'dev', 'opt/node_modules']) {
    await mkdir(join(image, name), { recursive: true })
  }
  const libraries = new Set<string>()
  for (const [source, name] of [[process.execPath, 'node'], ...['bash', 'cat', 'ls', 'mv', 'rm', 'mkdir', 'rmdir', 'sleep', 'setsid']
    .map(name => [`/usr/bin/${name}`, name])] as Array<[string, string]>) {
    await cp(source, join(image, 'bin', name), { dereference: true })
    const { stdout } = await execute('ldd', [source], { env: { PATH: '/usr/bin:/bin', LANG: 'C' } })
    for (const line of stdout.split('\n')) {
      const path = /^\s*(?:[^\s]+\s+=>\s+)?(\/[^\s]+)\s+\(/u.exec(line)?.[1]
      if (path !== undefined) libraries.add(path)
    }
  }
  for (const source of libraries) {
    await mkdir(join(image, dirname(source)), { recursive: true })
    await cp(source, join(image, source), { dereference: true })
  }
  await cp(await realpath(join(repository, 'node_modules/typescript')), join(image, 'opt/node_modules/typescript'), {
    recursive: true, dereference: true,
  })
  await cp(await realpath(join(repository, 'packages/lsp/lsp-stdio/node_modules/typescript-language-server')),
    join(image, 'opt/lsp'), { recursive: true, dereference: true })
}

async function processesNamed(name: string): Promise<string[]> {
  const pids = await readdir('/proc')
  const matches = await Promise.all(pids.filter(pid => /^\d+$/u.test(pid)).map(async (pid) => {
    const command = await readFile(`/proc/${pid}/cmdline`).catch(() => Buffer.alloc(0))
    return command.toString('utf8').split('\0')[0] === name ? pid : undefined
  }))
  return matches.filter(pid => pid !== undefined)
}

async function waitForNamedProcess(name: string, completion: Promise<unknown>): Promise<void> {
  // Namespace startup and the host-wide /proc scan can exceed Vitest's default poll budget.
  await Promise.race([
    expect.poll(() => processesNamed(name), { timeout: 15_000 }).toHaveLength(1),
    completion.then((result) => {
      throw new Error(`Managed process ${name} finished before becoming visible: ${JSON.stringify(result)}`)
    }),
  ])
}

nativeLinux('activates Linux Strict in built Web and confines real tools to managed files', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'alakai-runtime-web-'))
  onTestFinished(() => rm(scratch, { recursive: true, force: true }))
  const backing = join(scratch, 'managed')
  const image = join(scratch, 'runtime')
  const harnessHome = join(scratch, 'home')
  const retainedStateRoot = join(scratch, 'state')
  await mkdir(backing, { mode: 0o700 })
  await mkdir(harnessHome, { mode: 0o700 })
  await mkdir(retainedStateRoot, { mode: 0o700 })
  await createImage(image)
  const workspacePath = join(backing, 'workspace')
  const project = join(workspacePath, 'project')
  const sibling = join(workspacePath, 'neighbor')
  await mkdir(project, { recursive: true })
  await mkdir(sibling)
  const outside = join(sibling, 'outside.txt')
  const neighboringText = `PRIVATE_SIBLING_${randomUUID().slice(0, 8)}`
  const imageBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  await writeFile(outside, neighboringText)
  await writeFile(join(sibling, 'external.png'), imageBytes)
  await writeFile(join(sibling, 'external.ts'), 'export const outside = 42\n')
  await writeFile(join(project, 'verified.png'), imageBytes)
  await writeFile(join(project, 'inside.txt'), 'inside-before\n')
  await writeFile(join(project, 'contention.txt'), 'original\n')
  await writeFile(join(project, 'shapes.ts'), 'export const value = 41\nexport const sum = value + 1\n')
  await writeFile(join(project, 'tsconfig.json'), '{"compilerOptions":{"strict":true}}')
  await link(outside, join(project, 'hard'))
  await symlink(outside, join(project, 'symlink'))
  const patch = join(scratch, 'strict-linux.yml')
  const configureRuntime = (bash: string) => writeFile(patch, JSON.stringify([
    { id: 'agent', config: { strictWorkspaceIsolation: true } },
    { id: 'fs-sandbox', config: { linuxManagedRoot: backing } },
    { id: 'web-runtime', config: { linuxManaged: { runtimeDirectory: image, bash, timeoutMs: 40_000,
      languageServer: { executable: '/bin/node', args: ['/opt/lsp/lib/cli.mjs', '--stdio'] },
    } } },
  ]))
  await configureRuntime('/bin/bash')
  const launch = () => launchWebScaffold({ extraOverlayPath: patch, harnessHome, retainedStateRoot })
  let app = await launch()
  let active = true
  const closeHost = async () => {
    if (!active) return
    active = false
    await app.close()
  }
  onTestFinished(closeHost)
  const { ctx } = app
  const model = new MockAdapter([
    toolCallResponse('linux-probe-denied', 'read', { file_path: outside }),
    textResponse('The scoped filesystem denied that file.'),
    textResponse('Retained managed restart marker.'),
  ])
  ctx.effect(() => ctx.llm.registerAdapter(['managed-acceptance'], model), 'ALK-103 model projection capture')
  await ctx.agentDefaultModel.saveSelection({ provider: 'managed-acceptance', model: 'scripted' })
  await expect.poll(() => ctx.agents.canPrepareStrictWorkspaceAgent).toBe(true)
  const workspace = await ctx.workspaceRegistry.create(workspacePath)
  const { project: selected } = await ctx.workspaceRegistry.addProject(workspace.id, project)
  const { sessionId } = await ctx.sessionController.create({
    placement: { kind: 'project', workspaceId: workspace.id, projectId: selected.id },
  })
  const agent = ctx.agents.get(sessionId)
  if (agent === undefined) throw new Error('A verified Linux Strict Agent was not published')
  expect(ctx.agents.isStrictSession(agent.session)).toBe(true)
  const call = async (name: string, args: Record<string, string | number>, signal = AbortSignal.timeout(30_000)) => {
    const batch = await ctx.tools.execute({
      agent, signal, calls: [{ type: 'tool-call', id: ToolCallId(randomUUID()), name, arguments: JSON.stringify(args) }],
    })
    const result = batch.results[0]?.result
    if (result === undefined) throw new Error('No tool result')
    return result
  }
  const bash = await call('bash', { description: 'Check and update managed files', command: [
    'set -eu',
    'test "$PWD" = /workspace',
    'test ! -e hard && test ! -e symlink && test ! -e ../neighbor',
    `test ! -e '${outside}'`,
    'test ! -e /etc/passwd',
    'cat inside.txt',
    'mkdir managed-dir',
    'printf "A\\000B" > managed-dir/binary',
    'mv managed-dir/binary managed-dir/proof',
    'printf private > /tmp/owned',
    'printf changed > inside.txt',
  ].join('\n') })
  expect(bash.error).toBeUndefined()
  expect(bash).toMatchObject({ isError: false, value: { exitCode: 0, stdout: 'inside-before\n' } })
  await expect(readFile(join(project, 'inside.txt'), 'utf8')).resolves.toBe('changed')
  await expect(readFile(join(project, 'managed-dir/proof'))).resolves.toEqual(Buffer.from([65, 0, 66]))
  await expect(readFile(outside, 'utf8')).resolves.toBe(neighboringText)
  expect((await call('bash', { description: 'Check the verified nested cwd', workdir: 'managed-dir', command: 'printf %s "$PWD"' })).value)
    .toMatchObject({ exitCode: 0, stdout: '/workspace/managed-dir' })
  expect((await call('bash', { description: 'Refuse a sibling cwd', workdir: sibling, command: 'exit 0' })).isError).toBe(true)
  const watchSignal = new AbortController()
  onTestFinished(() => { watchSignal.abort() })
  const changes = ctx.workspaceFiles.changes({ sessionId, workspaceRoot: project, strict: true }, 'inside.txt', watchSignal.signal)
    [Symbol.asyncIterator]()
  try {
    await expect(changes.next()).resolves.toMatchObject({ value: { kind: 'ready' } })
    expect((await call('read', { file_path: 'inside.txt' })).isError).toBe(false)
    expect((await call('edit', { file_path: 'inside.txt', old_string: 'changed', new_string: 'changed once' })).isError).toBe(false)
    await expect(changes.next()).resolves.toMatchObject({ value: { kind: 'change' } })
  } finally {
    watchSignal.abort()
    await changes.return?.()
  }
  const move = (to: string) => call('apply_patch', { input: [
    '*** Begin Patch', '*** Update File: inside.txt', `*** Move to: ${to}`, '@@', '-changed once', '+managed transfer', '*** End Patch',
  ].join('\n') })
  expect((await move('../neighbor/outside.txt')).isError).toBe(true)
  expect((await move('moved.txt')).value).toMatchObject({ operations: [{ kind: 'move', status: 'completed' }] })
  expect((await call('apply_patch', { input: '*** Begin Patch\n*** Delete File: moved.txt\n*** End Patch' })).value)
    .toMatchObject({ operations: [{ kind: 'delete', status: 'completed' }] })
  const putBack = await call('bash', { description: 'Restore the managed fixture', command: 'printf changed > inside.txt' })
  expect(putBack.value).toMatchObject({ exitCode: 0 })
  const matches = await call('grep', { pattern: 'changed', include: '*.txt' })
  expect(matches).toMatchObject({ isError: false, value: { matches: [expect.objectContaining({ line: 'changed' })] } })
  expect((await call('grep', { pattern: neighboringText, path: sibling })).isError).toBe(true)
  const names = await call('glob', { pattern: '**/*.txt' })
  expect(names.isError).toBe(false)
  expect(JSON.stringify(names.value)).toContain('inside.txt')
  expect(JSON.stringify(names.value)).not.toContain('outside.txt')
  const media = (path: string) => app.hostFetch(`/api/file?${new URLSearchParams({ path: join(project, path), session: sessionId })}`)
  const insideMedia = await media('inside.txt')
  expect(insideMedia.status).toBe(200)
  expect(await insideMedia.text()).toBe('changed')
  for (const alias of ['../neighbor/outside.txt', 'hard', 'symlink']) expect((await media(alias)).status).toBe(403)
  const lsp = await call('lsp', { operation: 'goToDefinition', file_path: 'shapes.ts', line: 2, character: 20 })
  expect(lsp.error).toBeUndefined()
  expect(JSON.stringify(lsp.value)).toContain(join(project, 'shapes.ts'))
  expect((await call('lsp', { operation: 'goToDefinition', file_path: '../neighbor/external.ts', line: 1, character: 1 })).isError).toBe(true)
  expect((await call('agent_terminal', { action: 'open' })).value).toMatchObject({ running: true })
  const retainedValue = `RETAINED_${randomUUID().slice(0, 8)}`
  expect((await call('agent_terminal', { action: 'write', data: `export STRICT_PROBE=${retainedValue}\n` })).error).toBeUndefined()
  expect((await call('agent_terminal', { action: 'write', data: 'printf "VALUE=%s\\n" "$STRICT_PROBE"\n' })).error).toBeUndefined()
  await expect.poll(async () => JSON.stringify((await call('agent_terminal', { action: 'read' })).value)).toContain(`VALUE=${retainedValue}`)

  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  await page.addInitScript((workspaceId) => {
    localStorage.setItem('alakai.workspace.current', JSON.stringify({ workspaceId }))
  }, workspace.id)
  const url = new URL(app.authenticatedUrl)
  url.searchParams.set('session', sessionId)
  await page.goto(url.href)
  await page.locator('[data-session-scope]').waitFor()
  await page.locator('[data-sidebar-right-expand]').click()
  const terminalEntry = page.locator('[data-sidebar-right-guide-entry="terminal"]')
  await terminalEntry.getByRole('button', { name: /^New terminal/u }).click()
  await page.locator('.xterm-helper-textarea:visible').click()
  const ownerValue = `OWNER_ONLY_${randomUUID().slice(0, 8)}`
  const midpoint = ownerValue.lastIndexOf('_') + 1
  await page.keyboard.insertText(`printf '%s%s\\n' '${ownerValue.slice(0, midpoint)}' '${ownerValue.slice(midpoint)}'`)
  await page.keyboard.press('Enter')
  await expect.poll(() => page.locator('.xterm-rows:visible').innerText()).toContain(ownerValue)
  expect(JSON.stringify(await call('agent_terminal', { action: 'read' }))).not.toContain(ownerValue)
  expect(() => ctx.terminalController.list(sessionId)).toThrow(/authenticated owner/u)
  for (const name of ['run_code', 'terminal', 'ssh']) expect((await call(name, {})).isError).toBe(true)
  const hostPort = new URL(app.baseUrl).port
  const loopback = await call('bash', { description: 'Check that the private namespace cannot call the Web Host',
    command: `/bin/node -e 'fetch("http://127.0.0.1:${hostPort}").then(() => process.exit(1), error => {
      if (!["ECONNREFUSED", "ENETUNREACH"].includes(error.cause?.code)) throw error
      console.log("private loopback")
    })'` })
  expect(loopback).toMatchObject({ isError: false, value: { exitCode: 0, stdout: 'private loopback\n' } })

  const contention = call('bash', { description: 'Attempt a write using a stale managed descriptor', command: [
    'set -eu',
    'exec 5<> contention.txt',
    'printf ready > process-opened',
    'until test -f editor-finished; do sleep 0.05; done',
    'if printf stale >&5; then exit 88; fi',
  ].join('\n') })
  void contention.catch(() => { /* The editor race asserts this exact outcome. */ })
  await expect.poll(() => readFile(join(project, 'process-opened'), 'utf8').catch(() => '')).toBe('ready')
  const fileScope = { sessionId, workspaceRoot: project, strict: true } as const
  const editVersion = (await ctx.workspaceFiles.stat(fileScope, 'contention.txt', AbortSignal.timeout(5_000))).version
  const ownerSave = (path: string, content: string, version?: string) => page.evaluate(async ({ args, rpcId }) => {
    const response = await fetch('/api/workspaceFiles/save', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId, method: 'workspaceFiles/save', payload: { args } }),
    })
    return { status: response.status, payload: await response.json() }
  }, { rpcId: randomUUID(), args: { workspaceFileScopeId: sessionId, request: { path, content, expected: version === undefined
    ? { kind: 'absent' } : { kind: 'present', version } } } })
  expect(await ownerSave('contention.txt', 'owner won\n', editVersion)).toMatchObject({ status: 200, payload: { result: { ok: true } } })
  expect(await ownerSave('editor-finished', 'done')).toMatchObject({ status: 200, payload: { result: { ok: true } } })
  await expect(contention).resolves.toMatchObject({
    isError: false, value: { exitCode: 0, stderr: expect.stringMatching(/stale file handle/iu) },
  })
  await expect(readFile(join(project, 'contention.txt'), 'utf8')).resolves.toBe('owner won\n')

  const history = await readFile(new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url), 'utf8')
  const neighborSession = SessionId('managed-linux-human-search')
  const { project: neighbor } = await ctx.workspaceRegistry.addProject(workspace.id, sibling)
  const neighborPlacement = await ctx.workspaceRegistry.prepareSessionPlacement(neighborSession, {
    kind: 'project', workspaceId: workspace.id, projectId: neighbor.id,
  })
  await seedSession({ ...app, workspaceCwd: sibling }, history.replaceAll('WEB_E2E_OK', neighboringText), neighborSession)
  await neighborPlacement.attach()
  const sessionRpc = (method: string, request: object) => app.hostFetch(`/api/session/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method: `session/${method}`, payload: { args: { request } } }),
  })
  const search = await sessionRpc('searchWorkspace', { workspaceId: workspace.id, query: neighboringText, limit: 20 })
  expect(search.status).toBe(200)
  expect(await search.json()).toMatchObject({ result: { ok: true, value: {
    items: expect.arrayContaining([
      expect.objectContaining({ sessionId: neighborSession, snippet: expect.stringContaining(neighboringText) }),
    ]),
  } } })
  const prompt = (path: string) => sessionRpc('prompt', { sessionId, requestId: randomUUID(), mode: 'queue', content: [
    { type: 'project-image', path }, { type: 'text', text: 'Check the requested file boundary.' },
  ] })
  expect(await (await prompt('../neighbor/external.png')).json()).toMatchObject({ result: { ok: false, error: {
    code: 'session/attachment-invalid', details: { reason: 'STRICT_PROJECT_IMAGE_UNAVAILABLE' },
  } } })
  expect(model.requests).toHaveLength(0)
  const turn = app.whenTurnSettled()
  expect(await (await prompt('verified.png')).json()).toMatchObject({ result: { ok: true, value: { accepted: true } } })
  await expect(turn).resolves.toBe(sessionId)
  await agent.whenIdle()
  expect(model.requests).toHaveLength(2)
  expect(JSON.stringify(model.requests)).not.toContain(neighboringText)
  expect(JSON.stringify(model.requests)).not.toContain(ownerValue)
  expect(JSON.stringify(model.requests)).toContain('"type":"image"')
  expect(JSON.stringify(agent.session.deriveMessages())).toContain('verified.png')
  expect(JSON.stringify(agent.session.deriveMessages())).toContain('The scoped filesystem denied that file.')

  const oldPolicyProcess = `ALK104-POLICY-${randomUUID()}`
  const previous = call('bash', { description: 'Hold a workload admitted by the current preset', command:
    `exec -a "${oldPolicyProcess}" /bin/sleep 60` })
  await waitForNamedProcess(oldPolicyProcess, previous)
  ctx.permissionPresets.set(agent.session, 'read-only')
  await expect(previous).resolves.toMatchObject({ isError: true })
  await expect.poll(() => processesNamed(oldPolicyProcess)).toEqual([])
  const readonly = await call('bash', { description: 'Verify a read-only process', command: 'cat inside.txt; printf invalid > write-refused' })
  expect(readonly.error).toBeUndefined()
  expect(readonly.value).toMatchObject({ exitCode: 1, stdout: 'changed' })
  await expect(readFile(join(project, 'write-refused'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  ctx.permissionPresets.set(agent.session, 'danger-full-access')
  const widening = await call('bash', {
    description: 'Check the strongest permission preset', command: 'test ! -e ../neighbor && test ! -e /etc/passwd',
  })
  expect(widening.value).toMatchObject({ exitCode: 0 })
  ctx.permissionPresets.set(agent.session, 'workspace-write')

  const reopen = await ctx.sessionController.create({
    placement: { kind: 'project', workspaceId: workspace.id, projectId: selected.id },
  })
  const reopenedSource = ctx.agents.get(reopen.sessionId)
  if (reopenedSource === undefined) throw new Error('The Session for restart did not publish')
  const restartTurn = app.whenTurnSettled()
  reopenedSource.followup(createUserMessage({ content: [{ type: 'text', text: 'Save a retained marker for the restart.' }], source: { kind: 'user' } }))
  await expect(restartTurn).resolves.toBe(reopen.sessionId)
  await reopenedSource.whenIdle()
  await ctx.sessions.flush(reopenedSource.session)

  const childName = `ALK104-LINUX-${randomUUID()}`
  const child = call('bash', { description: 'Hold a detached managed descendant', command:
    `setsid bash --noprofile --norc -c 'exec -a "${childName}" /bin/sleep 60' & wait` })
  await waitForNamedProcess(childName, child)
  await workspace.detachSession(sessionId)
  await expect.poll(() => processesNamed(childName), { timeout: 15_000 }).toEqual([])
  await expect(child).resolves.toMatchObject({ isError: true })
  expect((await call('bash', { description: 'Try to reuse revoked Session', command: 'printf refused > should-never-exist' })).isError)
    .toBe(true)
  await expect(readFile(join(project, 'should-never-exist'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })

  await closeHost()
  expect(await readdir(join(harnessHome, 'strict-session-journals'))).not.toHaveLength(0)
  app = await launch()
  active = true
  await expect.poll(() => app.ctx.agents.canPrepareStrictWorkspaceAgent).toBe(true)
  await expect(app.ctx.workspaceSessionPlacements.verifySessionPlacement(reopen.sessionId))
    .resolves.toMatchObject({ root: project })
  await expect(app.ctx.strictWorkspaceHistory.load(reopen.sessionId)).resolves.toMatch(/^[a-f0-9]{64}$/u)
  await expect(app.ctx.sessionPersistence.stat(reopen.sessionId)).resolves.toMatchObject({ header: { cwd: project } })
  const resumed = await app.ctx.sessionController.resolveAgent(reopen.sessionId)
  expect(resumed).not.toHaveProperty('error')
  const resumedAgent = app.ctx.agents.get(reopen.sessionId)
  if (resumedAgent === undefined) throw new Error('The exact persisted Session did not resume')
  expect(app.ctx.agents.isStrictSession(resumedAgent.session)).toBe(true)
  expect(JSON.stringify(resumedAgent.session.deriveMessages())).toContain('Retained managed restart marker.')
  const replayed = await app.ctx.tools.execute({
    agent: resumedAgent, signal: AbortSignal.timeout(20_000),
    calls: [{ type: 'tool-call', id: ToolCallId(randomUUID()), name: 'bash',
      arguments: JSON.stringify({ description: 'Read file in reopened Session', command: 'cat inside.txt' }) }],
  })
  expect(replayed.results[0]?.result).toMatchObject({ isError: false, value: { exitCode: 0, stdout: 'changed' } })

  await closeHost()
  await configureRuntime('/bin/cat')
  app = await launch()
  active = true
  await expect.poll(() => app.ctx.agents.canPrepareStrictWorkspaceAgent).toBe(true)
  const refusedModel = new MockAdapter([])
  app.ctx.effect(() => app.ctx.llm.registerAdapter(['managed-acceptance'], refusedModel), 'Refused Linux model capture')
  const readHistory = async () => {
    await using history = await app.ctx.sessionPersistence.open(reopen.sessionId, 'read')
    return await history.read()
  }
  const beforeRefusal = await readHistory()
  expect(JSON.stringify(beforeRefusal)).toContain('Retained managed restart marker.')
  const refused = await app.ctx.sessionController.resolveAgent(reopen.sessionId)
  expect(refused).toMatchObject({ error: { code: 'session/isolation-unavailable' } })
  expect(app.ctx.agents.get(reopen.sessionId)).toBeUndefined()
  expect(refusedModel.requests).toHaveLength(0)
  await expect(readHistory()).resolves.toEqual(beforeRefusal)
  await expect(readFile(join(project, 'inside.txt'), 'utf8')).resolves.toBe('changed')
}, 120_000)
