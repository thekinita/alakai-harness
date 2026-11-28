/** Opt-in native Windows SDK check over LocalSandboxProvider. */
import { lstat, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { expect, it } from 'vitest'
import LocalSandboxProvider from '../src/index.ts'

const executable = process.env.ALAKAI_MXC_TEST_NODE
const runtime = process.env.ALAKAI_MXC_TEST_READ_PATHS
const volumes = process.env.ALAKAI_MXC_TEST_DENIED_VOLUMES

it.runIf(process.platform === 'win32' && executable !== undefined && runtime !== undefined && volumes !== undefined)(
  'runs a native Windows workload in the stock provider with bounded output', async () => {
    if (executable === undefined || runtime === undefined || volumes === undefined) throw new Error('Missing native runtime test settings')
    const systemRoot = process.env.SystemRoot
    if (systemRoot === undefined) throw new Error('Windows system directory is unavailable')
    const directory = await mkdtemp(join(tmpdir(), 'alakai-mxc-native-'))
    const ctx = new Context()
    try {
      const workspace = join(directory, 'project')
      const scratch = join(directory, 'scratch')
      const neighbor = join(directory, 'other')
      await Promise.all([mkdir(workspace), mkdir(scratch), mkdir(neighbor)])
      await writeFile(join(workspace, 'visible.txt'), 'in scope')
      await writeFile(join(neighbor, 'private.txt'), 'outside scope')
      await ctx.plugin(LocalSandboxProvider, {})
      const privateFile = join(neighbor, 'private.txt')
      const scratchFile = join(scratch, 'written.txt')
      const child = [
        'const fs = require("node:fs")',
        'if (fs.readFileSync("visible.txt", "utf8") !== "in scope") process.exit(61)',
        'try { fs.readFileSync(' + JSON.stringify(privateFile) + '); process.exit(62) }'
          + ' catch (error) { if (!["EACCES", "EPERM"].includes(error.code)) throw error }',
      ].join(';')
      const check = [
        'const fs = require("node:fs")',
        'const { spawnSync } = require("node:child_process")',
        'process.stdout.write(fs.readFileSync("visible.txt", "utf8"))',
        'fs.writeFileSync(' + JSON.stringify(scratchFile) + ', "private scratch")',
        'try { fs.writeFileSync(' + JSON.stringify(privateFile) + ', "bad"); process.exit(51) }'
          + ' catch (error) { if (!["EACCES", "EPERM"].includes(error.code)) throw error }',
        'const child = spawnSync(process.execPath, ["-e", ' + JSON.stringify(child) + '], { stdio: "inherit" })',
        'if (child.error) throw child.error',
        'if (child.status !== 0) process.exit(52)',
      ].join(';')
      const selected = await lstat(workspace, { bigint: true })
      const signal = new AbortController().signal
      const request = {
        argv: [executable, '-e', check] as const,
        authority: {
          root: workspace,
          signal,
          async verify(active: AbortSignal) {
            active.throwIfAborted()
            const current = await lstat(workspace, { bigint: true })
            if (current.dev !== selected.dev || current.ino !== selected.ino || current.birthtimeNs !== selected.birthtimeNs) {
              throw new Error('The scoped directory identity changed')
            }
          },
        },
        readonlyPaths: [workspace, ...runtime.split(';')],
        writablePaths: [scratch],
        deniedPaths: volumes.split(';'),
        enumeratePaths: [],
        environment: { SystemRoot: systemRoot, WINDIR: systemRoot, TEMP: scratch, TMP: scratch, LOCALAPPDATA: scratch },
        timeoutMs: 10_000,
        maxOutputBytes: 4096,
      }
      const result = await ctx.sandbox.runWindowsProcessContainer(request, new AbortController().signal)
      expect(result).toMatchObject({ exitCode: 0, timedOut: false })
      expect(Buffer.from(result.stdout).toString('utf8')).toBe('in scope')
      await expect(readFile(scratchFile, 'utf8')).resolves.toBe('private scratch')
      await expect(readFile(privateFile, 'utf8')).resolves.toBe('outside scope')
      await expect(ctx.sandbox.runWindowsProcessContainer({
        ...request,
        argv: [executable, '-e', 'process.stdout.write("x".repeat(10000))'],
      }, new AbortController().signal)).rejects.toThrow('exceeded its output limit')
    } finally {
      await ctx.fiber.dispose()
      await rm(directory, { recursive: true, force: true })
    }
  }, 35_000,
)
