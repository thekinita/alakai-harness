/** Keyless Browser-tab coverage through the shipped Web composition. */
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import type {} from '@alakai-harness/alakai-agent'
import {
  assertFixtureInventory,
  compareOrRefreshGolden,
  launchWebScaffold,
  watchConsole,
  webSnapshotMode,
  type WebScaffold,
} from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, saveFailureShot } from './support.ts'

const FIXTURE = fileURLToPath(new URL('../../../snapshots/web/lifecycle-chrome/session.v3.jsonl', import.meta.url))
const SNAPSHOT_DIR = fileURLToPath(new URL('../../../snapshots/web/sidebar-browser', import.meta.url))
const EXPECTED = join(SNAPSHOT_DIR, 'browser.expected.md')
const MODE = webSnapshotMode()
const PROMPT = 'Reply with the single word LIGHTHOUSE and stop.'

describe.skipIf(MODE === 'record')('web e2e: Sidebar Browser', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  async function capture(name: string): Promise<void> {
    const directory = process.env.ALAKAI_P08_CAPTURE_DIR
    if (directory === undefined) return
    await mkdir(directory, { recursive: true })
    await page.screenshot({ path: join(directory, `browser-${name}.png`), animations: 'disabled' })
  }

  beforeAll(async () => {
    scaffold = await launchWebScaffold({
      replayFixture: FIXTURE,
      compareReplaySession: false,
      extraOverlayPath: fileURLToPath(new URL('./sidebar-browser.overlay.yml', import.meta.url)),
    })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    await page.route('https://browser.test/**', async (route) => {
      const name = new URL(route.request().url()).pathname.slice(1) || 'one'
      await route.fulfill({
        contentType: 'text/html',
        body: `<h1>${name}</h1><a href="/inside">Inside navigation</a><p style="color: rgb(20, 30, 40)">isolated HTTPS fixture</p>`,
      })
    })
    await page.route('http://127.0.0.1:3080/**', async route => route.fulfill({
      contentType: 'text/html',
      body: '<h1>loopback</h1>',
    }))
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
  })

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('navigates sandboxed HTTP(S) with application-known history', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-sidebar-browser'))
    const settled = scaffold.whenTurnSettled()
    const composer = page.locator('[data-composer-input]').first()
    await composer.fill(PROMPT)
    await composer.press('Enter')
    await settled
    await page.getByText('LIGHTHOUSE', { exact: true }).waitFor({ timeout: 15_000 })
    const column = page.locator('[data-rightbar-col]')
    await page.locator('[data-sidebar-right-expand]').click()
    await column.locator('[data-sidebar-right-guide-entry="browser"]').click()
    const input = column.getByRole('textbox', { name: 'Enter an HTTP(S) address' })
    await column.getByText('Enter an HTTP(S) address to start browsing', { exact: true }).waitFor()
    await capture('empty-en-wide-light')
    const firstNavigation = Promise.withResolvers<undefined>()
    await page.route('https://browser.test/one', async (route) => {
      await firstNavigation.promise
      await route.fallback()
    }, { times: 1 })
    try {
      await input.fill('https://browser.test/one')
      await input.press('Enter')
      await column.getByRole('status', { name: 'Opening…', exact: true }).waitFor()
      await capture('loading-en-wide-light')
    } finally {
      firstNavigation.resolve(undefined)
    }
    const frame = column.locator('[data-sidebar-browser-frame]')
    await frame.waitFor({ state: 'visible' })
    const embedded = page.frameLocator('[data-sidebar-browser-frame]')
    await embedded.getByRole('heading', { name: 'one' }).waitFor()
    const externalAppearance = () => embedded.getByText('isolated HTTPS fixture', { exact: true }).evaluate(node => ({
      color: getComputedStyle(node).color,
      hasPajamasTokens: getComputedStyle(node).getPropertyValue('--gl-text-color-default') !== '',
    }))
    expect(await externalAppearance()).toEqual({ color: 'rgb(20, 30, 40)', hasPajamasTokens: false })
    await capture('loaded-en-wide-light')
    expect(await frame.getAttribute('allow')).toBeNull()
    await column.getByRole('button', { name: 'Disable sandbox restrictions' }).click()
    await expect.poll(() => frame.getAttribute('sandbox')).toBeNull()
    await column.getByText('Sandbox restrictions are disabled; the page can navigate the top-level app and use downloads, modal dialogs, and input locks.', { exact: true }).waitFor()
    await column.getByRole('button', { name: 'Restore sandbox restrictions' }).click()
    await expect.poll(() => frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox')
    await page.frameLocator('[data-sidebar-browser-frame]').getByRole('link', { name: 'Inside navigation' }).click()
    await page.frameLocator('[data-sidebar-browser-frame]').getByRole('heading', { name: 'inside' }).waitFor()
    await column.getByText('URL changed', { exact: true }).waitFor()
    expect(await column.getByRole('button', { name: 'Back', exact: true }).isDisabled()).toBe(true)
    expect(await column.getByRole('button', { name: 'Forward', exact: true }).isDisabled()).toBe(true)
    expect(await column.getByRole('button', { name: 'Open in system browser', exact: true }).isDisabled()).toBe(true)
    await column.getByRole('button', { name: 'Reload' }).press('Enter')
    await page.frameLocator('[data-sidebar-browser-frame]').getByRole('heading', { name: 'one' }).waitFor()

    const primary = await page.evaluate(() => /Mac/.test(navigator.platform)) ? 'Meta' : 'Control'
    await page.keyboard.press(`${primary}+/`)
    const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts', exact: true })
    await shortcuts.getByRole('button', { name: 'Edit shortcut for Refresh current page', exact: true }).click()
    const recorder = shortcuts.getByRole('group', { name: 'Refresh current page', exact: true })
    await recorder.waitFor()
    await page.keyboard.press(`${primary}+Shift+,`)
    await recorder.waitFor({ state: 'hidden' })
    await page.keyboard.press('Escape')
    await shortcuts.waitFor({ state: 'detached' })
    await frame.dispatchEvent('error')
    const loadFailure = column.getByText('The page could not load; reload or open it in the system browser.', { exact: true })
    await loadFailure.waitFor()
    await Promise.all([
      page.waitForRequest('https://browser.test/one'),
      input.press(`${primary}+Shift+,`),
    ])
    await loadFailure.waitFor({ state: 'hidden' })
    await embedded.getByRole('heading', { name: 'one' }).waitFor()

    await input.fill('https://browser.test/two')
    await input.press('Enter')
    await page.frameLocator('[data-sidebar-browser-frame]').getByRole('heading', { name: 'two' }).waitFor()
    await column.getByRole('button', { name: 'Back', exact: true }).click()
    await page.frameLocator('[data-sidebar-browser-frame]').getByRole('heading', { name: 'one' }).waitFor()
    await column.getByRole('button', { name: 'Forward', exact: true }).click()
    await page.frameLocator('[data-sidebar-browser-frame]').getByRole('heading', { name: 'two' }).waitFor()

    const unavailable = 'https://browser.test/unavailable'
    await page.route(unavailable, async route => route.fulfill({
      status: 503,
      contentType: 'text/html',
      body: '<h1>Service unavailable</h1>',
    }), { times: 1 })
    await input.fill(unavailable)
    const [response] = await Promise.all([page.waitForResponse(unavailable), input.press('Enter')])
    expect(response.status()).toBe(503)
    await embedded.getByRole('heading', { name: 'Service unavailable' }).waitFor()

    await input.fill('http://127.0.0.1:3080/preview')
    await input.press('Enter')
    await page.frameLocator('[data-sidebar-browser-frame]').getByRole('heading', { name: 'loopback' }).waitFor()
    expect(await frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox')

    await input.fill('file:///work/index.html')
    await input.press('Enter')
    const blocked = await column.getByRole('alert').innerText()
    expect(blocked).toBe('Only HTTP and HTTPS addresses are supported; use Document Preview for local files.')

    await scaffold.ctx.settings.update('locale', { preference: 'ru' })
    await scaffold.ctx.settings.update('ui-theme', { preference: 'dark' })
    await expect.poll(() => page.locator('html').getAttribute('lang')).toBe('ru')
    await expect.poll(() => page.locator('body').getAttribute('data-ds-dark-theme')).toBe('')
    const address = column.getByRole('textbox', { name: 'Введите адрес HTTP(S)' })
    await address.focus()
    const draft = await address.inputValue()
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await address.evaluate(node => node === document.activeElement)).toBe(true)
    expect(await address.inputValue()).toBe(draft)
    expect(await address.evaluate((node) => {
      const bounds = node.getBoundingClientRect()
      return bounds.width > 0 && bounds.left >= 0 && bounds.right <= window.innerWidth
    })).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    await capture('invalid-ru-narrow-dark')
    await address.fill('https://browser.test/two')
    await address.press('Enter')
    await embedded.getByRole('heading', { name: 'two' }).waitFor()
    expect(await externalAppearance()).toEqual({ color: 'rgb(20, 30, 40)', hasPajamasTokens: false })
    await capture('loaded-ru-narrow-dark')

    await page.setViewportSize({ width: 1680, height: 844 })
    const panel = column.locator('[data-sidebar-right-panel]')
    const fullscreen = panel.locator('[data-sidebar-right-mode="fullscreen"]')
    if (await fullscreen.isVisible()) await fullscreen.click()
    await panel.locator('[data-dockkit-split-button]').click()
    const browserPane = panel.locator('[data-dockkit-pane]').filter({
      has: page.getByRole('textbox', { name: 'Введите адрес HTTP(S)' }),
    })
    const divider = panel.locator('[data-dockkit-divider]')
    const seam = await divider.evaluate((node) => {
      const { x, y, height } = node.getBoundingClientRect()
      return { x, y: y + height / 2 }
    })
    const edge = await browserPane.getAttribute('data-dockkit-column') === '0' ? 2 : 1678
    await page.mouse.move(seam.x, seam.y)
    await page.mouse.down()
    await page.mouse.move(edge, seam.y, { steps: 4 })
    await page.mouse.up()
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(() => browserPane.evaluate(node => node.clientWidth)).toBeLessThan(120)
    expect(await address.evaluate((node) => {
      const pane = node.closest('[data-dockkit-pane]')!.getBoundingClientRect()
      const form = node.closest('form')!
      return [...form.querySelectorAll('button, input')].every((control) => {
        const bounds = control.getBoundingClientRect()
        return bounds.width > 0 && bounds.left >= pane.left && bounds.right <= pane.right
      })
    })).toBe(true)
    await capture('split-ru-narrow-dark')

    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
    await mkdir(SNAPSHOT_DIR, { recursive: true })
    await compareOrRefreshGolden(EXPECTED, [
      '# Sidebar Browser', '',
      '- HTTPS sandbox: allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox',
      '- Permissions Policy: browser defaults',
      '- Sandbox toggle: per-tab and temporary',
      '- Unknown navigation: marker shown; Back, Forward, and external-open disabled',
      '- HTTPS history: one -> two -> one -> two',
      '- Loopback HTTP: loaded under the default sandbox',
      `- Invalid protocol: ${blocked}`,
      '- Empty and pending navigation: in-panel guidance',
      '- Iframe error event: feedback clears after the bound page refresh shortcut',
      '- Unavailable HTTPS page: the server’s 503 response remains in the embedded site',
      '- 390px Russian dark theme: address retains focus and draft with no horizontal page overflow',
      '- Resized split pane: address and actions remain inside the pane',
      '- Embedded site: original text color and no Pajamas tokens in both themes',
    ].join('\n'), MODE)
    await assertFixtureInventory(SNAPSHOT_DIR, ['browser.expected.md'])
  })
})
