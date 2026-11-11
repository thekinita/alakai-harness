/** Windows Forge fixture launcher argument, stream, and child-process behavior. */
import { execFile } from 'node:child_process'
import { mkdtemp, open, readFile, rm, writeFile, type FileHandle } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, it, onTestFinished } from 'vitest'
import {
  closeHandleChecked, isJobEmpty, loadWin32ProcessBindings, pollProcessExit, spawnCurrentTokenJobProcess,
  terminateJob, throwLastError, type SpawnedJobProcess,
} from '../src/index.ts'

const run = promisify(execFile)
const source = fileURLToPath(new URL('../../../../apps/web/tests/forge-windows-gh.cs', import.meta.url))
const script = [
  "import { renameSync, writeFileSync } from 'node:fs'",
  "import { dirname, join } from 'node:path'",
  "import { fileURLToPath } from 'node:url'",
  "if (process.argv[2] === 'stall') {",
  '  const directory = dirname(fileURLToPath(import.meta.url))',
  "  writeFileSync(join(directory, 'ready.tmp'), 'ready')",
  "  renameSync(join(directory, 'ready.tmp'), join(directory, 'ready'))",
  '  await new Promise(() => setInterval(() => {}, 1000))',
  '}',
  "let input = ''",
  'for await (const chunk of process.stdin) input += chunk',
  'process.stdout.write(JSON.stringify({ args: process.argv.slice(2), input }))',
  "process.stderr.write('fixture stderr\\n')",
  'process.exitCode = 23',
].join('\n')

async function waitUntil(predicate: () => Promise<boolean>, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!await predicate()) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for Windows launcher fixture')
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

async function install(input: string): Promise<{
  root: string
  start(args: string[]): SpawnedJobProcess
  api: ReturnType<typeof loadWin32ProcessBindings>
}> {
  const api = loadWin32ProcessBindings()
  const root = await mkdtemp(join(tmpdir(), 'alakai-forge-launcher-'))
  const handles: FileHandle[] = []
  let child: SpawnedJobProcess | undefined
  onTestFinished(async () => {
    try {
      if (child !== undefined) {
        try {
          if (!isJobEmpty(api, child.job)) terminateJob(api, child.job, 1)
          await waitUntil(async () => isJobEmpty(api, child!.job))
        } finally {
          try { closeHandleChecked(api, child.process, 'fixture launcher') }
          finally { closeHandleChecked(api, child.job, 'fixture outer Job') }
        }
      }
    } finally {
      try { await Promise.all(handles.map(handle => handle.close())) }
      finally { await rm(root, { recursive: true, force: true }) }
    }
  })
  const executable = join(root, 'gh.exe')
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe')
  await writeFile(join(root, 'gh.mjs'), script)
  await writeFile(join(root, 'node-path.txt'), process.execPath)
  await writeFile(join(root, 'stdin'), input)
  await run(compiler, ['/nologo', '/target:exe', '/out:' + executable, source])
  const stdin = await open(join(root, 'stdin'), 'r'); handles.push(stdin)
  const stdout = await open(join(root, 'stdout'), 'w'); handles.push(stdout)
  const stderr = await open(join(root, 'stderr'), 'w'); handles.push(stderr)
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value
  return {
    root, api,
    start(args) {
      child = spawnCurrentTokenJobProcess(api, {
        command: executable, applicationName: executable, args, cwd: root, env,
        stdio: { stdin: stdin.fd, stdout: stdout.fd, stderr: stderr.fd },
      })
      return child
    },
  }
}

// Windows Job and process APIs are unavailable on other platforms.
it.skipIf(process.platform !== 'win32')('passes literal arguments and standard streams through the Windows Forge launcher', async () => {
  const args = ['plain', '', 'two words', 'quote " inside', 'trailing\\', 'slash\\"quote', 'строка 雪', 'first\nsecond']
  const input = 'stdin "quoted"\\path\nsecond 雪\n'
  const fixture = await install(input)
  const child = fixture.start(args)
  await waitUntil(async () => pollProcessExit(fixture.api, child.process) !== undefined)
  expect(pollProcessExit(fixture.api, child.process)).toBe(23)
  await waitUntil(async () => isJobEmpty(fixture.api, child.job))
  expect(JSON.parse(await readFile(join(fixture.root, 'stdout'), 'utf8'))).toEqual({ args, input })
  expect(await readFile(join(fixture.root, 'stderr'), 'utf8')).toBe('fixture stderr\n')
})

// The outer Job owns the whole tree before the launcher starts, including on fixture failure.
it.skipIf(process.platform !== 'win32')('terminates the Windows Forge launcher child when the launcher is killed', async () => {
  const fixture = await install('')
  const child = fixture.start(['stall'])
  await waitUntil(async () => {
    if (pollProcessExit(fixture.api, child.process) !== undefined) throw new Error('Launcher exited before its child was ready')
    try {
      await readFile(join(fixture.root, 'ready'))
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw error
    }
  })
  expect(isJobEmpty(fixture.api, child.job)).toBe(false)
  if (fixture.api.terminateProcess(child.process, 1) === 0) throwLastError(fixture.api, 'TerminateProcess')
  await waitUntil(async () => pollProcessExit(fixture.api, child.process) !== undefined)
  await waitUntil(async () => isJobEmpty(fixture.api, child.job))
  expect(isJobEmpty(fixture.api, child.job)).toBe(true)
})
