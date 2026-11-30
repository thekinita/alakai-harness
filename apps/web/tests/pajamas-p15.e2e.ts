/** Rendered Pajamas Web acceptance across theme, locale, input and viewport. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold, seedSession } from './scaffold.ts'
import { seedNewSessionShortcut } from './support.ts'

const recording = new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url)
const captureDirectory = process.env.ALAKAI_P15_CAPTURE_DIR
const headingSelector = '[data-phase="hero"] h1[lang="haw"]'
const inputSelector = '[data-composer-input]'

async function screenshot(page: Page, name: string) {
  if (captureDirectory !== undefined) {
    await page.screenshot({ path: join(captureDirectory, name + '.png'), animations: 'disabled' })
  }
}

async function inspectScene(page: Page) {
  return page.evaluate(({ headingSelector, inputSelector }) => {
    const heading = document.querySelector<HTMLHeadingElement>(headingSelector)!
    const composer = document.querySelector<HTMLElement>(inputSelector)!
    const placeholder = document.querySelector('[data-composer-placeholder]')!
    const action = document.querySelector<HTMLElement>('[data-action-screen]')!
    const canvas = document.querySelector<HTMLElement>('[data-home-whale]')!
    const shell = action.parentElement!
    const backdrop = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const srgb = (color: string) => {
      backdrop.clearRect(0, 0, 1, 1)
      backdrop.fillStyle = color
      backdrop.fillRect(0, 0, 1, 1)
      return [...backdrop.getImageData(0, 0, 1, 1).data]
    }
    const blend = (above: number[], below: number[]) => {
      const alpha = above[3]! / 255
      return below.slice(0, 3).map((channel, index) => above[index]! * alpha + channel * (1 - alpha))
    }
    const surface = blend(srgb(getComputedStyle(action).backgroundColor), srgb(getComputedStyle(shell).backgroundColor))
    const luminance = (color: number[]) => color.slice(0, 3).map((value) => {
      const unit = value / 255
      return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4
    }).reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index]!, 0)
    const sample = (element: Element) => {
      const style = getComputedStyle(element)
      let background = surface
      const layers: Element[] = []
      for (let node: Element | null = element; node !== null && node !== shell; node = node.parentElement) {
        layers.unshift(node)
      }
      for (const layer of layers) background = blend(srgb(getComputedStyle(layer).backgroundColor), background)
      const foreground = blend(srgb(style.color), background)
      const text = luminance(foreground)
      const fill = luminance(background)
      return {
        foreground, background, cssColor: style.color, fontSize: style.fontSize,
        ratio: Number(((Math.max(text, fill) + 0.05) / (Math.min(text, fill) + 0.05)).toFixed(2)),
      }
    }
    const bounds = action.getBoundingClientRect()
    const actionStyle = getComputedStyle(action)
    return {
      locale: document.documentElement.lang,
      dark: document.body.hasAttribute('data-ds-dark-theme'),
      heading: heading.innerText,
      headingLines: Math.round(heading.getBoundingClientRect().height / parseFloat(getComputedStyle(heading).lineHeight)),
      phraseToInputGap: Math.round(composer.getBoundingClientRect().top - heading.getBoundingClientRect().bottom),
      shell: {
        width: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        top: bounds.top,
        rightGap: window.innerWidth - bounds.right,
        bottomGap: window.innerHeight - bounds.bottom,
        radii: actionStyle.borderRadius,
        fill: actionStyle.backgroundColor,
        underlay: getComputedStyle(shell).backgroundColor,
        composited: surface,
      },
      headingInk: sample(heading),
      composerInk: sample(composer),
      placeholderInk: sample(placeholder),
      canvas: { pointer: getComputedStyle(canvas).pointerEvents, layer: getComputedStyle(canvas).zIndex, hidden: canvas.getAttribute('aria-hidden') },
    }
  }, { headingSelector, inputSelector })
}

it('renders all Web locale, theme and width combinations with contained action surfaces', async () => {
  const scaffold = await launchWebScaffold({})
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'P15 synthetic workspace')
  const measurements = []
  const violations: string[] = []

  for (const preference of ['light', 'dark', 'system'] as const) {
    await scaffold.ctx.settings.mutate('ui-theme', [{ op: 'set', path: ['preference'], value: preference }])
    for (const systemScheme of preference === 'system' ? ['light', 'dark'] as const : [preference === 'light' ? 'dark' : 'light'] as const) {
      for (const locale of ['en-US', 'ru-RU']) {
        for (const width of [1440, 390]) {
          const mobile = width === 390
          const context = await browser.newContext({
            viewport: { width, height: mobile ? 844 : 900 }, locale,
            colorScheme: systemScheme, hasTouch: mobile, isMobile: mobile,
          })
          try {
            const page = await context.newPage()
            const id = [locale, width, preference, systemScheme].join('-')
            await page.addInitScript((workspaceId) => {
              localStorage.setItem('alakai.workspace.current.v1', JSON.stringify({ workspaceId }))
            }, workspace.id)
            await page.goto(scaffold.authenticatedUrl)
            await page.locator(headingSelector).waitFor()
            await page.locator(inputSelector).waitFor()
            await page.evaluate(() => document.fonts.ready.then(() => undefined))
            const scene = await inspectScene(page)
            expect(scene.locale.toLowerCase()).toMatch(new RegExp('^' + locale.slice(0, 2).toLowerCase()))
            expect(scene.dark).toBe((preference === 'system' ? systemScheme : preference) === 'dark')
            expect(scene.heading).not.toMatch(/Harness|Preview/)
            expect(scene.phraseToInputGap).toBeGreaterThan(0)
            expect(scene.shell).toMatchObject({ width, scrollWidth: width, rightGap: 0, bottomGap: 0, radii: '16px 0px 0px' })
            expect(scene.canvas).toEqual({ pointer: 'none', layer: '-1', hidden: 'true' })
            const cdp = await context.newCDPSession(page)
            await cdp.send('DOM.enable')
            await cdp.send('CSS.enable')
            const { root } = await cdp.send('DOM.getDocument')
            const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: headingSelector })
            const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
            expect(fonts.some(font => font.familyName === 'GitLab Sans' && font.glyphCount > 0)).toBe(true)
            expect(scene.headingInk.ratio).toBeGreaterThanOrEqual(4.5)
            expect(scene.composerInk.ratio).toBeGreaterThanOrEqual(4.5)
            if (scene.placeholderInk.ratio < 4.5) violations.push(`${id}: ${scene.placeholderInk.ratio}`)
            measurements.push({ id, ...scene, fonts })
            await screenshot(page, 'scene-' + id)
          } finally {
            await context.close()
          }
        }
      }
    }
  }
  if (captureDirectory !== undefined) {
    await writeFile(join(captureDirectory, 'scene-measurements.json'), JSON.stringify(measurements, null, 2) + '\n')
  }
  expect(violations, 'WCAG 4.5:1 composer placeholder contrast').toEqual([])
}, 180_000)

it('keeps the initial draft, keyboard and touch usable at 320 CSS px', async () => {
  const scaffold = await launchWebScaffold({})
  onTestFinished(() => scaffold.close())
  const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'P15 synthetic workspace')
  const sessionId = await seedSession(scaffold, await readFile(recording, 'utf8'), 'p15-review-chat')
  await workspace.attachSession(sessionId)
  await scaffold.ctx.sessionController.rename({ sessionId, title: 'P15 synthetic history' })
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: 320, height: 800 }, locale: 'en-US', colorScheme: 'dark',
    hasTouch: true, isMobile: true, reducedMotion: 'reduce',
  })
  await seedNewSessionShortcut(page)
  await page.addInitScript((workspaceId) => {
    localStorage.setItem('alakai.workspace.current.v1', JSON.stringify({ workspaceId }))
  }, workspace.id)
  await page.goto(scaffold.authenticatedUrl)
  const heading = page.locator(headingSelector)
  await heading.waitFor()
  expect((await scaffold.ctx.sessionPersistence.list()).map(row => row.header.id)).toEqual([sessionId])
  for (let index = 0; index < 2; index++) {
    const previousPhrase = await heading.textContent()
    await page.keyboard.press('ControlOrMeta+Shift+Period')
    await expect.poll(() => heading.textContent()).not.toBe(previousPhrase)
  }
  expect(await heading.textContent()).toBe('Pehea au e kōkua ai iā ʻoe i kēia lā?')
  const longScene = await inspectScene(page)
  expect(longScene.headingLines).toBeGreaterThan(1)
  expect(longScene.phraseToInputGap).toBeGreaterThan(0)
  await screenshot(page, 'long-phrase-en-320-dark')
  expect((await scaffold.ctx.sessionPersistence.list()).map(row => row.header.id)).toEqual([sessionId])
  const input = page.locator(inputSelector + '[contenteditable="true"]')
  const search = page.locator('[data-search-root]').getByRole('button', { name: 'Search', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Search', exact: true })
  await search.tap()
  await dialog.getByRole('combobox').waitFor()
  const searchBounds = (await dialog.boundingBox())!
  expect(searchBounds.x).toBeGreaterThanOrEqual(0)
  expect(searchBounds.x + searchBounds.width).toBeLessThanOrEqual(320)
  await screenshot(page, 'search-en-320-dark')
  await page.keyboard.press('Escape')
  await expect.poll(() => search.evaluate(element => element === document.activeElement)).toBe(true)

  const avatar = page.getByRole('button', { name: 'Account menu', exact: true })
  await avatar.press('Enter')
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).waitFor()
  await screenshot(page, 'avatar-en-320-dark')
  await page.keyboard.press('Escape')
  await expect.poll(() => avatar.evaluate(element => element === document.activeElement)).toBe(true)

  await page.getByRole('button', { name: 'Start a draft', exact: true }).tap()
  await input.tap()
  await input.fill('Synthetic draft at 320 CSS pixels')
  await expect.poll(() => input.innerText()).toBe('Synthetic draft at 320 CSS pixels')
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await screenshot(page, 'draft-en-320-dark')
})

it('reflows the Web composer at native Chromium tab zoom of 200% and 400%', async () => {
  const scaffold = await launchWebScaffold({})
  onTestFinished(() => scaffold.close())
  const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'P15 zoom workspace')
  const root = await mkdtemp(join(tmpdir(), 'alakai-p15-zoom-'))
  try {
    const extension = join(root, 'zoom-extension')
    await mkdir(extension)
    // Chromium tab zoom applies to CSS layout. Device scale and pinch zoom alone do not.
    await writeFile(join(extension, 'manifest.json'), JSON.stringify({
      manifest_version: 3, name: 'Alakaʻi tab zoom test', version: '1.0',
      permissions: ['tabs'], background: { service_worker: 'worker.js' },
    }))
    await writeFile(join(extension, 'worker.js'), 'chrome.runtime.onInstalled.addListener(() => {})\n')
    const context = await chromium.launchPersistentContext(join(root, 'browser'), {
      channel: 'chromium', viewport: null,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--window-size=1280,1000', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    })
    try {
      const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
      await context.addInitScript((workspaceId) => {
        localStorage.setItem('alakai.workspace.current.v1', JSON.stringify({ workspaceId }))
      }, workspace.id)
      const page = context.pages()[0] ?? await context.newPage()
      await page.goto(scaffold.authenticatedUrl)
      await page.locator(headingSelector).waitFor()
      const initialWidth = await page.evaluate(() => innerWidth)
      const measurements = []
      for (const factor of [2, 4]) {
        const verified = await worker.evaluate(async (requested) => {
          const { tabs } = (globalThis as typeof globalThis & { chrome: { tabs: {
            query(filter: { active: boolean; currentWindow: boolean }): Promise<{ id: number }[]>
            setZoom(id: number, factor: number): Promise<void>
            getZoom(id: number): Promise<number>
          } } }).chrome
          const [active] = await tabs.query({ active: true, currentWindow: true })
          await tabs.setZoom(active!.id, requested)
          return tabs.getZoom(active!.id)
        }, factor)
        expect(verified).toBe(factor)
        await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBe(factor)
        const bounds = await page.evaluate(() => ({
          innerWidth, width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
        }))
        expect(Math.abs(bounds.innerWidth - initialWidth / factor)).toBeLessThan(2)
        expect(bounds.scroll).toBe(bounds.width)
        await page.locator(inputSelector).first().waitFor()
        const search = page.locator('[data-search-root]').getByRole('button', { name: 'Search', exact: true })
        await search.click()
        const dialog = page.getByRole('dialog', { name: 'Search', exact: true })
        const query = dialog.getByRole('combobox')
        await query.waitFor()
        const dialogBounds = (await dialog.boundingBox())!
        expect(dialogBounds.x).toBeGreaterThanOrEqual(0)
        expect(dialogBounds.x + dialogBounds.width).toBeLessThanOrEqual(bounds.innerWidth)
        await screenshot(page, `search-en-zoom-${factor * 100}`)
        await query.press('Escape')
        await expect.poll(() => search.evaluate(element => element === document.activeElement)).toBe(true)
        measurements.push({ zoom: verified, ...bounds })
      }
      if (captureDirectory !== undefined) {
        await writeFile(join(captureDirectory, 'zoom-measurements.json'), JSON.stringify(measurements, null, 2) + '\n')
      }
    } finally {
      await context.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
