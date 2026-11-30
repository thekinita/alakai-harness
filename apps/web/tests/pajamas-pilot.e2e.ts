/** Pajamas assets and theme composition through a mounted Web application. */
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { chromium, type Browser } from 'playwright'
import { expect, it } from 'vitest'
import { launchWebScaffold } from './scaffold.ts'
import { openSettings } from './support.ts'

it('loads the pilot under a mounted dark Web host', async () => {
  const scaffold = await launchWebScaffold({
    publicMount: { prefix: '/tools/alakai/' },
    extraOverlayPath: fileURLToPath(new URL('./pajamas-pilot.overlay.yml', import.meta.url)),
  })
  let browser: Browser | undefined
  try {
    browser = await chromium.launch()
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US', colorScheme: 'dark' })
    const requests: string[] = []
    page.on('request', (request) => { requests.push(request.url()) })
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]')
    await openSettings(page, 'en')
    await page.getByRole('region', { name: 'Settings', exact: true }).getByRole('button', { name: 'General', exact: true }).click()
    const scene = page.locator('section[data-pajamas-pilot]')
    await scene.scrollIntoViewIfNeeded()
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => document.baseURI)).toBe(scaffold.baseUrl)
    expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(true)
    for (const asset of ['GitLabSans.woff2', 'GitLabMono.woff2', 'search.svg']) {
      const url = new URL(`pajamas-pilot/${asset}`, scaffold.baseUrl).href
      expect(requests).toContain(url)
      const response = await page.evaluate(async (assetUrl) => {
        const reply = await fetch(assetUrl)
        return { status: reply.status, contentType: reply.headers.get('content-type') }
      }, url)
      expect(response.status).toBe(200)
      expect(response.contentType).toMatch(asset.endsWith('.svg') ? /image\/svg\+xml/ : /font\/woff2/)
    }
    expect(requests.filter(url => !url.startsWith(scaffold.baseUrl))).toEqual([])
    expect(await page.evaluate(() => [...document.fonts].filter(face => /GitLab/.test(face.family)).map(face => face.status))).toEqual(['loaded', 'loaded'])
    const capture = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
    if (capture !== undefined) await page.screenshot({ path: join(capture, 'dark-host-light-pilot.png') })
    await scene.getByRole('button', { name: 'Show dark', exact: true }).click()
    await expect.poll(() => scene.getAttribute('data-pajamas-mode')).toBe('dark')
    if (capture !== undefined) await page.screenshot({ path: join(capture, 'dark-host-dark-pilot.png') })
    await page.setViewportSize({ width: 390, height: 844 })
    await scene.scrollIntoViewIfNeeded()
    const field = scene.getByRole('searchbox', { name: 'Name', exact: true })
    await field.focus()
    expect(await field.evaluate(element => element === document.activeElement)).toBe(true)
    expect(await field.evaluate((element: HTMLInputElement) => element.validity.valueMissing)).toBe(true)
    await field.fill('Alakaʻi')
    await scene.getByRole('button', { name: 'Submit', exact: true }).click()
    await expect.poll(() => scene.getByRole('status').textContent()).toBe('Submitted')
    await scene.getByRole('button', { name: 'Reset', exact: true }).click()
    expect(await field.inputValue()).toBe('')
    await expect.poll(() => scene.getByRole('status').textContent()).toBe('')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    await scene.scrollIntoViewIfNeeded()
    if (capture !== undefined) await page.screenshot({ path: join(capture, 'dark-host-narrow-pilot.png') })
  } finally {
    try { await browser?.close() }
    finally { await scaffold.close() }
  }
}, 180_000)
