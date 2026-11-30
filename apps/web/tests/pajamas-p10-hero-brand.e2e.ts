/** The built default Web Hero paints its decorative whale only on eligible clicks. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Locator, type Page } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold, seedSession } from './scaffold.ts'

const picker = fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url))
const recording = new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url)

async function capture(page: Page, name: string): Promise<void> {
  const directory = process.env.ALAKAI_P10_CAPTURE_DIR
  if (directory === undefined) return
  // Capture the breach after its fade-in. Canvas paints continue independently of CSS animation settings.
  await page.evaluate(() => new Promise<void>((resolve) => { window.setTimeout(resolve, 1800) }))
  await page.screenshot({ path: join(directory, name), animations: 'disabled' })
}

async function painted(canvas: Locator): Promise<boolean> {
  return (await visiblePixels(canvas)) > 0
}

async function visiblePixels(canvas: Locator): Promise<number> {
  return canvas.evaluate((node: HTMLCanvasElement) => {
    const ctx = node.getContext('2d')!
    const pixels = ctx.getImageData(0, 0, node.width, node.height).data
    let visible = 0
    for (let index = 3; index < pixels.length; index += 4) {
      if (pixels[index]! > 0) visible++
    }
    return visible
  })
}

it('plays the built whale in blank Hero space and clears it when the chat opens', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: picker })
  onTestFinished(() => scaffold.close())
  const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'Brand review')
  const sessionId = await seedSession(scaffold, await readFile(recording, 'utf8'), 'p10-brand-chat')
  await workspace.attachSession(sessionId)
  await scaffold.ctx.sessionController.rename({ sessionId, title: 'Brand review chat' })
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 }, colorScheme: 'light' })
  const prompts: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path === '/api/session/prompt') prompts.push(path)
  })
  await page.addInitScript(({ workspaceId }) => {
    localStorage.setItem('alakai.workspace.current', JSON.stringify({ workspaceId }))
    const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      ...source,
      set(this: HTMLImageElement, value: string) {
        if (value.includes('breach-atlas')) document.documentElement.setAttribute('data-whale-atlas-requested', '')
        source.set!.call(this, value)
      },
    })
  }, { workspaceId: workspace.id })
  await page.goto(scaffold.authenticatedUrl)
  const canvas = page.locator('canvas[data-home-whale]')
  const atlasRequested = page.locator('html[data-whale-atlas-requested]')
  const heading = page.locator('h1[lang="haw"]')
  await heading.waitFor()
  await canvas.waitFor()
  const mark = heading.locator('xpath=preceding-sibling::*[1]//img')
  await expect.poll(() => mark.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true)
  expect((await mark.boundingBox())!.y).toBeLessThan((await heading.boundingBox())!.y)
  expect(await canvas.evaluate(node => ({
    hidden: node.getAttribute('aria-hidden'), pointer: getComputedStyle(node).pointerEvents,
    tabIndex: node.tabIndex, layer: getComputedStyle(node).zIndex,
  }))).toEqual({ hidden: 'true', pointer: 'none', tabIndex: -1, layer: '-1' })
  const title = page.getByText('Alakaʻi Harness', { exact: true })
  await title.waitFor()
  const collapse = page.getByRole('button', { name: 'Collapse sidebar', exact: true })
  await collapse.click()
  await page.getByRole('button', { name: 'Open sidebar', exact: true }).click()
  expect(await atlasRequested.count(), 'sidebar controls').toBe(0)

  const scope = page.locator('[data-draft-context]').getByRole('button', { name: /Choose working directory/ })
  await scope.click()
  const menu = page.getByRole('menu')
  const scopeOption = menu.getByRole('menuitem').first()
  await scopeOption.waitFor()
  expect(await menu.evaluate(node => node.closest('[data-conversation-content]') === null)).toBe(true)
  await scopeOption.click()
  await page.keyboard.press('Escape')
  expect(await atlasRequested.count(), 'scope menu and portal').toBe(0)
  await page.getByRole('button', { name: 'Start a draft', exact: true }).click()
  const composer = page.locator('[data-composer-input][contenteditable="true"]')
  await composer.click()
  await composer.fill('A draft stays in this chat')
  expect(await atlasRequested.count(), 'start button and composer').toBe(0)

  await heading.evaluate((node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    selection.removeAllRanges()
  })
  expect(await atlasRequested.count(), 'selected headline').toBe(0)
  const scroll = page.locator('[data-conversation-scroll]').first()
  const blank = await scroll.evaluate((node) => {
    const bounds = node.getBoundingClientRect()
    const x = Math.floor(bounds.right - 32)
    const y = Math.floor(bounds.top + bounds.height / 4)
    if (document.elementFromPoint(x, y) !== node) throw new Error('Hero test target is covered')
    return { x, y }
  })
  await page.mouse.click(blank.x, blank.y, { button: 'right' })
  await page.keyboard.press('Escape')
  expect(await atlasRequested.count(), 'secondary click').toBe(0)
  expect(await painted(canvas)).toBe(false)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.mouse.click(blank.x, blank.y)
  expect(await atlasRequested.count()).toBe(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.mouse.click(blank.x, blank.y)
  await atlasRequested.waitFor()
  await expect.poll(() => visiblePixels(canvas)).toBeGreaterThan(4_000)
  await capture(page, 'hero-whale-en-1440-light.png')
  expect(await composer.innerText()).toBe('A draft stays in this chat')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(() => painted(canvas)).toBe(false)

  const workspaceRow = page.getByRole('treeitem', { name: 'Brand review', exact: true })
  if (await workspaceRow.getAttribute('aria-expanded') !== 'true') await workspaceRow.click()
  const chat = page.getByRole('treeitem').filter({ has: page.getByText('Brand review chat', { exact: true }) })
  await chat.waitFor()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.mouse.click(blank.x, blank.y)
  await expect.poll(() => painted(canvas)).toBe(true)
  const departingCanvas = await canvas.elementHandle()
  await chat.click()
  await canvas.waitFor({ state: 'detached' })
  expect(await departingCanvas!.evaluate((node: HTMLCanvasElement) => {
    const ctx = node.getContext('2d')!
    return ctx.getImageData(0, 0, node.width, node.height).data.some(value => value !== 0)
  })).toBe(false)
  await departingCanvas!.dispose()
  expect(prompts).toEqual([])

  const videoDirectory = process.env.ALAKAI_P15_VIDEO_DIR
  const mobileSize = { width: 390, height: 844 }
  const mobile = await browser.newPage({
    locale: 'ru-RU', viewport: mobileSize, colorScheme: 'dark', hasTouch: true, isMobile: true,
    ...(videoDirectory === undefined ? {} : { recordVideo: { dir: videoDirectory, size: mobileSize } }),
  })
  await mobile.bringToFront()
  await mobile.goto(scaffold.authenticatedUrl)
  await mobile.locator('h1[lang="haw"]').waitFor()
  const mobileCanvas = mobile.locator('canvas[data-home-whale]')
  await mobileCanvas.waitFor()
  const mobileScroll = mobile.locator('[data-conversation-scroll]').first()
  const touch = await mobileScroll.evaluate((node) => {
    const bounds = node.getBoundingClientRect()
    const x = Math.floor(bounds.right - 24)
    const y = Math.floor(bounds.top + bounds.height / 4)
    if (document.elementFromPoint(x, y) !== node) throw new Error('Mobile Hero test target is covered')
    return { x, y }
  })
  await expect.poll(() => mobile.evaluate(() => document.visibilityState)).toBe('visible')
  await mobile.touchscreen.tap(touch.x, touch.y)
  await expect.poll(() => visiblePixels(mobileCanvas), { timeout: 10_000 }).toBeGreaterThan(1_000)
  expect(await mobile.locator('html').evaluate(node => node.scrollWidth)).toBe(390)
  await capture(mobile, 'hero-whale-ru-390-dark.png')
  await expect.poll(() => painted(mobileCanvas), { timeout: 8_000 }).toBe(false)
  const video = mobile.video()
  await mobile.close()
  if (videoDirectory !== undefined && video !== null) {
    await video.saveAs(join(videoDirectory, 'hero-whale.webm'))
    await video.delete()
  }
}, 120_000)
