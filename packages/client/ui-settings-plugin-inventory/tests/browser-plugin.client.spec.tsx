// @vitest-environment jsdom
import { createSnapshotStore } from '@alakai-harness/alakai-client-store'
import type { ClientModuleLoader } from '@alakai-harness/alakai-client-modules/client'
import { Context, Service } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { LocaleRuntime } from '@alakai-harness/alakai-client-locale/client'
import { SlotRegistry } from '@alakai-harness/alakai-client-ui-renderer/client'
import { resolveSlotLabel } from '@alakai-harness/alakai-client-ui-slots'
import { usePinnedBrowserLanguages } from '@alakai-harness/alakai-client-test-runtime'
import { apply, inject, NS } from '../src/client/index.ts'
import { PluginInventorySettingsTab } from '../src/client/PluginInventorySettingsTab.tsx'
import type { PluginInventorySettingsTabInjected } from '../src/client/PluginInventorySettingsTab.tsx'
import { apply as hostApply } from '../src/index.ts'

usePinnedBrowserLanguages('ru-RU')
afterEach(cleanup)

const EMPTY = { entries: [] }
type ListResult =
  | { readonly ok: true; readonly value: typeof EMPTY }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

async function bench() {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  const retryClient = vi.fn(async () => {})
  ctx.provide('modules', { entries: { state: createSnapshotStore({ syncing: false, failures: [] }), retry: retryClient } } as unknown as ClientModuleLoader)
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  class RemoteService extends Service {
    readonly listeners = new Map<string, Set<() => void>>()

    $on(event: string, listener: () => void): () => void {
      const listeners = this.listeners.get(event) ?? new Set<() => void>()
      this.listeners.set(event, listeners)
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }

    constructor(serviceCtx: Context) {
      super(serviceCtx, 'remote')
    }
  }
  const remote = new RemoteService(ctx)
  const list = vi.fn<() => Promise<ListResult>>()
    .mockResolvedValue({ ok: true, value: EMPTY })
  ctx.provide('remote.pluginInventory', { list })
  return { ctx, retryClient, remote, slots: ctx.get('slots') as SlotRegistry, locale, list }
}

function declare(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: { 'settings.plugins.tab': { kind: 'list', scope: 'root' } },
  } as never, () => null)
}

describe('ui-settings-plugin-inventory browser plugin', () => {
  it('keeps the host Loader entry inert', () => {
    expect(hostApply).not.toThrow()
  })

  it('declares only the services used by the Settings Remote contribution', () => {
    expect(inject).toEqual(['slots', 'locale', 'remote', 'remote.pluginInventory', 'modules'])
  })

  it('registers a localized tab without reading the Remote eagerly', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()

    const entry = b.slots.entries('settings.plugins.tab')[0]!
    expect(entry.component).toBe(PluginInventorySettingsTab)
    expect(entry.options).toMatchObject({ id: 'all', order: 10 })
    expect(entry.locale).toBe(NS)
    expect(resolveSlotLabel(entry.options.label)).toBe('Список плагинов')
    expect(b.list).not.toHaveBeenCalled()

    const injected = (entry.inject as unknown as () => PluginInventorySettingsTabInjected)()
    const changed = vi.fn()
    const stopChanges = injected.hooks.inventoryRevision.subscribe(changed)
    for (const listener of b.remote.listeners.get('plugin-manager/changed') ?? []) listener()
    for (const listener of b.remote.listeners.get('settings/document-updated') ?? []) listener()
    expect(changed).toHaveBeenCalledTimes(2)
    b.ctx.emit('connection/reset')
    expect(changed).toHaveBeenCalledTimes(3)
    stopChanges()
    b.ctx.emit('connection/reset')
    for (const listener of b.remote.listeners.get('plugin-manager/changed') ?? []) listener()
    expect(changed).toHaveBeenCalledTimes(3)
    const text = { en: 'Local tools', ru: 'Локальные инструменты' }
    expect(injected.resolveText(text)).toBe('Локальные инструменты')
    b.locale.setLocale('en')
    expect(injected.resolveText(text)).toBe('Local tools')
    b.locale.setLocale('ru')
    injected.retryClient()
    const retryError = vi.spyOn(b.ctx.logger, 'error').mockImplementation(() => {})
    b.retryClient.mockRejectedValueOnce(new Error('retry unavailable'))
    injected.retryClient()
    await vi.waitFor(() => { expect(retryError).toHaveBeenCalled() })
    retryError.mockRestore()
    await expect(injected.list()).resolves.toEqual(EMPTY)
    expect(b.list).toHaveBeenCalledOnce()
    b.list.mockResolvedValueOnce({ ok: false, error: { code: 'REMOTE_ERROR', message: 'unavailable' } })
    await expect(injected.list()).rejects.toThrow('pluginInventory.list failed: REMOTE_ERROR: unavailable')

    // Shipped preset names resolve over the agent-preset dictionaries the
    // real plugin registers; user-authored metadata stays untranslated.
    b.locale.register('settings.agentPreset', 'ru', { presetStandardName: 'Стандартный режим' } as never)
    expect(injected.presetName({ id: 'standard', isDefault: true, rows: [] })).toBe('Стандартный режим')
    expect(injected.presetName({ id: 'mine', name: '我自己的', isDefault: false, rows: [] })).toBe('我自己的')
    await b.ctx.fiber.dispose()
  })

  it('follows locale and recovers across late declaration and declarer reload', async () => {
    const b = await bench()
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(b.slots.entries('settings.plugins.tab')).toHaveLength(0)

    const stop = declare(b.slots)
    await vi.waitFor(() => { expect(b.slots.entries('settings.plugins.tab')).toHaveLength(1) })
    b.locale.setLocale('en')
    expect(resolveSlotLabel(b.slots.entries('settings.plugins.tab')[0]!.options.label)).toBe('Plugin list')

    stop()
    expect(b.slots.entries('settings.plugins.tab')).toHaveLength(0)
    declare(b.slots)
    await vi.waitFor(() => {
      expect(b.slots.entries('settings.plugins.tab')[0]?.component).toBe(PluginInventorySettingsTab)
    })

    await fiber.dispose()
    expect(b.slots.entries('settings.plugins.tab')).toHaveLength(0)
    expect(() => b.locale.register(NS, 'ru', {})).not.toThrow()
    await b.ctx.fiber.dispose()
  })
})
