/** Verify the Pajamas routes from a source-independent installed Web profile. */
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { expect, it, onTestFinished } from 'vitest'
import { assertInstalledTree, createPackedInstallation } from './packed-installation.ts'

const root = fileURLToPath(new URL('../../../..', import.meta.url))
const built = existsSync(join(root, 'apps/cli/lib/bin.js')) && existsSync(join(root, 'packages/client/ui-theme/lib/index.js'))

// The controlled packed fixture currently owns Windows Jobs only.
it.skipIf(process.platform !== 'win32' || !built)('serves pilot assets from the installed Web profile', { timeout: 600_000, retry: 0 }, async () => {
  const cancelled = new AbortController()
  onTestFinished(() => { cancelled.abort(new Error('test finished')) })
  const fixture = await createPackedInstallation('alakai-pajamas-packed-', [], { windowsJob: true, setupTimeoutMs: 300_000 })
  onTestFinished(() => { cancelled.abort(new Error('test finished')) })
  cancelled.signal.throwIfAborted()
  const owner = fixture.windowsOwner
  if (owner === undefined) throw new Error('Windows Job owner is required')
  const patch = join(fixture.temporary, 'pilot.patch.yml')
  await writeFile(patch, yaml.dump([
    { id: 'ui-theme', config: { pajamasPilot: true } },
    { id: 'session-telemetry-otel', disabled: true },
  ]))
  cancelled.signal.throwIfAborted()
  const server = owner.start(process.execPath, [join(fixture.installation, 'node_modules/@alakai-harness/alakai/lib/bin.js'),
    'web', '--patch', patch, '--no-open', '--host', '127.0.0.1', '--port', '0'], fixture.temporary, fixture.environment, 120_000)
  let exited = false
  void server.done.then(() => { exited = true }, () => { exited = true })
  try {
    let origin: string | undefined
    await expect.poll(async () => {
      cancelled.signal.throwIfAborted()
      let output = ''
      try { output = await readFile(server.stdoutPath, 'utf8') }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      const address = /alakai web: (http:\/\/127\.0\.0\.1:\d+\/\?token=[^\s]+)/u.exec(output)?.[1]
      if (address !== undefined) origin = new URL(address).origin
      if (origin === undefined && exited) throw new Error('Installed Web exited before readiness')
      return origin !== undefined
    }, { timeout: 90_000 }).toBe(true)
    if (origin === undefined) throw new Error('Installed Web did not report its origin')
    const assets = join(fixture.installation, 'node_modules/@alakai-harness/alakai-client-ui-theme/lib/pajamas-pilot')
    for (const [name, contentType] of [['GitLabSans.woff2', 'font/woff2'], ['GitLabMono.woff2', 'font/woff2'], ['search.svg', 'image/svg+xml']] as const) {
      cancelled.signal.throwIfAborted()
      const expected = await readFile(join(assets, name))
      expect(expected.length).toBeGreaterThan(0)
      const response = await fetch(`${origin}/pajamas-pilot/${name}`, { signal: AbortSignal.any([cancelled.signal, AbortSignal.timeout(10_000)]) })
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe(contentType)
      expect(Buffer.from(await response.arrayBuffer())).toEqual(expected)
    }
    await assertInstalledTree(fixture.installation)
    if (!server.isRunning()) throw new Error('Installed Web exited before the checks completed')
  } finally {
    owner.cancel()
    await server.done.catch(() => {})
  }
})
