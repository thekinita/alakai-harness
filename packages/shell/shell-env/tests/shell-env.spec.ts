/**
 * Registry tests for `@alakai-harness/alakai-shell-env`: built-in facts, contributor
 * ownership and validation, collection ordering, effect-scoped disposal, and
 * the explicit disposer contract.
 */

import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { ToolCallId } from '@alakai-harness/alakai-llm'
import type { Agent } from '@alakai-harness/alakai-agent'
import { SESSION_FORMAT_VERSION } from '@alakai-harness/alakai-session'
import type { ToolExecution } from '@alakai-harness/alakai-tools'
import { ShellEnvRegistry } from '@alakai-harness/alakai-shell-env'
import * as BashEnvPlugin from '@alakai-harness/alakai-shell-env'

const testToolSignal = new AbortController().signal

afterEach(() => vi.unstubAllEnvs())

function execution(sessionId?: string): ToolExecution {
  return {
    signal: testToolSignal,
    token: Symbol('bash-env-test') as ToolExecution['token'],
    callId: ToolCallId('bash-env-call'),
    rootCallId: ToolCallId('bash-env-call'),
    name: 'bash',
    arguments: { command: 'true' },
    ...(sessionId === undefined
      ? {}
      : {
        agent: {
          session: {
            header: { version: SESSION_FORMAT_VERSION, id: sessionId, createdAt: 0, isSeeded: false },
          },
        } as unknown as Agent,
      }),
  }
}

describe('ShellEnvRegistry', () => {
  it('collects unconditional shell facts and the current agent session id', () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { alakaiHome: './test-alakai-home' })

    expect(registry.collect(execution())).toEqual({
      ALAKAI_HOME: resolve('./test-alakai-home'),
      ALAKAI_SHELL: '1',
    })
    expect(registry.collect(execution('session-a'))).toEqual({
      ALAKAI_HOME: resolve('./test-alakai-home'),
      ALAKAI_SESSION_ID: 'session-a',
      ALAKAI_SHELL: '1',
    })
  })

  it('collects the launcher-provided profile name and directory when a profile context exists', () => {
    const ctx = new Context()
    ctx.provide('profileContext', {
      name: 'web', dir: '/profiles/web', patchPath: '/profiles/web/cordis.patch.yml', installAnchor: '/alakai/package.json',
      cwd: '/work', home: '/home', startedBundles: [], overlays: [], telemetryDisabledEnv: undefined,
    })
    const registry = new ShellEnvRegistry(ctx, { alakaiHome: './test-alakai-home' })
    expect(registry.collect(execution())).toMatchObject({ ALAKAI_PROFILE: 'web', ALAKAI_PROFILE_DIR: '/profiles/web' })
    expect(() => registry.register({
      name: 'profile-claimer',
      variables: { ALAKAI_PROFILE: { description: 'Reserved key.' } },
      resolve: () => ({}),
    })).toThrow(/reserved key "ALAKAI_PROFILE"/)
  })

  it('resolves ALAKAI_HOME from the ambient override or the user-home default', () => {
    vi.stubEnv('ALAKAI_HOME', './ambient-alakai-home')
    const fromEnvironment = new ShellEnvRegistry(new Context())
    expect(fromEnvironment.collect(execution()).ALAKAI_HOME).toBe(resolve('./ambient-alakai-home'))

    vi.stubEnv('ALAKAI_HOME', undefined)
    const fromDefault = new ShellEnvRegistry(new Context())
    expect(fromDefault.collect(execution()).ALAKAI_HOME).toBe(join(homedir(), '.alakai'))
  })

  it('collects declared contributor variables and omits unavailable values', () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { alakaiHome: './test-alakai-home' })
    registry.register({
      name: 'optional-session-fact',
      variables: {
        ALAKAI_SESSION_OPTIONAL: { description: 'Optional session-scoped test fact.' },
      },
      resolve: exec => exec.agent === undefined ? {} : { ALAKAI_SESSION_OPTIONAL: exec.agent.session.header.id },
    })
    registry.register({
      name: 'always-available-fact',
      variables: {
        ALAKAI_ALWAYS_AVAILABLE: { description: 'Always-available test fact.' },
      },
      resolve: () => ({ ALAKAI_ALWAYS_AVAILABLE: 'yes' }),
    })

    expect(registry.collect(execution())).not.toHaveProperty('ALAKAI_SESSION_OPTIONAL')
    expect(registry.collect(execution()).ALAKAI_ALWAYS_AVAILABLE).toBe('yes')
    expect(registry.collect(execution('session-b')).ALAKAI_SESSION_OPTIONAL).toBe('session-b')
    expect(registry.list()).toEqual([
      {
        contributor: 'always-available-fact',
        description: 'Always-available test fact.',
        key: 'ALAKAI_ALWAYS_AVAILABLE',
      },
      {
        contributor: 'optional-session-fact',
        description: 'Optional session-scoped test fact.',
        key: 'ALAKAI_SESSION_OPTIONAL',
      },
    ])
  })

  it('rejects duplicate variable ownership at registration time', () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { alakaiHome: './test-alakai-home' })
    registry.register({
      name: 'first',
      variables: { ALAKAI_SHARED: { description: 'First owner.' } },
      resolve: () => ({ ALAKAI_SHARED: 'first' }),
    })

    expect(() => registry.register({
      name: 'second',
      variables: { ALAKAI_SHARED: { description: 'Second owner.' } },
      resolve: () => ({ ALAKAI_SHARED: 'second' }),
    })).toThrow(/ALAKAI_SHARED.*first.*second|ALAKAI_SHARED.*second.*first/)
  })

  it('rejects duplicate contributor names and malformed declarations', () => {
    const registry = new ShellEnvRegistry(new Context(), { alakaiHome: './test-alakai-home' })
    registry.register({
      name: 'declared',
      variables: { ALAKAI_DECLARED: { description: 'Declared fact.' } },
      resolve: () => ({}),
    })

    expect(() => registry.register({
      name: 'declared',
      variables: { ALAKAI_ANOTHER: { description: 'Another fact.' } },
      resolve: () => ({}),
    })).toThrow(/already registered/)
    expect(() => registry.register({
      name: ' ',
      variables: { ALAKAI_BLANK_NAME: { description: 'Blank owner.' } },
      resolve: () => ({}),
    })).toThrow(/name must be non-empty/)
    expect(() => registry.register({
      name: 'invalid-key',
      variables: { alakai_invalid: { description: 'Invalid key.' } } as unknown as Record<'ALAKAI_INVALID', { description: string }>,
      resolve: () => ({}),
    })).toThrow(/invalid key/)
    expect(() => registry.register({
      name: 'reserved-key',
      variables: { ALAKAI_HOME: { description: 'Reserved key.' } },
      resolve: () => ({}),
    })).toThrow(/reserved key/)
    expect(() => registry.register({
      name: 'blank-description',
      variables: { ALAKAI_BLANK_DESCRIPTION: { description: ' ' } },
      resolve: () => ({}),
    })).toThrow(/must describe/)
  })

  it('rejects undeclared variables returned by a contributor', () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { alakaiHome: './test-alakai-home' })
    registry.register({
      name: 'drifted-provider',
      variables: { ALAKAI_DECLARED: { description: 'Declared fact.' } },
      resolve: () => ({ ALAKAI_UNDECLARED: 'bad' }),
    })

    expect(() => registry.collect(execution())).toThrow(/drifted-provider.*ALAKAI_UNDECLARED/)
  })

  it('rejects non-string values returned by a contributor', () => {
    const registry = new ShellEnvRegistry(new Context(), { alakaiHome: './test-alakai-home' })
    registry.register({
      name: 'wrong-value-type',
      variables: { ALAKAI_STRING: { description: 'String fact.' } },
      resolve: () => ({ ALAKAI_STRING: 42 }) as unknown as Record<'ALAKAI_STRING', string>,
    })

    expect(() => registry.collect(execution())).toThrow(/wrong-value-type.*non-string.*ALAKAI_STRING/)
  })

  it('removes an effect-scoped contributor when its plugin is disposed', async () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { alakaiHome: './test-alakai-home' })
    const fiber = await ctx.plugin({
      inject: ['shellEnv'],
      apply(inner: Context) {
        inner.shellEnv.register({
          name: 'temporary',
          variables: { ALAKAI_TEMPORARY: { description: 'Temporary fact.' } },
          resolve: () => ({ ALAKAI_TEMPORARY: 'present' }),
        })
      },
    })

    expect(registry.collect(execution()).ALAKAI_TEMPORARY).toBe('present')
    await fiber.dispose()
    expect(registry.collect(execution())).not.toHaveProperty('ALAKAI_TEMPORARY')
  })

  it('returns an explicit contributor disposer', () => {
    const registry = new ShellEnvRegistry(new Context(), { alakaiHome: './test-alakai-home' })
    const dispose = registry.register({
      name: 'explicit-disposal',
      variables: { ALAKAI_EXPLICIT_DISPOSAL: { description: 'Explicitly disposed fact.' } },
      resolve: () => ({ ALAKAI_EXPLICIT_DISPOSAL: 'present' }),
    })

    expect(registry.collect(execution()).ALAKAI_EXPLICIT_DISPOSAL).toBe('present')
    dispose()
    expect(registry.collect(execution())).not.toHaveProperty('ALAKAI_EXPLICIT_DISPOSAL')
  })

  it('the plugin registers the service with no contributors on load', async () => {
    const ctx = new Context()
    await ctx.plugin(BashEnvPlugin)
    expect(ctx.shellEnv).toBeInstanceOf(ShellEnvRegistry)
    expect(ctx.shellEnv.list()).toEqual([])
  })
})
