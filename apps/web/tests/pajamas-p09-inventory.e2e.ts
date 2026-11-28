/** Built Web coverage for the lazy, read-only inventory in Settings. */
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold } from './scaffold.ts'
import { openSettings } from './support.ts'

const fixture = fileURLToPath(new URL('./fixtures/plugins/fixture-live-client/package.json', import.meta.url))

it('loads only on selection, retries the real read, and updates the open inventory', async () => {
  const scaffold = await launchWebScaffold({ extraInstallAnchors: [fixture] })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 390, height: 844 }, colorScheme: 'dark' })
  const endpoint = '**/api/pluginInventory/list'
  const arrived = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let reads = 0
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('/api/pluginInventory/list')) reads++
  })
  await page.route(endpoint, async route => {
    arrived.resolve()
    await release.promise
    await route.fulfill({ status: 503, body: 'Unavailable' })
  }, { times: 1 })
  try {
    await page.goto(scaffold.authenticatedUrl)
    await openSettings(page, 'en')
    const settings = page.getByRole('region', { name: 'Settings', exact: true })
    expect(reads).toBe(0)
    await settings.getByRole('button', { name: 'Built-in plugins', exact: true }).click()
    await arrived.promise
    await settings.getByText('Reading plugins…', { exact: true }).waitFor()
    release.resolve()
    await settings.getByRole('alert').filter({ hasText: 'Plugins are temporarily unavailable.' }).waitFor()
    await settings.getByRole('button', { name: 'Retry', exact: true }).click()
    const search = settings.getByRole('searchbox', { name: 'Search plugins' })
    await search.waitFor()
    await settings.locator('[data-plugin-scope="preset"]').waitFor()
    await settings.locator('[data-plugin-scope="global"]').waitFor()
    const evidence = process.env.ALAKAI_P09_CAPTURE_DIR
    if (evidence) await page.screenshot({ path: join(evidence, 'inventory-en-390-dark.png') })

    await search.fill('@fixture/live-client')
    const noMatches = settings.getByText('No matching plugins.', { exact: true })
    await noMatches.waitFor()
    const plugin = await scaffold.ctx.loader.create({ name: '@fixture/live-client' })
    const card = settings.locator('[data-plugin-module="@fixture/live-client"]').getByRole('button')
    await card.waitFor()
    expect(await search.inputValue()).toBe('@fixture/live-client')
    expect(await search.evaluate(node => node === document.activeElement)).toBe(true)
    await card.click()
    await settings.locator('[data-plugin-module="@fixture/live-client"]').getByText('@fixture/live-client', { exact: true }).waitFor()
    expect(await settings.getByRole('switch').count()).toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    scaffold.ctx.loader.remove(plugin)
    await noMatches.waitFor()
    expect(reads).toBeGreaterThanOrEqual(4)

    await scaffold.ctx.settings.update('locale', { preference: 'ru' })
    await scaffold.ctx.settings.update('ui-theme', { preference: 'light' })
    await page.setViewportSize({ width: 1440, height: 960 })
    const localizedSearch = page.getByRole('searchbox', { name: 'Поиск плагинов' })
    await localizedSearch.waitFor()
    expect(await localizedSearch.inputValue()).toBe('@fixture/live-client')
    await localizedSearch.fill('')
    await page.getByText('Глобальные плагины', { exact: true }).waitFor()
    await expect.poll(() => page.locator('body').getAttribute('data-ds-dark-theme')).toBeNull()
    if (evidence) await page.screenshot({ path: join(evidence, 'inventory-ru-1440-light.png') })
  } finally {
    release.resolve()
  }
}, 90_000)
