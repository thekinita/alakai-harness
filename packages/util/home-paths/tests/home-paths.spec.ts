import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AGENTS_HOME_DIR_NAME,
  DEFAULT_AGENTS_HOME_DISPLAY,
  DEFAULT_ALAKAI_HOME_DISPLAY,
  ALAKAI_HOME_DIR_NAME,
  agentsHomeDisplay,
  canonicalizeWatchPath,
  defaultAgentsHome,
  defaultAlakaiHome,
  alakaiCachePath,
  alakaiHomeDisplay,
  alakaiHomePath,
  expandHomePath,
  resolveAgentsHome,
  resolveAlakaiHome,
} from '@alakai-harness/alakai-home-paths'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('alakai path helpers', () => {
  it('owns the shared default ALAKAI home directory name', () => {
    expect(ALAKAI_HOME_DIR_NAME).toBe('.alakai')
    expect(DEFAULT_ALAKAI_HOME_DISPLAY).toBe('~/.alakai')
    expect(defaultAlakaiHome()).toBe(join(homedir(), '.alakai'))
  })

  it('expands tilde paths without changing non-tilde paths', () => {
    expect(expandHomePath('~')).toBe(homedir())
    expect(expandHomePath('~/.alakai')).toBe(join(homedir(), '.alakai'))
    expect(expandHomePath('~\\.alakai')).toBe(join(homedir(), '.alakai'))
    expect(expandHomePath('/tmp/.alakai')).toBe('/tmp/.alakai')
    expect(expandHomePath('~other/.alakai')).toBe('~other/.alakai')
  })

  it('resolves explicit path before ALAKAI_HOME and the default', () => {
    const envHome = join(homedir(), 'env-alakai')

    expect(resolveAlakaiHome('/tmp/explicit-alakai', { ALAKAI_HOME: '~/env-alakai' })).toBe(resolve('/tmp/explicit-alakai'))
    expect(resolveAlakaiHome(undefined, { ALAKAI_HOME: '~/env-alakai' })).toBe(envHome)
    expect(resolveAlakaiHome(undefined, {})).toBe(defaultAlakaiHome())
  })

  it('treats an empty or whitespace-only ALAKAI_HOME as unset', () => {
    expect(resolveAlakaiHome(undefined, { ALAKAI_HOME: '' })).toBe(defaultAlakaiHome())
    expect(resolveAlakaiHome(undefined, { ALAKAI_HOME: '   ' })).toBe(defaultAlakaiHome())
  })

  it('joins child segments onto the resolved ALAKAI_HOME', () => {
    vi.stubEnv('ALAKAI_HOME', '~/env-alakai')
    expect(alakaiHomePath()).toBe(join(homedir(), 'env-alakai'))
    expect(alakaiHomePath('storages', 'cache')).toBe(join(homedir(), 'env-alakai', 'storages', 'cache'))
  })

  it('labels a resolved home by whether it is the default root', () => {
    expect(alakaiHomeDisplay(resolve(defaultAlakaiHome()))).toBe('~/.alakai')
    expect(alakaiHomeDisplay('/some/other/root')).toBe('$ALAKAI_HOME')
  })

  it('owns the shared default agents home directory name', () => {
    expect(AGENTS_HOME_DIR_NAME).toBe('.agents')
    expect(DEFAULT_AGENTS_HOME_DISPLAY).toBe('~/.agents')
    expect(defaultAgentsHome()).toBe(join(homedir(), '.agents'))
  })

  it('resolves an explicit agents home before ALAKAI_AGENTS_HOME and the default', () => {
    const envHome = join(homedir(), 'env-agents')

    expect(resolveAgentsHome('/tmp/explicit-agents', { ALAKAI_AGENTS_HOME: '~/env-agents' })).toBe(resolve('/tmp/explicit-agents'))
    expect(resolveAgentsHome(undefined, { ALAKAI_AGENTS_HOME: '~/env-agents' })).toBe(envHome)
    expect(resolveAgentsHome(undefined, {})).toBe(defaultAgentsHome())
  })

  it('treats an empty or whitespace-only ALAKAI_AGENTS_HOME as unset', () => {
    expect(resolveAgentsHome(undefined, { ALAKAI_AGENTS_HOME: '' })).toBe(defaultAgentsHome())
    expect(resolveAgentsHome(undefined, { ALAKAI_AGENTS_HOME: '   ' })).toBe(defaultAgentsHome())
  })

  it('labels a resolved agents home by whether it is the default root', () => {
    expect(agentsHomeDisplay(resolve(defaultAgentsHome()))).toBe('~/.agents')
    expect(agentsHomeDisplay('/some/other/root')).toBe('$ALAKAI_AGENTS_HOME')
  })

  it.each([
    [undefined, join(homedir(), '.alakai')],
    ['', join(homedir(), '.alakai')],
    ['   ', join(homedir(), '.alakai')],
    ['~/env-alakai', join(homedir(), 'env-alakai')],
    ['./relative-alakai', resolve('./relative-alakai')],
  ] as const)('resolves cache paths with ALAKAI_HOME=%j', (home, expectedHome) => {
    vi.stubEnv('ALAKAI_HOME', home)
    try {
      expect(alakaiCachePath()).toBe(join(expectedHome, 'cache'))
      expect(alakaiCachePath('models', 'index.json')).toBe(join(expectedHome, 'cache', 'models', 'index.json'))
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('resolves configured cache homes before the environment', () => {
    vi.stubEnv('ALAKAI_HOME', '~/env-alakai')
    try {
      expect(alakaiCachePath({ alakaiHome: '~/explicit-alakai' })).toBe(join(homedir(), 'explicit-alakai', 'cache'))
      expect(alakaiCachePath({ alakaiHome: './explicit-alakai' }, 'attachments', 'request-images'))
        .toBe(resolve('./explicit-alakai/cache/attachments/request-images'))
      expect(alakaiCachePath({}, 'attachments')).toBe(join(homedir(), 'env-alakai', 'cache', 'attachments'))
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('canonicalizes a watcher ancestor while preserving a missing suffix', async () => {
    const root = await mkdtemp(join(tmpdir(), 'alakai-watch-path-'))
    const target = join(root, 'target')
    const alias = join(root, 'alias')
    try {
      await mkdir(target)
      await symlink(target, alias, process.platform === 'win32' ? 'junction' : 'dir')
      await expect(canonicalizeWatchPath(alias)).resolves.toBe(await realpath(target))
      await expect(canonicalizeWatchPath(join(alias, 'later', 'config.yml'))).resolves.toBe(
        join(await realpath(target), 'later', 'config.yml'),
      )
      const file = join(root, 'file')
      await writeFile(file, 'not a directory')
      await expect(canonicalizeWatchPath(join(file, 'child'))).rejects.toMatchObject({ code: 'ENOTDIR' })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
