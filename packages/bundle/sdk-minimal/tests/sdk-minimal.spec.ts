/** The standalone SDK-minimal bundle's complete declared Cordis tree. */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as yaml from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { entryListSchema } from '@deepseek-ai/cordis-plugin-include'

function packageName(specifier: string): string {
  return specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]!
}

describe('alakai-sdk-minimal bundle', () => {
  it('declares one standalone allowlisted tree with every row dependency', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      alakai?: { bundle?: { patch?: string } }
    }
    expect(manifest.alakai?.bundle?.patch).toBe('./cordis.patch.yml')
    const patches = yaml.load(
      readFileSync(resolve(root, manifest.alakai!.bundle!.patch!), 'utf8'),
      { schema: entryListSchema },
    ) as Array<{ insert?: Array<{ id?: string; inject?: string[]; name?: string; config?: Record<string, unknown>; disabled?: unknown }> }>
    expect(patches).toHaveLength(1)
    const rows = patches[0]?.insert ?? []
    expect(rows.map(row => [row.id, row.name])).toEqual([
      ['sdk-app-startup', '@alakai-harness/alakai-sdk-app'],
      ['sdk-jsonrpc-server', '@alakai-harness/alakai-sdk-jsonrpc-server'],
      ['deepseek-llm-api-extensions', '@alakai-harness/alakai-deepseek-llm-api-extensions'],
      ['session-log-deepseek', '@alakai-harness/alakai-session-log-deepseek'],
      ['plugin-package-inventory-deepseek', '@alakai-harness/alakai-plugin-package-inventory-deepseek'],
      ['llm-deepseek', '@alakai-harness/alakai-llm-deepseek-api-key'],
      ['sandbox', '@alakai-harness/alakai-sandbox-local'],
      ['filesystem', '@alakai-harness/alakai-fs-local'],
      ['attachment-local', '@alakai-harness/alakai-attachment-local'],
      ['tool-fs', '@alakai-harness/alakai-tool-fs'],
      ['working-directory', '@alakai-harness/alakai-working-directory'],
      ['tool-working-directory', '@alakai-harness/alakai-tool-working-directory'],
      ['session-projection', '@alakai-harness/alakai-session-projection'],
      ['token-meter', '@alakai-harness/alakai-token-meter'],
      ['compaction-basic', '@alakai-harness/alakai-compaction-basic'],
      ['image-offload', '@alakai-harness/alakai-compaction-image-offload'],
      ['sandbox-policy', '@alakai-harness/alakai-sandbox-policy'],
      ['subprocess', '@alakai-harness/alakai-subprocess-local'],
      ['pty', '@alakai-harness/alakai-terminal'],
      ['terminal-bash', '@alakai-harness/alakai-terminal-bash'],
      ['terminal-pwsh', '@alakai-harness/alakai-terminal-bash'],
      ['timer', '@deepseek-ai/cordis-plugin-timer'],
      ['llm', '@alakai-harness/alakai-llm'],
      ['session', '@alakai-harness/alakai-session'],
      ['session-title', '@alakai-harness/alakai-session-title'],
      ['system-prompt', '@alakai-harness/alakai-system-prompt'],
      ['tools', '@alakai-harness/alakai-tools'],
      ['tool-executor-native', '@alakai-harness/alakai-tool-executor-native'],
      ['mcp-resources', '@alakai-harness/alakai-mcp-resources'],
      ['agent', '@alakai-harness/alakai-agent'],
      ['llm-retry', '@alakai-harness/alakai-llm-retry'],
      ['jobs', '@alakai-harness/alakai-jobs-local'],
      ['agent-loop', '@alakai-harness/alakai-agent-loop'],
      ['persistent-bash', '@alakai-harness/alakai-tool-bash-persistent'],
      ['persistent-pwsh', '@alakai-harness/alakai-tool-pwsh-persistent'],
      ['sessions', '@alakai-harness/alakai-session-persistence-jsonl'],
      ['session-checkpoint-policy', '@alakai-harness/alakai-session-checkpoint-policy'],
    ])
    expect(rows.find(row => row.id === 'sdk-app-startup')?.config).toEqual({ profile: 'sdk-minimal' })
    expect(rows.find(row => row.id === 'sdk-jsonrpc-server')).toMatchObject({
      inject: ['sdkAppStartup', 'loader'],
      config: { maxTokensAsSuccess: false },
    })
    expect(rows.find(row => row.id === 'llm-deepseek')?.config).toEqual({
      apiKeyEnv: 'DEEPSEEK_API_KEY',
      defaultContextWindow: { __jsExpr: 'Number(process.env.ALAKAI_CONTEXT_WINDOW ?? 1000000)' },
      streamIdleTimeoutMs: 172800000,
    })
    expect(rows.find(row => row.id === 'system-prompt')?.config).toEqual({
      includeHarnessIdentity: false,
      includeRuntimeContext: false,
      personaPrefix: { __jsExpr: "process.env.ALAKAI_SYSTEM_PROMPT ?? 'You are a helpful software engineer assistant.'" },
    })
    expect(rows.find(row => row.id === 'agent-loop')?.config).toEqual({ agents: [] })
    expect(rows.find(row => row.id === 'tool-fs')?.config).toEqual({ read: false, readImage: true, write: false, edit: false })
    expect(rows.find(row => row.id === 'compaction-basic')?.config).toBeUndefined()
    expect(rows.find(row => row.id === 'terminal-bash')).toMatchObject({
      disabled: { __jsExpr: "process.platform === 'win32'" },
    })
    expect(rows.find(row => row.id === 'terminal-pwsh')).toMatchObject({
      disabled: { __jsExpr: "process.platform !== 'win32'" },
      config: { shellDialect: 'pwsh', timeoutMs: 300000 },
    })
    expect(Object.keys(manifest.dependencies ?? {}).sort()).toEqual(
      [...new Set(rows.map(row => row.name).filter((name): name is string => name !== undefined).map(packageName))].sort(),
    )
  })
})
