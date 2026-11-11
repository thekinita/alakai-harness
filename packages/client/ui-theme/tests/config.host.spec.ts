import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import type { IndexInjection, WebResourceRoute, WebServer } from '@alakai-harness/alakai-host-webserver'
import * as HostPlugin from '../src/index.ts'
import { liveConfig, omitsGeneratedPage } from '../../../settings/settings/tests/live-config.ts'
import { plainConfig } from '../../../settings/settings/src/schema.ts'
import {
  DEFAULT_PREFERENCE, Config, apply,
} from '@alakai-harness/alakai-client-ui-theme'

/** The Peer an index render speaks for; this listener reads no field of it. */
const PAGE_PEER = { principal: { kind: 'owner' } } as Parameters<WebServer['renderIndex']>[1]


/** Collect the injection table the way an index render or boot payload does. */
function collect(ctx: Context): IndexInjection[] {
  const table: IndexInjection[] = []
  ctx.emit('webserver/index-inject', table, PAGE_PEER)
  return table
}

/** Narrow a theme style or script row and return its text. */
function rowText(row: IndexInjection | undefined): string {
  if (row?.kind !== 'script' && row?.kind !== 'style') throw new Error('expected a style or script row')
  return row.text
}

describe('ui-theme host', () => {
  it('registers, validates, and disposes the durable theme namespace with its fiber', async () => {
    const ctx = new Context()
    const configuration = await liveConfig(ctx, { Config, apply })
    const { fiber } = configuration
    expect(plainConfig(configuration.fiber.effectiveConfig)).toEqual({ pajamasPilot: false, preference: DEFAULT_PREFERENCE, fontSize: 14, codeFontSize: 11, terminalFontSize: 13, textFontFamily: '', codeFontFamily: '', terminalFontFamily: '' })
    await configuration.update({ preference: 'dark', fontSize: 10, codeFontSize: 16, codeFontFamily: '"Iosevka"' })
    expect(plainConfig(configuration.fiber.effectiveConfig)).toEqual({ pajamasPilot: false, preference: 'dark', fontSize: 10, codeFontSize: 16, terminalFontSize: 13, textFontFamily: '', codeFontFamily: '"Iosevka"', terminalFontFamily: '' })
    await configuration.update({ fontSize: 22 })
    expect(plainConfig(configuration.fiber.effectiveConfig)).toMatchObject({ preference: 'dark', fontSize: 22 })
    await expect(configuration.update({ preference: 'sepia' })).rejects.toThrow()
    await expect(configuration.update({ fontSize: 9 })).rejects.toThrow()
    await expect(configuration.update({ fontSize: 23 })).rejects.toThrow()
    await expect(configuration.update({ codeFontSize: 17 })).rejects.toThrow()
    await expect(configuration.update({ terminalFontSize: 9 })).rejects.toThrow()
    await fiber.dispose()
  })

  it('answers each collection with the current durable preference until disposal', async () => {
    const ctx = new Context()
    ctx.on('webserver/index-inject', (table) => {
      table.push({ kind: 'script', placement: 'head', text: 'window.afterTheme=true' })
    })
    const configuration = await liveConfig(ctx, { Config, apply })
    const { fiber } = configuration
    const rows = collect(ctx)
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({ kind: 'style' })
    expect(rows[1]).toMatchObject({ kind: 'script', placement: 'body' })
    expect(rows[2]).toMatchObject({ kind: 'script', placement: 'head', text: 'window.afterTheme=true' })
    expect(rowText(rows[0])).toContain('@media(prefers-color-scheme:dark)')
    expect(rowText(rows[1])).toContain('const preference = "system"')
    expect(rowText(rows[1])).toContain('"14px"')
    expect(rowText(rows[1])).not.toContain('--alakai-font-family')
    await configuration.update({ preference: 'dark', fontSize: 22, terminalFontSize: 18, terminalFontFamily: 'MesloLGS NF' })
    expect(rowText(collect(ctx)[1])).toContain('"--alakai-terminal-font-size", "18px"')
    expect(rowText(collect(ctx)[1])).toContain('"--alakai-font-family-terminal", "\\"MesloLGS NF\\""')
    expect(rowText(collect(ctx)[0])).toContain('color-scheme:dark')
    expect(rowText(collect(ctx)[1])).toContain('const preference = "dark"')
    expect(rowText(collect(ctx)[1])).toContain('"22px"')
    await fiber.dispose()
    expect(collect(ctx)).toEqual([{ kind: 'script', placement: 'head', text: 'window.afterTheme=true' }])
  })

  it('uses the system preference without a settings provider', async () => {
    const ctx = new Context()
    await ctx.plugin({ Config, apply }).await()
    expect(rowText(collect(ctx)[1])).toContain('const preference = "system"')
  })

  it('exposes the pilot marker only when explicitly enabled', async () => {
    const ctx = new Context()
    const fiber = ctx.plugin({ Config, apply }, { pajamasPilot: true })
    await fiber.await()
    expect(collect(ctx).some(row => row.kind === 'script' && row.text.includes("dataset.pajamasPilot = 'enabled'"))).toBe(true)
    await fiber.dispose()
    expect(collect(ctx)).toEqual([])
  })

  it('serves pilot assets and releases their routes with the plugin', async () => {
    const ctx = new Context()
    const routes = new Map<string, WebResourceRoute>()
    ctx.provide('webServer', {
      register(route: WebResourceRoute) {
        routes.set(route.path, route)
        return () => { routes.delete(route.path) }
      },
    } as WebServer)
    const fiber = ctx.plugin({ Config, apply }, { pajamasPilot: true })
    await fiber.await()
    for (const [name, media] of [['GitLabSans.woff2', 'font/woff2'], ['GitLabMono.woff2', 'font/woff2'], ['search.svg', 'image/svg+xml']] as const) {
      const path = `/pajamas-pilot/${name}`
      const route = routes.get(path)
      expect(route).toBeDefined()
      const response = await route!.resource(new Request(`http://localhost${path}`))
      expect(response.headers.get('content-type')).toBe(media)
      expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0)
    }
    await fiber.dispose()
    expect(routes.size).toBe(0)
  })

  it('serves bundled fonts without enabling the pilot', async () => {
    const ctx = new Context()
    const routes = new Map<string, WebResourceRoute>()
    ctx.provide('webServer', {
      register(route: WebResourceRoute) {
        routes.set(route.path, route)
        return () => { routes.delete(route.path) }
      },
    } as WebServer)
    const fiber = ctx.plugin({ Config, apply })
    await fiber.await()
    for (const name of ['GitLabSans.woff2', 'GitLabMono.woff2']) {
      const path = `/pajamas-pilot/${name}`
      const route = routes.get(path)
      expect(route).toBeDefined()
      const response = await route!.resource(new Request(`http://localhost${path}`))
      expect(response.headers.get('content-type')).toBe('font/woff2')
      expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0)
    }
    expect(routes.has('/pajamas-pilot/search.svg')).toBe(false)
    await fiber.dispose()
    expect(routes.size).toBe(0)
  })


})

it('keeps its own instance off the generated Settings pages', () => omitsGeneratedPage(ctx => ctx.plugin(HostPlugin)))
