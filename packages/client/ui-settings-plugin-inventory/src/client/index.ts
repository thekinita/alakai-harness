/** Read-only Host plugin inventory registered into Web Settings. */

import type {} from '@alakai-harness/alakai-client-locale/client'
import type {} from '@alakai-harness/alakai-client-modules/client'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@alakai-harness/alakai-client-ui-settings/client'
import type {} from '@alakai-harness/alakai-client-ui-renderer/client'
// Type-only: pulls the 'settings.agentPreset' LocaleNamespaceMap merge, whose
// dictionaries the shipped-preset name resolution below reads.
import type {} from '@alakai-harness/alakai-client-ui-agent-preset/client'
// Inline-safe shared fold: shipped ids map to dictionary keys in one home.
import { presetDisplayText } from '@alakai-harness/alakai-agent-preset-registry/display'
import { PluginInventorySettingsTab, type PluginInventorySettingsTabInjected } from './PluginInventorySettingsTab.tsx'
import { en, ru, type PluginInventoryLocaleKey } from './locales.ts'

export type { PluginInventorySettingsTabInjected, PluginInventorySettingsTabProps } from './PluginInventorySettingsTab.tsx'
export type { PluginInventoryLocaleKey } from './locales.ts'

declare module '@alakai-harness/alakai-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Read-only Host plugin inventory copy. */
    'settings.pluginInventory': PluginInventoryLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'settings.pluginInventory'

/** Services required by the Settings registration and generated Remote face. */
export const inject = ['slots', 'locale', 'remote', 'remote.pluginInventory', 'modules']

/** Contribute the lazy inventory tab to the Plugins settings section. */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { en, ru }), 'ui-settings-plugin-inventory: dictionaries')

  const t = ctx.locale.bind(NS)
  const list: PluginInventorySettingsTabInjected['list'] = async () => {
    const result = await ctx.remote.pluginInventory.list()
    if (!result.ok) {
      throw new Error(`pluginInventory.list failed: ${result.error.code}: ${result.error.message}`)
    }
    return result.value
  }
  let revision = 0
  const inventoryRevision: PluginInventorySettingsTabInjected['hooks']['inventoryRevision'] = {
    getSnapshot: () => revision,
    subscribe: listener => {
      const changed = (): void => { revision++; listener() }
      const disposers = [
        ctx.remote.$on('plugin-manager/changed', changed),
        ctx.remote.$on('settings/document-updated', changed),
        ctx.modules.entries.state.subscribe(() => {
          if (!ctx.modules.entries.state.getSnapshot().syncing) changed()
        }),
        ctx.on('connection/reset', changed),
      ]
      return () => { for (const dispose of disposers) dispose() }
    },
  }
  // Resolved per call over ui-agent-preset's dictionaries, so a language
  // switch re-resolves shipped names; user-authored metadata passes through.
  const agentPresetCopy = ctx.locale.bind('settings.agentPreset')
  const presetName: PluginInventorySettingsTabInjected['presetName'] = preset =>
    presetDisplayText(preset, agentPresetCopy).name
  const injected = (): PluginInventorySettingsTabInjected => ({
    list, presetName,
    resolveText: text => ctx.locale.resolveText(text),
    hooks: { clientSync: ctx.modules.entries.state, inventoryRevision },
    retryClient: () => { void ctx.modules.entries.retry().catch((error: unknown) => { ctx.logger.error(error) }) },
  })

  ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register({
    name: 'settings.plugins.tab',
    id: 'all',
    order: 10,
    label: () => t('tab'),
    locale: NS,
    inject: injected,
  }, PluginInventorySettingsTab))
}
