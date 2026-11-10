/** Release family discovery, publish order, tag naming, and the bump judgements. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { officialClientBuildEnvironment, writeClientBuildRecord } from '../client-build-environment.ts'
import { ON_DEMAND_BUNDLES } from '../../packages/util/official-bundles/src/bundles.ts'
import { releaseFamily, type ReleaseMember } from './families.ts'
import { compareVersions, nextVendorVersion, planShared, reachesPayload } from './bump.ts'

/**
 * A release member standing in for a manifest on disk.
 * @param directory - repository-relative package directory.
 * @param name - package name.
 * @param manifest - manifest fields the subject reads.
 * @returns The member.
 */
function member(directory: string, name: string, manifest: Record<string, unknown> = {}): ReleaseMember {
  return { directory, name, version: '0.0.1', manifest }
}

const roots: string[] = []

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

function buildFixture(environment: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'alakai-release-build-'))
  roots.push(root)
  write(join(root, 'package.json'), `${JSON.stringify({ version: environment.ALAKAI_CLIENT_VERSION ?? '0.0.1' })}\n`)
  write(join(root, 'apps/web/dist/index.html'), '<main></main>')
  write(join(root, 'packages/client/example/lib/client.js'), 'module.exports = {}\n')
  writeClientBuildRecord(root, environment)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

describe('release families', () => {
  it('publishes all current experimental packages', () => {
    const members = releaseFamily('alakai').members(resolve(import.meta.dirname, '../..'))

    expect(members
      .filter(member => member.directory.startsWith('packages/experimental/'))
      .map(member => member.name)).toEqual([
      '@alakai-harness/alakai-action-cards',
      '@alakai-harness/alakai-experimental-api-speech-to-text',
      '@alakai-harness/alakai-experimental-auto-review',
      '@alakai-harness/alakai-experimental-badge-skill-bundle',
      '@alakai-harness/alakai-experimental-browser-use-chrome-devtools-mcp',
      '@alakai-harness/alakai-experimental-browser-use-playwright-mcp',
      '@alakai-harness/alakai-experimental-browser-use-runtime',
      '@alakai-harness/alakai-experimental-browser-use-stagehand-native',
      '@alakai-harness/alakai-experimental-claude-code-mods',
      '@alakai-harness/alakai-client-ui-action-cards',
      '@alakai-harness/alakai-experimental-client-ui-claude-code-mods',
      '@alakai-harness/alakai-experimental-client-ui-cot-translation',
      '@alakai-harness/alakai-client-ui-creation-recommendations',
      '@alakai-harness/alakai-experimental-client-ui-forge',
      '@alakai-harness/alakai-client-ui-plugin-recommendations',
      '@alakai-harness/alakai-experimental-client-ui-stats',
      '@alakai-harness/alakai-experimental-client-ui-voice-input',
      '@alakai-harness/alakai-experimental-computer-use-cua-driver-mcp',
      '@alakai-harness/alakai-experimental-computer-use-cua-driver-native',
      '@alakai-harness/alakai-experimental-cot-translation-bundle',
      '@alakai-harness/alakai-creation-recommendations',
      '@alakai-harness/alakai-cua-bundle',
      '@alakai-harness/alakai-experimental-cua-macos',
      '@alakai-harness/alakai-cua',
      '@alakai-harness/alakai-experimental-forge-bundle',
      '@alakai-harness/alakai-experimental-forge-github',
      '@alakai-harness/alakai-experimental-forge-session',
      '@alakai-harness/alakai-experimental-forge',
      '@alakai-harness/alakai-hook-protocol',
      '@alakai-harness/alakai-hooks-claude-code',
      '@alakai-harness/alakai-hooks-codex',
      '@alakai-harness/alakai-experimental-inspector-profile',
      '@alakai-harness/alakai-experimental-inspector',
      '@alakai-harness/alakai-experimental-liveshare-protocol',
      '@alakai-harness/alakai-experimental-liveshare',
      '@alakai-harness/alakai-personalized-recommendations',
      '@alakai-harness/alakai-experimental-plugin-market-bundle',
      '@alakai-harness/alakai-plugin-recommendations',
      '@alakai-harness/alakai-experimental-ptc-runtime-python',
      '@alakai-harness/alakai-experimental-ralph-bundle',
      '@alakai-harness/alakai-experimental-session-inspector',
      '@alakai-harness/alakai-experimental-session-search',
      '@alakai-harness/alakai-session-title-all-prompts-llm',
      '@alakai-harness/alakai-experimental-session-titles-bundle',
      '@alakai-harness/alakai-skill-badge',
      '@alakai-harness/alakai-experimental-speech-to-text-sensevoice',
      '@alakai-harness/alakai-experimental-speech-to-text',
      '@alakai-harness/alakai-experimental-subagent-oar',
      '@alakai-harness/alakai-experimental-terminal-bundle',
      '@alakai-harness/alakai-tool-ralph',
      '@alakai-harness/alakai-tool-session-query',
      '@alakai-harness/alakai-experimental-tool-subagent-oar',
      '@alakai-harness/alakai-tool-terminal',
      '@alakai-harness/alakai-experimental-tool-worktree',
      '@alakai-harness/alakai-experimental-translator',
      '@alakai-harness/alakai-experimental-voice-input-bundle',
      '@alakai-harness/alakai-webhook-github',
      '@alakai-harness/alakai-webhook',
      '@alakai-harness/alakai-experimental-webworker-packer',
      '@alakai-harness/alakai-experimental-webworker-runtime',
      '@alakai-harness/alakai-experimental-worktree',
    ])
  })

  it('excludes private applications from the publish set', () => {
    const root = mkdtempSync(join(tmpdir(), 'alakai-release-private-'))
    roots.push(root)
    write(join(root, 'apps/public/package.json'), '{"name":"@alakai-harness/alakai-public","version":"0.0.1"}\n')
    write(join(root, 'apps/private/package.json'), '{"name":"@alakai-harness/alakai-private","version":"0.0.1","private":true}\n')

    expect(releaseFamily('alakai').members(root).map(entry => entry.name)).toEqual(['@alakai-harness/alakai-public'])
  })

  it('publishes unlisted experimental packages while retaining private exclusions', () => {
    const root = mkdtempSync(join(tmpdir(), 'alakai-release-experimental-'))
    roots.push(root)
    write(join(root, 'packages/experimental/prototype/package.json'), JSON.stringify({
      name: '@alakai-harness/alakai-experimental-prototype',
      version: '0.0.1',
      publishConfig: { access: 'public' },
    }))
    write(join(root, 'packages/experimental/inspector/package.json'), JSON.stringify({
      name: '@alakai-harness/alakai-experimental-inspector',
      version: '0.0.1',
      private: true,
    }))

    expect(releaseFamily('alakai').members(root).map(entry => entry.name)).toEqual([
      '@alakai-harness/alakai-experimental-prototype',
    ])
  })

  it('bumps private alakai workspaces without adding release tags', () => {
    const root = mkdtempSync(join(tmpdir(), 'alakai-release-version-'))
    roots.push(root)
    write(join(root, 'package.json'), '{"version":"0.0.1"}\n')
    write(join(root, 'apps/desktop/package.json'), '{"version":"0.0.1","private":true}\n')
    write(join(root, 'packages/experimental/prototype/package.json'), '{"version":"0.0.1","private":true}\n')
    write(join(root, 'packages/core/unselected/package.json'), '{"version":"0.0.1"}\n')

    const alakai = releaseFamily('alakai')
    const published = member('packages/core/published', '@alakai-harness/alakai-published')
    const { planned } = planShared(alakai, root, [published], '0.0.2')

    expect(planned.map(entry => ({ path: entry.manifestPath, tag: entry.tag }))).toEqual([
      { path: 'package.json', tag: undefined },
      { path: 'packages/core/published/package.json', tag: 'alakai-v0.0.2' },
      { path: 'apps/desktop/package.json', tag: undefined },
      { path: 'packages/experimental/prototype/package.json', tag: undefined },
    ])
  })

  it.each(['0.0.2-alpha.1', '0.0.2-canary.1', '0.0.2-rc.1'])(
    'accepts the explicit alakai prerelease version %s',
    (version) => {
      const root = mkdtempSync(join(tmpdir(), 'alakai-release-prerelease-'))
      roots.push(root)
      write(join(root, 'package.json'), '{"version":"0.0.1"}\n')

      const alakai = releaseFamily('alakai')
      const published = member('packages/core/published', '@alakai-harness/alakai-published')
      const plan = planShared(alakai, root, [published], version)

      expect(plan.version).toBe(version)
      expect(plan.planned[1]?.tag).toBe(`alakai-v${version}`)
    },
  )

  it('names one tag for the whole alakai family and one per vendored package', () => {
    const alakai = releaseFamily('alakai')
    const vendor = releaseFamily('vendor')
    const cli = member('apps/cli', '@alakai-harness/alakai')
    const cordis = { ...member('vendor/cordis', '@deepseek-ai/cordis'), version: '4.0.1' }

    expect(alakai.tagFor(cli)).toBe('alakai-v0.0.1')
    expect(vendor.tagFor(cordis)).toBe('vendor-cordis-v4.0.1')
    // The prefix is constructed, not recovered from a tag: a version with a
    // hyphen would defeat any suffix-stripping.
    expect(vendor.tagPrefixFor({ ...cordis, version: '4.0.0-rc.7' })).toBe('vendor-cordis-v')
    expect(vendor.tagFor({ ...cordis, version: '4.0.0-rc.7' })).toBe('vendor-cordis-v4.0.0-rc.7')
  })

  it('assigns alpha and canary dist-tags only to alakai releases', () => {
    const alakai = releaseFamily('alakai')
    const vendor = releaseFamily('vendor')

    expect(alakai.distTagForVersion('0.0.2-alpha.1')).toBe('alpha')
    expect(alakai.distTagForVersion('0.0.2-canary.1')).toBe('canary')
    expect(alakai.distTagForVersion('0.0.2-rc.1')).toBe('next')
    expect(alakai.distTagForVersion('0.0.2')).toBeUndefined()
    expect(vendor.distTagForVersion('4.0.1-alpha.1')).toBe('next')
    expect(vendor.distTagForVersion('4.0.1-canary.1')).toBe('next')
  })

  it('rejects a family whose members disagree on the shared version', () => {
    const alakai = releaseFamily('alakai')
    const members = [member('apps/cli', '@alakai-harness/alakai'), { ...member('apps/web', '@alakai-harness/alakai-web-frontend'), version: '0.0.2' }]

    expect(() => { alakai.verifyVersions(members) }).toThrow(/must share one version/)
    expect(() => { alakai.verifyVersions([members[0]!]) }).not.toThrow()
  })

  it('accepts independent vendored versions and rejects an unpublishable one', () => {
    const vendor = releaseFamily('vendor')
    const members = [
      { ...member('vendor/cordis', '@deepseek-ai/cordis'), version: '4.0.1' },
      { ...member('vendor/cosmokit', '@deepseek-ai/cosmokit'), version: '1.8.2' },
    ]

    expect(() => { vendor.verifyVersions(members) }).not.toThrow()
    expect(() => { vendor.verifyVersions([{ ...members[0]!, version: 'latest' }]) }).toThrow(/unpublishable version/)
  })

  it('requires a current official client build only for alakai artifacts', () => {
    const alakai = releaseFamily('alakai')
    const vendor = releaseFamily('vendor')
    const officialEnvironment = officialClientBuildEnvironment(resolve(import.meta.dirname, '../..'))
    vi.stubEnv('ALAKAI_CLIENT_COMMIT_HASH', officialEnvironment.ALAKAI_CLIENT_COMMIT_HASH)
    const official = buildFixture(officialEnvironment)
    const defaultBuild = buildFixture({})
    const missing = join(defaultBuild, 'missing')
    write(join(missing, 'package.json'), `${JSON.stringify({ version: officialEnvironment.ALAKAI_CLIENT_VERSION })}\n`)

    expect(() => { alakai.verifyBuildArtifacts(official) }).not.toThrow()
    expect(() => { alakai.verifyBuildArtifacts(defaultBuild) }).toThrow(/ALAKAI_CLIENT_TITLE/)
    expect(() => { alakai.verifyBuildArtifacts(missing) }).toThrow(/record.*missing/)
    expect(() => { vendor.verifyBuildArtifacts(missing) }).not.toThrow()

    write(join(official, 'packages/client/example/lib/client.js'), 'module.exports = { changed: true }\n')
    expect(() => { alakai.verifyBuildArtifacts(official) }).toThrow(/artifacts differ/)
  })

  it('publishes a dependency before its consumer, and orders ties by name', () => {
    const alakai = releaseFamily('alakai')
    const members = [
      member('packages/a/consumer', '@alakai-harness/alakai-consumer', { dependencies: { '@alakai-harness/alakai-library': 'workspace:^' } }),
      member('packages/a/library', '@alakai-harness/alakai-library'),
      member('packages/a/zebra', '@alakai-harness/alakai-zebra'),
    ]

    expect(alakai.publishOrder(members).order.map(entry => entry.name)).toEqual([
      '@alakai-harness/alakai-library',
      '@alakai-harness/alakai-consumer',
      '@alakai-harness/alakai-zebra',
    ])
  })

  it('publishes on-demand catalog members before alakai without adding installed dependencies', () => {
    const alakai = member('apps/cli', '@alakai-harness/alakai')
    const providers = ON_DEMAND_BUNDLES.map(name => member(`packages/subagent/${name}`, name))
    const plan = releaseFamily('alakai').publishOrder([alakai, ...providers])
    expect(plan.order.map(entry => entry.name)).toEqual([...ON_DEMAND_BUNDLES.toSorted(), alakai.name])
    expect(alakai.manifest).toEqual({})
    expect(plan.droppedPeerEdges).toEqual([])
  })

  it('rejects an advertised provider missing from the public release family', () => {
    expect(() => releaseFamily('alakai').publishOrder([member('apps/cli', '@alakai-harness/alakai')]))
      .toThrow('Official catalog prerequisite')
  })

  it('keeps catalog prerequisites ahead of a alakai peer declaration', () => {
    const alakai = member('apps/cli', '@alakai-harness/alakai')
    const providers = ON_DEMAND_BUNDLES.map(name => member(`packages/subagent/${name}`, name, {
      peerDependencies: { '@alakai-harness/alakai': 'workspace:*' },
    }))
    const plan = releaseFamily('alakai').publishOrder([alakai, ...providers])
    expect(plan.order.map(entry => entry.name)).toEqual([...ON_DEMAND_BUNDLES.toSorted(), alakai.name])
    expect(plan.droppedPeerEdges).toEqual(ON_DEMAND_BUNDLES.toSorted().map(name => ({ consumer: name, peer: alakai.name })))
  })

  it.each(['dependencies', 'optionalDependencies', 'peerDependencies'])(
    'requires exact packed ALAKAI %s while preserving external ranges', (section) => {
      const pkg = member('packages/example/provider', '@alakai-harness/alakai-provider')
      const family = releaseFamily('alakai')
      const manifest = { name: pkg.name, version: pkg.version, [section]: { '@alakai-harness/alakai-tools': pkg.version, external: '^4.0.0' } }
      expect(() => { family.validatePackedManifest(pkg, manifest) }).not.toThrow()
      for (const range of ['workspace:*', '^0.0.1', '~0.0.1', '0.0.2', '*']) {
        expect(() => { family.validatePackedManifest(pkg, { ...manifest, [section]: { '@alakai-harness/alakai-tools': range } }) })
          .toThrow(`packed ${section}.@alakai-harness/alakai-tools must equal`)
      }
    },
  )

  it('checks packed identities and preserves independent vendor versions', () => {
    const pkg = member('vendor/example', '@deepseek-ai/example')
    const family = releaseFamily('vendor')
    expect(() => { family.validatePackedManifest(pkg, { name: pkg.name, version: pkg.version, dependencies: { '@alakai-harness/alakai-tools': '^4.0.0' } }) })
      .not.toThrow()
    expect(() => { family.validatePackedManifest(pkg, { name: '@deepseek-ai/other', version: pkg.version }) }).toThrow('packed identity')
    expect(() => { family.validatePackedManifest(pkg, { name: pkg.name, version: '0.0.2' }) }).toThrow('packed identity')
  })

  it('reports a runtime dependency cycle instead of emitting an arbitrary order', () => {
    const alakai = releaseFamily('alakai')
    const members = [
      member('packages/a/left', '@alakai-harness/alakai-left', { dependencies: { '@alakai-harness/alakai-right': 'workspace:^' } }),
      member('packages/a/right', '@alakai-harness/alakai-right', { dependencies: { '@alakai-harness/alakai-left': 'workspace:^' } }),
    ]

    expect(() => { alakai.publishOrder(members) }).toThrow(/dependency cycle/)
  })

  it('publishes a peer before its consumer', () => {
    const alakai = releaseFamily('alakai')
    const members = [
      member('packages/a/consumer', '@alakai-harness/alakai-consumer', { peerDependencies: { '@alakai-harness/alakai-zebra': 'workspace:^' } }),
      member('packages/a/zebra', '@alakai-harness/alakai-zebra'),
    ]

    // Name order alone would place the consumer first; the peer edge moves it.
    expect(alakai.publishOrder(members).order.map(entry => entry.name)).toEqual([
      '@alakai-harness/alakai-zebra',
      '@alakai-harness/alakai-consumer',
    ])
  })

  it('orders around a peer cycle rather than refusing to publish, and reports the edge it dropped', () => {
    const alakai = releaseFamily('alakai')
    const members = [
      member('packages/a/left', '@alakai-harness/alakai-left', { peerDependencies: { '@alakai-harness/alakai-right': 'workspace:^' } }),
      member('packages/a/right', '@alakai-harness/alakai-right', { peerDependencies: { '@alakai-harness/alakai-left': 'workspace:^' } }),
    ]

    // Sibling packages declare each other as peers, and npm treats an unmet peer
    // as a warning, so this pair has to publish rather than fail the release.
    const plan = alakai.publishOrder(members)
    expect(plan.order.map(entry => entry.name)).toEqual([
      '@alakai-harness/alakai-right',
      '@alakai-harness/alakai-left',
    ])
    // One of the two edges has to give, and which one it is belongs in the log.
    expect(plan.droppedPeerEdges).toEqual([
      { consumer: '@alakai-harness/alakai-right', peer: '@alakai-harness/alakai-left' },
    ])
  })

  it('honours an install edge even when a peer cycle surrounds it', () => {
    const alakai = releaseFamily('alakai')
    const members = [
      member('packages/a/base', '@alakai-harness/alakai-base', { peerDependencies: { '@alakai-harness/alakai-consumer': 'workspace:^' } }),
      member('packages/a/consumer', '@alakai-harness/alakai-consumer', {
        dependencies: { '@alakai-harness/alakai-base': 'workspace:^' },
        peerDependencies: { '@alakai-harness/alakai-base': 'workspace:^' },
      }),
    ]

    // The install edge is absolute: base publishes first, and the peer edge that
    // would reverse it is the one dropped.
    const plan = alakai.publishOrder(members)
    expect(plan.order.map(entry => entry.name)).toEqual([
      '@alakai-harness/alakai-base',
      '@alakai-harness/alakai-consumer',
    ])
    expect(plan.droppedPeerEdges).toEqual([
      { consumer: '@alakai-harness/alakai-base', peer: '@alakai-harness/alakai-consumer' },
    ])
  })

  it('refuses an order that would publish a consumer before a dependency it installs', () => {
    const alakai = releaseFamily('alakai')
    const members = [
      member('packages/a/alpha', '@alakai-harness/alakai-alpha', { peerDependencies: { '@alakai-harness/alakai-bravo': 'workspace:^' } }),
      member('packages/a/bravo', '@alakai-harness/alakai-bravo', { peerDependencies: { '@alakai-harness/alakai-charlie': 'workspace:^' } }),
      member('packages/a/charlie', '@alakai-harness/alakai-charlie', { dependencies: { '@alakai-harness/alakai-alpha': 'workspace:^' } }),
    ]

    // A cycle of two peer edges closed by one install edge: dropping a peer edge
    // would order this, and the traversal drops the install edge instead. That
    // order would publish charlie before the alpha it installs, so it is refused
    // here rather than published.
    expect(() => { alakai.publishOrder(members) }).toThrow(
      /no publish order honours @alakai-harness\/alakai-charlie -> @alakai-harness\/alakai-alpha/,
    )
  })

  it('ignores devDependencies when ordering', () => {
    const alakai = releaseFamily('alakai')
    const members = [
      member('packages/a/alpha', '@alakai-harness/alakai-alpha', { devDependencies: { '@alakai-harness/alakai-zebra': 'workspace:^' } }),
      member('packages/a/zebra', '@alakai-harness/alakai-zebra'),
    ]

    // A dev dependency is absent from the published package, so it must not move
    // the consumer behind it.
    expect(alakai.publishOrder(members).order.map(entry => entry.name)).toEqual([
      '@alakai-harness/alakai-alpha',
      '@alakai-harness/alakai-zebra',
    ])
  })

  it('applies the harness payload policy to alakai and keeps upstream payloads for vendored packages', () => {
    const alakai = releaseFamily('alakai')
    const vendor = releaseFamily('vendor')
    const harness = member('packages/a/library', '@alakai-harness/alakai-library')
    const vendored = member('vendor/cordis', '@deepseek-ai/cordis')

    expect(() => { alakai.validatePayload(harness, ['package/lib/index.js', 'package/src/index.ts']) })
      .toThrow(/publishes source file/)
    expect(() => { vendor.validatePayload(vendored, ['package/lib/index.js', 'package/src/index.ts']) }).not.toThrow()
    expect(() => { vendor.validatePayload(vendored, []) }).toThrow(/empty tarball/)
  })

  it('drives the installed entry only for the family that publishes one', () => {
    expect(releaseFamily('alakai').installedEntry).toEqual({ packageName: '@alakai-harness/alakai', binPath: 'lib/bin.js' })
    expect(releaseFamily('vendor').installedEntry).toBeUndefined()
  })

  it('rejects an unknown family identifier', () => {
    expect(() => { releaseFamily('native') }).toThrow(/unknown release family/)
  })
})

describe('vendored version baseline', () => {
  it('drops an upstream prerelease segment and increments the patch', () => {
    expect(nextVendorVersion('4.0.0-rc.7', undefined)).toBe('4.0.1')
    expect(nextVendorVersion('1.0.0-rc.5', undefined)).toBe('1.0.1')
    expect(nextVendorVersion('1.8.1', undefined)).toBe('1.8.2')
  })

  it('increments from the last published version when a re-sync restored a lower one', () => {
    // Upstream moved rc.7 -> rc.8 after this repository published 4.0.1;
    // incrementing the manifest alone would name 4.0.1 a second time.
    expect(nextVendorVersion('4.0.0-rc.8', '4.0.1')).toBe('4.0.2')
    expect(nextVendorVersion('4.1.0', '4.0.1')).toBe('4.1.1')
  })

  it('appends a rehearsal prerelease without consuming its release numbers', () => {
    // A rehearsal burns 4.0.1-rc.1 and leaves 4.0.1 free, so the stable release
    // that follows takes those same numbers instead of skipping to 4.0.2.
    expect(nextVendorVersion('4.0.0-rc.7', undefined, 'rc.1')).toBe('4.0.1-rc.1')
    expect(nextVendorVersion('4.0.0-rc.7', '4.0.1-rc.1', 'rc.2')).toBe('4.0.1-rc.2')
    expect(nextVendorVersion('4.0.0-rc.7', '4.0.1-rc.1')).toBe('4.0.1')
    expect(nextVendorVersion('4.0.0-rc.7', '4.0.1')).toBe('4.0.2')
  })
})

describe('version precedence', () => {
  it('orders alpha, canary, and release-candidate versions by semver precedence', () => {
    expect(compareVersions('4.0.1-alpha.1', '4.0.1-canary.1')).toBeLessThan(0)
    expect(compareVersions('4.0.1-canary.1', '4.0.1-rc.1')).toBeLessThan(0)
    expect(compareVersions('4.0.1-rc.1', '4.0.1')).toBeLessThan(0)
  })

  it('ranks a release above the prerelease it follows', () => {
    // git --sort=v:refname disagrees, placing 4.0.1-rc.1 above 4.0.1, which is
    // why the newest published version is chosen here rather than by git.
    expect(compareVersions('4.0.1', '4.0.1-rc.1')).toBeGreaterThan(0)
    expect(compareVersions('4.0.1-rc.1', '4.0.1')).toBeLessThan(0)
  })

  it('compares numeric prerelease fields numerically', () => {
    expect(compareVersions('4.0.1-rc.10', '4.0.1-rc.1')).toBeGreaterThan(0)
    expect(compareVersions('4.0.1-rc.2', '4.0.1-rc.10')).toBeLessThan(0)
  })

  it('ranks a numeric field below an alphanumeric one, and a shorter list below a longer', () => {
    expect(compareVersions('4.0.1-1', '4.0.1-alpha')).toBeLessThan(0)
    expect(compareVersions('4.0.1-rc', '4.0.1-rc.1')).toBeLessThan(0)
    expect(compareVersions('4.0.2', '4.0.1')).toBeGreaterThan(0)
    expect(compareVersions('4.0.1-rc.1', '4.0.1-rc.1')).toBe(0)
  })
})

describe('payload change judgement', () => {
  const sourceShipping = member('vendor/cosmokit', '@deepseek-ai/cosmokit', {
    files: ['lib/index.js', 'lib/types/**/*.d.ts', 'src'],
  })
  const buildOutputOnly = member('vendor/cordis', '@deepseek-ai/cordis', {
    files: ['lib/index.js', 'lib/types/**/*.d.ts', 'bin.js'],
  })

  it('counts the manifest and the files npm always publishes', () => {
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/package.json')).toBe(true)
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/README.md')).toBe(true)
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/src/index.ts')).toBe(true)
  })

  it('counts build inputs for a package whose payload is build output', () => {
    // cordis publishes lib/ only, and lib/ is not tracked: without this, a real
    // source change reads as "nothing changed" and the next publish fails on a
    // version whose bytes moved.
    expect(reachesPayload(buildOutputOnly, 'vendor/cordis/src/context.ts')).toBe(true)
    expect(reachesPayload(buildOutputOnly, 'vendor/cordis/tsconfig.json')).toBe(true)
  })

  it('ignores paths no tarball carries', () => {
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/tests/unit.spec.ts')).toBe(false)
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/CHANGELOG.md')).toBe(false)
    // The README pattern is deliberately loose: over-reporting a change costs one
    // unnecessary patch bump, while under-reporting fails the next publish on a
    // version whose bytes moved.
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/README.i18n.yaml')).toBe(true)
    expect(reachesPayload(member('packages/a/library', '@alakai-harness/alakai-library', { files: ['lib/index.js'] }),
      'packages/a/library/tests/library.spec.ts')).toBe(false)
  })
})
