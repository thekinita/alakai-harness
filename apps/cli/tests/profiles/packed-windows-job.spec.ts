/** Windows packed-command ownership and cancellation. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { PackedWindowsJobOwner } from './packed-windows-job.ts'

it.skipIf(process.platform !== 'win32')('passes the exact environment and collects both output streams', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'packed-job-env-'))
  const owner = new PackedWindowsJobOwner(directory)
  onTestFinished(async () => { await owner.close(); await rm(directory, { recursive: true, force: true }) })
  const env = { SystemRoot: process.env.SystemRoot, PACKED_SYNTHETIC: 'value' }
  const output = await owner.run(process.execPath, ['-e', "process.stdout.write(JSON.stringify([process.env.PACKED_SYNTHETIC, process.env.PATH])); process.stderr.write('diagnostic')"], directory, env, 30_000)
  expect(JSON.parse(output.stdout)).toEqual(['value', null])
  expect(output.stderr).toBe('diagnostic')
}, 90_000)

// The process and Job APIs exercised here exist only on Windows.
it.skipIf(process.platform !== 'win32')('terminates the process and its child before closing', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'packed-job-test-'))
  const owner = new PackedWindowsJobOwner(directory)
  onTestFinished(async () => { await owner.close(); await rm(directory, { recursive: true, force: true }) })
  const script = join(directory, 'child.mjs')
  await writeFile(script, `import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
writeFileSync(process.argv[2], JSON.stringify([process.pid, child.pid]))
setInterval(() => {}, 1000)
`)
  const marker = join(directory, 'ready.json')
  const started = owner.start(process.execPath, [script, marker], directory, process.env, 60_000)
  const run = started.done
  void run.catch(() => {})
  let pids: number[] = []
  await expect.poll(async () => {
    try { pids = JSON.parse(await readFile(marker, 'utf8')) as number[]; return pids.length }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0; throw error }
  }, { timeout: 30_000 }).toBe(2)
  expect(started.isRunning()).toBe(true)
  owner.cancel()
  await expect(run).rejects.toThrow()
  await owner.close()
  expect(started.isRunning()).toBe(false)
  for (const pid of pids) {
    expect(() => { process.kill(pid, 0) }).toThrow()
  }
  await expect(owner.run(process.execPath, ['-e', 'process.exit(0)'], directory, process.env, 10_000)).rejects.toThrow()
}, 90_000)

it.skipIf(process.platform !== 'win32')('times out an owned command and waits for its Job to empty', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'packed-job-timeout-'))
  const owner = new PackedWindowsJobOwner(directory)
  onTestFinished(async () => { await owner.close(); await rm(directory, { recursive: true, force: true }) })
  await expect(owner.run(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], directory, process.env, 1_000)).rejects.toThrow()
  await owner.close()
}, 90_000)
