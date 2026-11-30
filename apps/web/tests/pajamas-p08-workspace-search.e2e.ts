/** Built Web contract for the real Workspace selector and shared chat search. */
import { mkdir, readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { JobOutcome } from '@alakai-harness/alakai-jobs'
import { SessionId } from '@alakai-harness/alakai-session/types'
import { launchWebScaffold, readPersistedEvents, seedSession, type WebScaffold, watchConsole } from './scaffold.ts'
import { newEnglishPage, revealNavigationDrawer, RU_BROWSER_LOCALE, seedNewSessionShortcut } from './support.ts'

const evidence = process.env.ALAKAI_P09_CAPTURE_DIR
  ?? fileURLToPath(new URL('../../../.ui-review/pajamas/p08/current/', import.meta.url))

describe('P08 built Web Workspace and search', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page

  beforeAll(async () => {
    await mkdir(evidence, { recursive: true })
    scaffold = await launchWebScaffold({ extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)) })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    await seedNewSessionShortcut(page)
  }, 180_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('keeps Session data across confirmed selections and scopes real header results', async () => {
    const folders = ['Alpha P08', 'Beta P08']
    const fixture = await readFile(new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url), 'utf8')
    const workspaces = await Promise.all(folders.map(async (title) => {
      const path = join(scaffold.workspaceCwd, title)
      await mkdir(path)
      return scaffold.ctx.workspaceRegistry.create(path, title)
    }))
    for (const [index, workspace] of workspaces.entries()) {
      const owner = { ...scaffold, workspaceCwd: join(scaffold.workspaceCwd, folders[index]!) }
      const sessionId = await seedSession(owner, fixture, `p08-history-${index}`)
      await workspace.attachSession(sessionId)
      await scaffold.ctx.sessionController.rename({ sessionId, title: `P08 candidate ${index}` })
      await scaffold.ctx.workspaceRegistry.pinSession(sessionId)
      const archived = await seedSession(owner, fixture, `p14-archived-${index}`)
      await workspace.attachSession(archived)
      await scaffold.ctx.sessionController.rename({ sessionId: archived, title: `P14 archived ${index}` })
      await scaffold.ctx.workspaceRegistry.archiveSession(archived)
    }
    const tripwire = watchConsole(page)
    const createCalls: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.endsWith('/api/session/create')) createCalls.push(request.method())
    })
    const history = async () => (await scaffold.ctx.sessionPersistence.list()).map(({ header }) => header.id).sort()
    const recorded = await history()
    await page.goto(scaffold.authenticatedUrl)
    await revealNavigationDrawer(page, 'en')
    const selector = page.locator('[data-workspace-selector]').getByRole('button', { name: /Choose workspace/ })
    const headline = page.locator('[data-phase="hero"] h1')
    const find = async (query: string) => {
      await page.locator('[data-search-root]').getByRole('button', { name: 'Search', exact: true }).click()
      await page.getByRole('combobox', { name: 'Search' }).fill(query)
      await page.getByRole('combobox', { name: 'Search' }).press('Enter')
    }
    const choose = async (title: string) => {
      await selector.click()
      await page.getByRole('menuitem', { name: title, exact: true }).click()
      await selector.getByText(title, { exact: true }).waitFor()
    }

    await selector.waitFor()
    await find('candidate')
    await page.getByText('Select a workspace to search', { exact: true }).waitFor()
    await page.getByRole('combobox').press('Escape')
    await choose(folders[0]!)
    const initial = await headline.textContent()
    await page.getByRole('button', { name: 'New session', exact: true }).last().click()
    await expect.poll(() => headline.textContent()).not.toBe(initial)
    const afterButton = await headline.textContent()
    await page.keyboard.press('ControlOrMeta+Shift+Period')
    await expect.poll(() => headline.textContent()).not.toBe(afterButton)

    await find('candidate')
    await page.getByRole('option').filter({ hasText: 'P08 candidate 0' }).getByText('Pinned', { exact: true }).waitFor()
    expect(await page.getByRole('option').filter({ hasText: 'P08 candidate 1' }).count()).toBe(0)
    await page.screenshot({ path: join(evidence, 'workspace-search-en-wide.png') })
    await page.getByRole('combobox').press('Escape')

    await selector.click()
    await page.keyboard.press('Escape')
    expect(await selector.textContent()).toContain(folders[0])
    await choose(folders[1]!)
    const sidebar = page.getByRole('tree', { name: 'Sessions', exact: true })
    const group = sidebar.getByRole('treeitem', { name: folders[1]!, exact: true })
    await group.waitFor()
    if (await group.getAttribute('aria-expanded') !== 'true') await group.click()
    await sidebar.getByText('P08 candidate 1', { exact: true }).waitFor()
    expect(await sidebar.getByText('P08 candidate 0', { exact: true }).count()).toBe(0)
    expect(await sidebar.getByText('P14 archived 1', { exact: true }).count()).toBe(0)
    await page.getByRole('button', { name: 'View options' }).click()
    await page.getByRole('menuitem', { name: 'All conversations (show archived)', exact: true }).click()
    await sidebar.getByText('P14 archived 1', { exact: true }).waitFor()
    expect(await sidebar.getByText('P14 archived 0', { exact: true }).count()).toBe(0)
    await find('P14 archived')
    const archivedResult = page.getByRole('option').filter({ hasText: 'P14 archived 1' })
    await archivedResult.waitFor()
    expect(await archivedResult.getAttribute('aria-disabled')).toBe('true')
    expect(await page.getByRole('option').filter({ hasText: 'P14 archived 0' }).count()).toBe(0)
    await page.getByRole('combobox').press('Escape')
    await find('candidate')
    await page.getByRole('option').filter({ hasText: 'P08 candidate 1' }).waitFor()
    expect(await page.getByRole('option').filter({ hasText: 'P08 candidate 0' }).count()).toBe(0)
    await page.getByRole('option').filter({ hasText: 'P08 candidate 1' }).click()
    await page.getByText(/Use the bash tool to run exactly/).waitFor()
    const owner = SessionId('p08-history-1')
    await expect.poll(() => Boolean(scaffold.ctx.agents.get(owner))).toBe(true)
    const finish = Promise.withResolvers<JobOutcome>()
    const job = scaffold.ctx.jobs.start({ kind: 'bash', label: 'P08 background fixture', owner,
      run: () => ({ done: finish.promise, cancel: () => { finish.resolve({ status: 'killed' }) } }) })
    try {
      await page.getByRole('button', { name: '1 background job', exact: true }).waitFor()
      await choose(folders[0]!)
      await headline.waitFor()
      expect(scaffold.ctx.jobs.get(job, owner).status).toBe('running')
      await choose(folders[1]!)
      await find('candidate')
      await page.getByRole('option').filter({ hasText: 'P08 candidate 1' }).click()
      await page.getByRole('button', { name: '1 background job', exact: true }).waitFor()
      expect(scaffold.ctx.jobs.get(job, owner).status).toBe('running')
    } finally {
      const settled = scaffold.ctx.jobs.wait(job, 10_000, owner)
      finish.resolve({ status: 'completed' })
      await settled
    }

    expect(createCalls).toEqual([])
    expect(await history()).toEqual(recorded)
    expect(tripwire.pageErrors).toEqual([])
  }, 120_000)

  it('keeps the current Workspace after a cancelled or refused confirmation', async () => {
    const keep = join(scaffold.workspaceCwd, 'Keep P08')
    const pending = join(scaffold.workspaceCwd, 'Pending P08')
    const alternate = join(scaffold.workspaceCwd, 'Alternate Workspace')
    await mkdir(keep)
    await mkdir(pending)
    await mkdir(alternate)
    await scaffold.ctx.workspaceRegistry.create(keep, 'Keep P08')
    await scaffold.ctx.workspaceRegistry.create(pending, 'Pending P08')
    await scaffold.ctx.workspaceRegistry.create(alternate, 'Alternate Workspace')
    await page.goto(scaffold.authenticatedUrl)
    await revealNavigationDrawer(page, 'en')
    const trigger = page.locator('[data-workspace-selector]').getByRole('button', { name: /Choose workspace/ })
    const choose = async (name: string) => {
      await trigger.click()
      await page.getByRole('menuitem', { name, exact: true }).click()
    }
    await choose('Keep P08')
    await trigger.getByText('Keep P08', { exact: true }).waitFor()
    const headline = page.locator('[data-phase="hero"] h1')
    const phrase = await headline.textContent()
    const endpoint = '**/api/workspace/inspectScope'
    const held = Promise.withResolvers<undefined>()
    const release = Promise.withResolvers<undefined>()
    const delivered = Promise.withResolvers<undefined>()
    void delivered.promise.catch(() => {})
    await page.route(endpoint, async (route) => {
      try {
        const response = await route.fetch()
        held.resolve(undefined)
        await release.promise
        await route.fulfill({ response })
        delivered.resolve(undefined)
      } catch (error: unknown) {
        held.reject(error)
        delivered.reject(error)
      }
    }, { times: 1 })
    try {
      await choose('Pending P08')
      await held.promise
      await page.keyboard.press('Escape')
      await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false')
      expect(await headline.textContent()).toBe(phrase)
      await choose('Alternate Workspace')
      await trigger.getByText('Alternate Workspace', { exact: true }).waitFor()
      release.resolve(undefined)
      await delivered.promise
      await trigger.getByText('Alternate Workspace', { exact: true }).waitFor()
    } finally {
      release.resolve(undefined)
    }
    await choose('Keep P08')
    await trigger.getByText('Keep P08', { exact: true }).waitFor()
    await rename(pending, `${pending}-offline`)
    await choose('Pending P08')
    await page.getByText('Could not verify the workspace. Choose it again or select another workspace.', { exact: true }).waitFor()
    expect(await trigger.textContent()).toContain('Keep P08')
    await rename(keep, `${keep}-offline`)
    await page.reload()
    await page.getByText('Your last workspace is unavailable. Choose or add a workspace to continue.', { exact: true }).waitFor()
    expect(await page.getByRole('button', { name: 'Add workspace', exact: true }).count()).toBeGreaterThan(0)
  }, 60_000)

  it('adds a Workspace with the real path picker without starting its draft', async () => {
    const path = join(scaffold.workspaceCwd, 'Added P08')
    const otherPath = join(scaffold.workspaceCwd, 'Switch-away P08')
    await mkdir(path)
    await mkdir(otherPath)
    await scaffold.ctx.workspaceRegistry.create(otherPath, 'Switch-away P08')
    const before = await scaffold.ctx.sessionPersistence.list()
    await page.goto(scaffold.authenticatedUrl)
    await revealNavigationDrawer(page, 'en')
    const selector = page.locator('[data-workspace-selector]')
    await selector.getByRole('button', { name: 'Add workspace', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Select Workspace Directory' })
    await dialog.getByRole('button', { name: 'Edit path' }).click()
    const pathInput = dialog.getByRole('textbox', { name: 'Edit path' })
    await pathInput.fill(path)
    await pathInput.press('Enter')
    await dialog.getByRole('button', { name: 'Open', exact: true }).click()
    await selector.getByText('Added P08', { exact: true }).waitFor()
    const startDraft = page.getByRole('button', { name: 'Start a draft', exact: true })
    await startDraft.waitFor()
    expect(await scaffold.ctx.sessionPersistence.list()).toEqual(before)
    await startDraft.click()
    const input = page.locator('[data-composer-input][contenteditable="true"]')
    await input.fill('P08 unsent draft')
    await page.locator('input[type="file"]').setInputFiles({
      name: 'p08-unsent.txt', mimeType: 'text/plain', buffer: Buffer.from('local draft attachment'),
    })
    await page.getByTitle('p08-unsent.txt').waitFor()
    const switchTo = async (name: string) => {
      await selector.getByRole('button', { name: /Choose workspace/ }).click()
      await page.getByRole('menuitem', { name, exact: true }).click()
      await selector.getByText(name, { exact: true }).waitFor()
    }
    await switchTo('Switch-away P08')
    await startDraft.waitFor()
    expect(await page.getByTitle('p08-unsent.txt').count()).toBe(0)
    await switchTo('Added P08')
    await startDraft.click()
    await page.getByTitle('p08-unsent.txt').waitFor()
    expect(await input.textContent()).toContain('P08 unsent draft')
  }, 60_000)

  it('opens an explicitly chosen historic chat in read-only recovery', async () => {
    const fixture = await readFile(new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url), 'utf8')
    const sessionId = await seedSession(scaffold, fixture, 'p08-readonly-recovery')
    const inventory = async () => (await scaffold.ctx.sessionPersistence.list()).map(({ header }) => header.id).sort()
    const before = await inventory()
    const events = await readPersistedEvents(scaffold, sessionId)
    expect(Boolean(scaffold.ctx.agents.get(sessionId)), 'seeded history starts without an Agent').toBe(false)
    const follows: boolean[] = []
    const onSocket = (socket: import('playwright').WebSocket) => {
      socket.on('framesent', ({ payload }) => {
        if (typeof payload === 'string' && payload.includes('"endpoint":"session/follow"') && payload.includes(sessionId)) {
          follows.push(payload.includes('"activate":true'))
        }
      })
    }
    page.on('websocket', onSocket)
    await page.goto(scaffold.authenticatedUrl)
    await revealNavigationDrawer(page, 'en')
    await page.locator('[data-workspace-selector]').getByRole('button', { name: /Choose workspace/ }).click()
    await page.getByRole('menuitem', { name: 'Recover chat history', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Recover chat history', exact: true })
    await dialog.getByRole('button', { name: new RegExp(sessionId) }).click()
    await page.getByText(/Use the bash tool to run exactly/).waitFor()
    await page.getByText('Recovered chat history is read-only', { exact: true }).waitFor()
    expect(await page.locator('[data-composer-input]').count()).toBe(0)
    await page.keyboard.press('Control+Alt+a')
    await page.keyboard.press('Control+Shift+b')
    await page.keyboard.press('Control+Backquote')
    expect(await page.locator('[data-sidebar-right-session]:visible').count()).toBe(0)
    expect(await page.getByRole('button', { name: 'Branch', exact: true }).count()).toBe(0)
    expect(scaffold.ctx.workspaceRegistry.archivedSessionIds.includes(sessionId)).toBe(false)
    expect(follows).toContain(false)
    expect(follows).not.toContain(true)
    expect(Boolean(scaffold.ctx.agents.get(sessionId)), 'a passive history read activates no Agent').toBe(false)
    expect(await inventory()).toEqual(before)
    expect(await readPersistedEvents(scaffold, sessionId)).toEqual(events)
  }, 60_000)

  it.each([
    { locale: 'en', browserLocale: 'en-US', width: 1440, theme: 'light', settings: 'Settings', plugins: 'Plugins' },
    { locale: 'en', browserLocale: 'en-US', width: 390, theme: 'dark', settings: 'Settings', plugins: 'Plugins' },
    { locale: 'ru', browserLocale: RU_BROWSER_LOCALE, width: 1440, theme: 'light', settings: 'Настройки', plugins: 'Плагины' },
    { locale: 'ru', browserLocale: RU_BROWSER_LOCALE, width: 390, theme: 'dark', settings: 'Настройки', plugins: 'Плагины' },
  ] as const)('shows the account destinations in $locale at $width px', async (variant) => {
    const view = await browser.newPage({ viewport: { width: variant.width, height: 844 },
      locale: variant.browserLocale, colorScheme: variant.theme, reducedMotion: 'reduce', hasTouch: variant.width === 390 })
    try {
      await view.goto(scaffold.authenticatedUrl)
      const trigger = view.locator('[data-header-account]')
      if (variant.width === 390) await trigger.tap()
      else await trigger.click()
      const settings = view.getByRole('menuitem', { name: variant.settings, exact: true })
      const plugins = view.getByRole('menuitem', { name: variant.plugins, exact: true })
      await settings.waitFor()
      await plugins.waitFor()
      await view.screenshot({ path: join(evidence, `avatar-${variant.locale}-${variant.width}-${variant.theme}.png`) })
      await settings.focus()
      await view.keyboard.press('ArrowDown')
      expect(await plugins.evaluate(node => node === document.activeElement)).toBe(true)
      await view.keyboard.press('Escape')
      expect(await trigger.evaluate(node => node === document.activeElement)).toBe(true)
      await trigger.click()
      await settings.click()
      await view.getByRole('heading', { name: variant.settings, exact: true }).waitFor()
      await trigger.click()
      await plugins.click()
      await view.getByRole('heading', { name: variant.plugins, exact: true }).waitFor()
      expect(await view.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(variant.width)
    } finally {
      await view.close()
    }
  }, 60_000)
})
