import { executeToolFixture } from '@alakai-harness/alakai-tool-testkit'
import * as NativeToolExecutor from '@alakai-harness/alakai-tool-executor-native'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt, { renderPrompt } from '@alakai-harness/alakai-system-prompt'
import ToolRuntime from '@alakai-harness/alakai-tools'
import { ToolCallId } from '@alakai-harness/alakai-llm'
import McpResources from '@alakai-harness/alakai-mcp-resources'
import { createScope } from '@alakai-harness/alakai-scope'
import { registerServerContext } from '../src/server-context.ts'

const roots: Context[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(ctx => ctx.fiber.dispose())) })

async function setup() {
  const ctx = new Context()
  roots.push(ctx)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolExecutor)
  await ctx.plugin(McpResources)
  return ctx
}

describe('MCP server context', () => {
  it('publishes literal instructions and withdraws the prompt and resource provider together', async () => {
    const ctx = await setup()
    let instructions = 'MCP server: docs\nKeep {{server.template}} literal.'
    const fiber = await ctx.plugin({ apply(inner: Context) {
      registerServerContext(inner, 'docs', {
        resources: { request: async () => ({ resources: [] }) },
        instructions: () => instructions,
      })
    } })
    expect(renderPrompt(await ctx.systemPrompt.assemble())).toContain(instructions)
    instructions = 'MCP server: docs\nUpdated instructions.'
    expect(renderPrompt(await ctx.systemPrompt.assemble())).toContain(instructions)
    await fiber.dispose()
    expect(renderPrompt(await ctx.systemPrompt.assemble())).not.toContain('MCP server: docs')
    const result = await executeToolFixture(ctx, {
      name: 'list_mcp_resources', arguments: { server: 'docs' },
      callId: ToolCallId('disposed-resource'), signal: new AbortController().signal,
    })
    expect(result.isError).toBe(true)
  })

  it('shows scoped server instructions only to the owning scope', async () => {
    const ctx = await setup()
    const scopeKey = {}
    await ctx.plugin({ apply(inner: Context) {
      const scoped = createScope(inner, scopeKey)
      registerServerContext(scoped.ctx, 'private', {
        resources: { request: async () => ({ resources: [] }) },
        instructions: () => 'Private server instructions.',
      })
    } })
    expect(renderPrompt(await ctx.systemPrompt.assemble({ scope: scopeKey }))).toContain('Private server instructions.')
    expect(renderPrompt(await ctx.systemPrompt.assemble())).not.toContain('Private server instructions.')
  })

  it('withholds ambient server instructions and resource names from an admitted Session', async () => {
    const ctx = await setup()
    registerServerContext(ctx, 'ambient', {
      resources: { request: async () => ({ resources: [] }) },
      instructions: () => 'Ambient MCP instructions.',
    })
    const scope = {}
    const authority = new AbortController()
    await ctx.inject(['tools'], inner => {
      const restricted = createScope(inner, scope)
      const executor = new NativeToolExecutor.NativeToolExecutor(restricted.ctx)
      restricted.ctx.tools.setExecutor(executor)
      restricted.ctx.tools.bindSessionTools(executor, [], authority.signal)
    })

    const ordinary = renderPrompt(await ctx.systemPrompt.assemble())
    expect(ordinary).toContain('Ambient MCP instructions.')
    expect(ordinary).toContain('MCP resource servers')
    for (const revoked of [false, true]) {
      if (revoked) authority.abort()
      const strict = renderPrompt(await ctx.systemPrompt.assemble({ scope }))
      expect(strict).not.toContain('Ambient MCP instructions.')
      expect(strict).not.toContain('MCP resource servers')
    }
  })
})
