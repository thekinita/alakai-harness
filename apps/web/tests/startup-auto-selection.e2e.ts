/** Startup opens New chat while preserving the Workspace and its Session history. */
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import {
  acknowledgeReloadConnectionLoss, launchWebScaffold, seedSession, watchConsole, type WebScaffold,
} from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, revealNavigationDrawer, saveFailureShot, seedNewSessionShortcut } from './support.ts'

/**
 * The conversation root's own phase attribute. `div` disambiguates it from the
 * composer textarea, which carries an unrelated `data-phase` of its own.
 */
const ROOT_PHASE = 'div[data-phase]'

describe('web e2e: startup auto-selection', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({
      extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
    })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
  }, 180_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('keeps the resident Hero and composer nodes when the first Workspace session appears', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-first-workspace-stable-tree'))
    await page.locator(`${ROOT_PHASE}[data-phase="hero"]`).waitFor({ timeout: 15_000 })
    const headline = page.locator('[data-phase="hero"] h1')
    const fishHitbox = headline.locator('xpath=preceding-sibling::span[1]')
    const fish = fishHitbox.locator('img, svg')
    expect(await fish.evaluate(node => getComputedStyle(node).color))
      .toBe(await headline.evaluate(node => getComputedStyle(node).color))
    await fishHitbox.hover()
    expect(await fish.evaluate(node => getComputedStyle(node).animationName)).not.toBe('none')
    await page.evaluate(() => {
      const refs = {
        root: document.querySelector('div[data-phase="hero"]'),
        workspacePicker: document.querySelector('[data-hero-workspace]'),
        scrollBody: document.querySelector('[data-conversation-scroll]'),
        composerSeat: document.querySelector('[data-composer-seat]'),
        composer: document.querySelector('[data-composer-input]'),
      }
      if (Object.values(refs).some(node => node === null)) throw new Error('incomplete initial Hero tree')
      ;(window as unknown as { __heroTree: typeof refs }).__heroTree = refs
    })
    // The input card's distance from the conversation top, once it holds for three frames.
    const heroCardOffset = (): Promise<number> => page.evaluate(async () => {
      const read = (): number => {
        const root = document.querySelector('div[data-phase="hero"]')
        const card = document.querySelector('[data-composer-card]')
        if (root === null || card === null) throw new Error('incomplete Hero composer')
        return card.getBoundingClientRect().top - root.getBoundingClientRect().top
      }
      const deadline = performance.now() + 5_000
      let previous = read()
      let stableFrames = 0
      while (performance.now() < deadline) {
        await new Promise<void>((resolve) => { requestAnimationFrame(() => { resolve() }) })
        const current = read()
        stableFrames = Math.abs(current - previous) < 0.01 ? stableFrames + 1 : 0
        if (stableFrames >= 3) return current
        previous = current
      }
      throw new Error('Hero input card did not settle')
    })
    const sessionlessOffset = await heroCardOffset()

    // A registered Workspace is the precondition for the reload case below;
    // this first connection is also the no-Workspace → Workspace path.
    await connectFreshWorkspace(page, scaffold.workspaceCwd, 'startup-auto-selection')
    await page.locator('[data-slot="conversation.session.header"]').waitFor({ timeout: 15_000 })
    const fixedScope = page.locator('[data-session-scope]')
    const workspacePath = join(scaffold.workspaceCwd, 'startup-auto-selection')
    await expect.poll(() => fixedScope.getAttribute('title')).toBe(workspacePath)
    // Binding the Workspace keeps the input card at the same height in the Hero.
    // This holds for the default plugin set: `conversation.hero.options` entries
    // render only with a Session and can change the Hero's height.
    expect(Math.abs(await heroCardOffset() - sessionlessOffset)).toBeLessThanOrEqual(0.5)

    expect(await page.evaluate(() => {
      const before = (window as unknown as { __heroTree: Record<string, Element> }).__heroTree
      return {
        phase: document.querySelector('div[data-phase]')?.getAttribute('data-phase'),
        root: document.querySelector('div[data-phase="hero"]') === before.root,
        workspacePickerRetired: before.workspacePicker?.isConnected === false,
        scrollBody: document.querySelector('[data-conversation-scroll]') === before.scrollBody,
        composerSeat: document.querySelector('[data-composer-seat]') === before.composerSeat,
        composer: document.querySelector('[data-composer-input]') === before.composer,
        composerEnabled: document.querySelector('[data-composer-input]')?.getAttribute('aria-disabled') !== 'true',
      }
    })).toEqual({
      phase: 'hero',
      root: true,
      workspacePickerRetired: true,
      scrollBody: true,
      composerSeat: true,
      composer: true,
      composerEnabled: true,
    })
    expect(tripwire.pageErrors).toEqual([])
  }, 120_000)

  it('starts a New chat after reload without creating a Session or losing the previously active history', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-startup-auto-selection'))
    const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'Recorded history')
    const fixture = new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url)
    const sessionId = await seedSession(scaffold, await readFile(fixture, 'utf8'), 'p07-previous-chat')
    await workspace.attachSession(sessionId)
    await scaffold.ctx.sessionController.rename({ sessionId, title: 'P07 previous chat' })

    await page.locator('[data-workspace-selector]').getByRole('button', { name: /Choose workspace/ }).click()
    await page.getByRole('menuitem', { name: 'Recorded history', exact: true }).click()
    const workspaceRow = page.getByRole('treeitem', { name: 'Recorded history', exact: true })
    const previousChat = page.getByRole('treeitem').filter({ has: page.getByText('P07 previous chat', { exact: true }) })
    const openPreviousChat = async () => {
      if (await workspaceRow.getAttribute('aria-expanded') !== 'true') await workspaceRow.click()
      await previousChat.click()
      await page.getByText(/Use the bash tool to run exactly/).waitFor()
    }
    await openPreviousChat()
    const registryBefore = workspace.sessionIds.slice()
    const storedBefore = (await scaffold.ctx.sessionPersistence.list()).map(({ header }) => header.id).sort()
    const warningsBefore = tripwire.warnings.length

    await page.reload({ waitUntil: 'commit' })
    await page.locator(`${ROOT_PHASE}[data-phase="hero"]`).waitFor()
    await page.locator('[data-slot="sidebar.workspaces"]').waitFor()
    await workspaceRow.waitFor()
    expect(await page.getByText(/Use the bash tool to run exactly/).count()).toBe(0)
    expect(await page.locator('[data-composer-input]').first().isVisible()).toBe(true)
    expect(workspace.sessionIds).toEqual(registryBefore)
    expect((await scaffold.ctx.sessionPersistence.list()).map(({ header }) => header.id).sort()).toEqual(storedBefore)

    await openPreviousChat()
    acknowledgeReloadConnectionLoss(tripwire, warningsBefore)
    expect(tripwire.pageErrors).toEqual([])

    const link = new URL(scaffold.authenticatedUrl)
    link.searchParams.set('session', sessionId)
    await page.evaluate(() => {
      localStorage.removeItem('alakai.workspace.current.v1')
      localStorage.removeItem('alakai.workspace.current')
    })
    await page.goto(link.href)
    const unavailable = page.getByRole('alert').filter({ hasText: 'This chat link is unavailable in the current workspace.' })
    await unavailable.waitFor()

    await page.evaluate((workspaceId) => {
      localStorage.setItem('alakai.workspace.current.v1', JSON.stringify({ workspaceId }))
    }, workspace.id)
    await page.goto(link.href)
    await page.getByText(/Use the bash tool to run exactly/).waitFor()
    expect(new URL(page.url()).searchParams.has('token')).toBe(false)

    link.searchParams.set('session', 'unlisted-p07-session')
    await page.goto(link.href)
    await page.locator('[data-phase="hero"] h1').waitFor()
    await unavailable.waitFor()

    const startDraft = page.getByRole('button', { name: 'Start a draft', exact: true })
    expect(await startDraft.getAttribute('aria-haspopup')).toBeNull()
    await startDraft.press('Enter')
    await page.locator('[data-composer-input][contenteditable="true"]').waitFor()
    expect(workspace.sessionIds).toHaveLength(registryBefore.length + 1)
  }, 120_000)

  it('leaves a lost Workspace selection visible as a recovery choice', async () => {
    const storedBefore = (await scaffold.ctx.sessionPersistence.list()).map(({ header }) => header.id).sort()
    await page.evaluate(() => {
      localStorage.setItem('alakai.workspace.current.v1', JSON.stringify({ workspaceId: 'missing-p07-workspace' }))
    })
    await page.goto(scaffold.authenticatedUrl)
    await page.getByRole('alert').filter({ hasText: 'Your last workspace is unavailable.' }).waitFor()
    expect(await page.getByRole('button', { name: 'Start a draft', exact: true }).count()).toBe(0)
    const choice = page.locator('button[data-hero-workspace]')
    await choice.press('Enter')
    await page.getByRole('menu').waitFor()
    expect((await scaffold.ctx.sessionPersistence.list()).map(({ header }) => header.id).sort()).toEqual(storedBefore)
  })

  it('keeps the Hawaiian Hero and workspace controls readable through draft and preference changes', async () => {
    const scene = await newEnglishPage(browser)
    try {
      await seedNewSessionShortcut(scene)
      const path = join(scaffold.workspaceCwd, 'hero-layout')
      const title = 'Workspace for the long Hawaiian heading and the full directory label at the narrow Web viewport'
      await mkdir(path)
      await scaffold.ctx.workspaceRegistry.create(path, title)
      const settings = scaffold.ctx.settings
      await settings.update('ui-theme', { preference: 'light' })
      await settings.update('locale', { preference: 'en' })
      await scene.setViewportSize({ width: 1440, height: 960 })
      await scene.goto(scaffold.authenticatedUrl)
      await revealNavigationDrawer(scene, 'en')
      await scene.locator('[data-workspace-selector]').getByRole('button', { name: /Choose workspace/ }).click()
      await scene.getByRole('menuitem', { name: title, exact: true }).click()
      const chooser = scene.locator('button[data-draft-scope]')
      await expect.poll(() => chooser.getAttribute('title')).toBe(path)
      const heading = scene.locator('[data-phase="hero"] h1')
      await heading.waitFor()
      await scene.keyboard.press('ControlOrMeta+Shift+Period')
      await expect.poll(() => heading.textContent()).toBe('Pehea au e kōkua ai iā ʻoe i kēia lā?')
      const phrase = await heading.textContent()
      expect(await heading.count()).toBe(1)
      const mark = heading.locator('xpath=preceding-sibling::span[1]').locator('img')
      await expect.poll(() => mark.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
      const canvas = scene.locator('[data-home-whale]')
      expect(await canvas.evaluate(node => getComputedStyle(node).pointerEvents)).toBe('none')
      await chooser.press('Enter')
      await scene.getByRole('menu').waitFor()
      expect(await heading.textContent()).toBe(phrase)
      await scene.keyboard.press('Escape')
      await expect.poll(() => chooser.evaluate(node => document.activeElement === node)).toBe(true)
      await scene.getByRole('button', { name: 'Start a draft', exact: true }).click()
      const input = scene.locator('[data-composer-input][contenteditable="true"]')
      await input.fill('First line\nSecond line')
      const fixedScope = scene.locator('[data-session-scope]')
      expect(await fixedScope.getAttribute('title')).toBe(path)
      const evidence = process.env.ALAKAI_P09_CAPTURE_DIR
      if (evidence) await scene.screenshot({ path: join(evidence, 'hero-en-1440-light.png') })
      await settings.update('ui-theme', { preference: 'dark' })
      await settings.update('locale', { preference: 'ru' })
      await scene.setViewportSize({ width: 390, height: 844 })
      await expect.poll(() => scene.locator('html').getAttribute('lang')).toBe('ru')
      await expect.poll(() => scene.locator('body').getAttribute('data-ds-dark-theme')).not.toBeNull()
      await expect.poll(() => heading.evaluate((node) => {
        const phrase = document.createRange()
        phrase.selectNodeContents(node)
        return Array.from(phrase.getClientRects()).every(({ left, top, width, height }) =>
          [left + 1, left + width - 1].every(x => node.contains(document.elementFromPoint(x, top + height / 2))))
      })).toBe(true)
      expect(await heading.textContent()).toBe(phrase)
      expect(await fixedScope.getAttribute('aria-label')).toBe(`Рабочая папка: ${path}`)
      expect(await input.innerText()).toBe('First line\nSecond line')
      expect(await scene.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
      if (evidence) await scene.screenshot({ path: join(evidence, 'hero-ru-390-dark.png'), animations: 'disabled' })
    } finally {
      await scene.close()
    }
  }, 90_000)
})
