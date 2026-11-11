/** Removed shipped locales fall back without rewriting the saved language preference. */
import { chromium, type Browser } from 'playwright'
import { expect, it, onTestFailed, onTestFinished } from 'vitest'
import type {} from '@alakai-harness/alakai-settings'
import { launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { experimentalBundleDescription, openSettings, saveFailureShot } from './support.ts'

it.each(['zh-CN', 'ja-JP', 'es-MX', 'fr-CA', 'de-DE', 'pt-BR'])(
  'uses English plugin metadata when browser language %s is not shipped', async (language) => {
    const resources: { scaffold?: WebScaffold; browser?: Browser } = {}
    onTestFinished(async () => {
      try { await resources.browser?.close() } finally { await resources.scaffold?.close() }
    })
    const scaffold = await launchWebScaffold()
    resources.scaffold = scaffold
    const executablePath = process.env.ALAKAI_PLAYWRIGHT_EXECUTABLE_PATH
    const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
    resources.browser = browser
    const page = await browser.newPage({ locale: language, viewport: { width: 1440, height: 960 } })
    const tripwire = watchConsole(page)
    onTestFailed(() => saveFailureShot(page, `removed-locale-${language}`))
    await page.goto(scaffold.authenticatedUrl)
    await expect.poll(() => page.locator('html').getAttribute('lang')).toBe('en')
    await page.getByRole('button', { name: 'Plugins', exact: true }).click()
    const card = page.locator('[data-plugin-package="@alakai-harness/alakai-experimental-auto-review"]')
    await card.getByText(experimentalBundleDescription('auto-review', 'en'), { exact: true }).waitFor()
    expect(scaffold.ctx.settings.describe().find(row => row.ns === 'locale')?.value).toEqual({})
    expect(tripwire.warnings).toEqual([])
    expect(tripwire.pageErrors).toEqual([])
  },
)

it('resolves an unavailable saved language against the browser without overwriting it', async () => {
  const resources: { scaffold?: WebScaffold; browser?: Browser } = {}
  onTestFinished(async () => {
    try { await resources.browser?.close() } finally { await resources.scaffold?.close() }
  })
  const scaffold = await launchWebScaffold()
  resources.scaffold = scaffold
  await scaffold.ctx.settings.update('locale', { preference: 'ja' })
  const executablePath = process.env.ALAKAI_PLAYWRIGHT_EXECUTABLE_PATH
  const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
  resources.browser = browser
  const page = await browser.newPage({ locale: 'ru-RU', viewport: { width: 1440, height: 960 } })
  const tripwire = watchConsole(page)
  onTestFailed(() => saveFailureShot(page, 'removed-locale-saved-preference'))
  await page.goto(scaffold.authenticatedUrl)
  await expect.poll(() => page.locator('html').getAttribute('lang')).toBe('ru')
  await openSettings(page, 'ru')
  const dialog = page.getByRole('dialog', { name: 'Настройки', exact: true })
  await dialog.getByRole('button', { name: 'Русский', exact: true }).waitFor()
  expect(scaffold.ctx.settings.describe().find(row => row.ns === 'locale')?.value).toEqual({ preference: 'ja' })
  expect(tripwire.warnings).toEqual([])
  expect(tripwire.pageErrors).toEqual([])
})
