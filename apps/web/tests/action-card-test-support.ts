/** Isolated Web review scenes for recorded action cards and their real Host actions. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Locator, Page } from 'playwright'
import { expect } from 'vitest'
import { parseSeedFixture, renderSeedFixture, seedSession, type WebScaffold } from './scaffold.ts'
import { openSettings } from './support.ts'

/** The opt-in bundle and Web directory picker used by both card scenarios. */
export const actionCardWeb = {
  extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
  profile: { packages: [{ dir: fileURLToPath(new URL('../../../packages/experimental/personalized-recommendations', import.meta.url)), enabled: true }] },
}

/**
 * Open the first completed turn from a card recording in a registered Workspace.
 * @param scaffold - the isolated Host and profile.
 * @param page - the browser view.
 * @param fixture - the recording with the proposal and later decision.
 * @param id - the Session identity for this scene.
 * @param refusal - an optional failed result in the isolated copy of the recorded turn.
 * @returns the Session id.
 */
export async function openRecordedActionTurn(scaffold: WebScaffold, page: Page, fixture: string, id: string, refusal?: string) {
  const { headerLine, events } = parseSeedFixture(await readFile(fixture, 'utf8'))
  const firstEnd = events.findIndex(event => event.type === 'turn/end')
  expect(firstEnd).toBeGreaterThan(0)
  const turn = events.slice(0, firstEnd + 1).map(event => {
    if (refusal === undefined || event.type !== 'tool/result' || event.data.message.toolCallId !== 'call_plugin_card') return event
    return { ...event, data: { ...event.data, message: { ...event.data.message, isError: true,
      content: [{ type: 'text', text: refusal }] } } }
  })
  const sessionId = await seedSession(scaffold, renderSeedFixture(headerLine, turn), id, 'standard')
  const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'Action cards')
  await workspace.attachSession(sessionId)
  await page.addInitScript(workspaceId => {
    localStorage.setItem('alakai.workspace.current', JSON.stringify({ workspaceId }))
  }, workspace.id)
  const url = new URL(scaffold.authenticatedUrl)
  url.searchParams.set('session', sessionId)
  await page.goto(url.href, { waitUntil: 'load' })
  await page.locator('[data-turn-process="1"]').waitFor()
  return sessionId
}

/**
 * Save the built Web surface if an evidence directory is set.
 * @param page - the browser page.
 * @param name - evidence filename without its extension.
 */
export async function captureActionCard(page: Page, name: string): Promise<void> {
  const directory = process.env.ALAKAI_P12_CAPTURE_DIR
  if (directory !== undefined) await page.screenshot({ path: join(directory, name + '.png'), animations: 'disabled' })
}

/**
 * Set the actual application theme and confirm its resolved palette.
 * @param page - the owning browser page.
 * @param locale - current UI language.
 * @param theme - theme preference.
 * @param palette - browser preference used by system mode.
 */
export async function setActionCardTheme(page: Page, locale: 'en' | 'ru', theme: 'light' | 'dark' | 'system', palette: 'light' | 'dark' = 'light'): Promise<void> {
  const copy = {
    en: { settings: 'Settings', back: 'Back to chat', light: 'Light', dark: 'Dark', system: 'System' },
    ru: { settings: 'Настройки', back: 'Вернуться в чат', light: 'Светлая', dark: 'Тёмная', system: 'Система' },
  }[locale]
  await page.emulateMedia({ colorScheme: palette })
  await openSettings(page, locale)
  const settings = page.getByRole('region', { name: copy.settings, exact: true })
  const button = settings.getByRole('button', { name: copy[theme], exact: true })
  await button.press('Enter')
  await expect.poll(() => button.getAttribute('aria-pressed')).toBe('true')
  await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme')))
    .toBe((theme === 'system' ? palette : theme) === 'dark')
  await settings.getByRole('button', { name: copy.back, exact: true }).click()
  await settings.waitFor({ state: 'hidden' })
}

/**
 * Check the full card and page fit the viewport.
 * @param card - the card whose actions and text must fit.
 */
export async function expectCardFits(card: Locator): Promise<void> {
  await expect.poll(() => card.evaluate(element => element.scrollWidth <= element.clientWidth
    && document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
}
