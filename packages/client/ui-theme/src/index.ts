/** Host registration for the browser theme preference and pre-plugin palette. */
import type {} from '@alakai-harness/alakai-settings'

import type { Volatile } from '@deepseek-ai/cordis'
import type { ThemePreference } from './theme-settings.ts'
import z from '@deepseek-ai/schemastery'
import { readFile } from 'node:fs/promises'

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@alakai-harness/alakai-host-webserver'
import { bootThemeInjections } from './boot-theme.ts'
import { DEFAULT_PREFERENCE, FONT_SIZE_SPECS, fontSizeSchema, THEME_PREFERENCES } from './theme-settings.ts'

export {
  DEFAULT_FONT_SIZE, DEFAULT_PREFERENCE, FONT_SIZE_FIELD, FONT_SIZE_MAX, FONT_SIZE_MIN,
  THEME_PREFERENCE_FIELD, THEME_PREFERENCES, THEME_SETTINGS_NAMESPACE,
  type ThemePreference, type ThemeSettings,
} from './theme-settings.ts'

/** Runtime preferences projected to the browser. */
export interface Config {
  /** Enable the local Pajamas integration scene and its asset route. */
  pajamasPilot: boolean
  /** Browser palette preference. */
  preference: Volatile<ThemePreference>
  /** Browser font size in pixels. */
  fontSize: Volatile<number>
  /** Code-block font size in pixels. */
  codeFontSize: Volatile<number>
  /** Sidebar terminal font size in pixels. */
  terminalFontSize: Volatile<number>
  /** Interface and body text font list; `''` keeps the built-in stack. */
  textFontFamily: Volatile<string>
  /** Code font list; `''` keeps the built-in stack. */
  codeFontFamily: Volatile<string>
  /** Sidebar terminal font list; `''` keeps the built-in stack. */
  terminalFontFamily: Volatile<string>
}

/** Live theme and typography preferences. */
export const Config = z.object({
  pajamasPilot: z.boolean().default(false),
  preference: z.union([...THEME_PREFERENCES]).default(DEFAULT_PREFERENCE).volatile(),
  fontSize: fontSizeSchema(FONT_SIZE_SPECS.text).volatile(),
  codeFontSize: fontSizeSchema(FONT_SIZE_SPECS.code).volatile(),
  terminalFontSize: fontSizeSchema(FONT_SIZE_SPECS.terminal).volatile(),
  textFontFamily: z.string().default('').volatile(),
  codeFontFamily: z.string().default('').volatile(),
  terminalFontFamily: z.string().default('').volatile(),
})

/** Supply the current palette before browser plugins start.
 * @param ctx Host plugin context.
 * @param config Validated live theme preferences.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)) })
  if (config.pajamasPilot) {
    ctx.inject(['webServer'], (child) => {
      child.effect(() => child.webServer.register({
        kind: 'exact', path: '/pajamas-pilot/GitLabSans.woff2',
        resource: async () => new Response(new Uint8Array(await readFile(new URL('./pajamas-pilot/GitLabSans.woff2', import.meta.url))), { headers: { 'Content-Type': 'font/woff2' } }),
      }), 'ui-theme: pilot sans')
      child.effect(() => child.webServer.register({
        kind: 'exact', path: '/pajamas-pilot/GitLabMono.woff2',
        resource: async () => new Response(new Uint8Array(await readFile(new URL('./pajamas-pilot/GitLabMono.woff2', import.meta.url))), { headers: { 'Content-Type': 'font/woff2' } }),
      }), 'ui-theme: pilot mono')
      child.effect(() => child.webServer.register({
        kind: 'exact', path: '/pajamas-pilot/search.svg',
        resource: async () => new Response(new Uint8Array(await readFile(new URL('./pajamas-pilot/search.svg', import.meta.url))), { headers: { 'Content-Type': 'image/svg+xml' } }),
      }), 'ui-theme: pilot icon')
    })
    ctx.on('webserver/index-inject', (table) => {
      table.push({ kind: 'script', placement: 'body', text: "document.documentElement.dataset.pajamasPilot = 'enabled'" })
    })
  }
  ctx.on('webserver/index-inject', (table) => {
    table.push(...bootThemeInjections(config.preference.get(), {
      text: config.fontSize.get(),
      code: config.codeFontSize.get(),
      terminal: config.terminalFontSize.get(),
    }, {
      text: config.textFontFamily.get(),
      code: config.codeFontFamily.get(),
      terminal: config.terminalFontFamily.get(),
    }))
  }, { prepend: true })
}
