/** Two-layer Web frame, retained header contributions, and synthetic workspace search. */
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { expect, it } from 'vitest'
import { launchWebScaffold, watchConsole } from './scaffold.ts'
import { selectWebFixtureWorkspace } from './support.ts'

const picker = fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url))
const fixture = fileURLToPath(new URL('./fixtures/plugins/fixture-pajamas-p06/package.json', import.meta.url))

it('preserves a pending header contribution and restores focus when access or the plugin is removed', async () => {
  const scaffold = await launchWebScaffold({ extraInstallAnchors: [fixture], compareReplaySession: 'read-only' })
  try {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'en-US', colorScheme: 'light' })
      await page.addInitScript(() => { sessionStorage.setItem('p06-fixture', 'header') })
      const diagnostics = watchConsole(page)
      await page.goto(scaffold.authenticatedUrl)
      const id = await scaffold.ctx.loader.create({ name: '@fixture/pajamas-p06' })
      const header = page.locator('[data-shell-header]')
      const avatar = header.getByRole('button', { name: 'Account menu' })
      const contributions = header.locator('[data-p06-contribution]')
      const bookmark = contributions.first()
      const focused = (target: typeof avatar) => target.evaluate(element => element === document.activeElement)
      const setAccess = (access: boolean) => page.evaluate((detail) => {
        document.dispatchEvent(new CustomEvent('p06-contribution-access', { detail }))
      }, access)
      await bookmark.waitFor()
      expect(await contributions.allTextContents()).toEqual(['Bookmarks 0', 'Activity 0'])
      expect(await bookmark.boundingBox()).not.toBeNull()
      expect((await contributions.last().boundingBox())!.x).toBeLessThan((await avatar.boundingBox())!.x)
      await inspectFrame(page, 1280, 800)
      await bookmark.click()
      expect(await bookmark.getAttribute('data-p06-pending')).toBe('true')
      await capture(page, 'header-pending-en-1280-light.png')
      await page.setViewportSize({ width: 767, height: 800 })
      await expect.poll(() => focused(avatar)).toBe(true)
      await avatar.press('Enter')
      const menu = header.getByRole('menu', { name: 'Account menu' })
      const menuBookmark = menu.getByRole('menuitem', { name: 'Bookmarks 0' })
      await expect.poll(() => focused(menuBookmark)).toBe(true)
      expect(await menuBookmark.getAttribute('data-p06-pending')).toBe('true')
      expect((await menu.getByRole('menuitem').allTextContents()).slice(0, 2)).toEqual(['Bookmarks 0', 'Activity 0'])
      await capture(page, 'header-pending-en-767-light.png')
      await page.setViewportSize({ width: 768, height: 800 })
      await menu.waitFor({ state: 'hidden' })
      await expect.poll(() => bookmark.getAttribute('data-p06-placement')).toBe('desktop')
      await expect.poll(() => focused(bookmark)).toBe(true)
      expect(await bookmark.getAttribute('data-p06-pending')).toBe('true')
      await page.setViewportSize({ width: 767, height: 800 })
      await expect.poll(() => focused(avatar)).toBe(true)
      await avatar.press('Enter')
      await expect.poll(() => focused(menuBookmark)).toBe(true)
      await setAccess(false)
      await menu.waitFor({ state: 'hidden' })
      await expect.poll(() => focused(avatar)).toBe(true)
      expect(await header.locator('[data-p06-contribution="first"]').count()).toBe(0)
      await setAccess(true)
      await header.locator('[data-p06-contribution="first"]').waitFor({ state: 'attached' })
      await avatar.press('Enter')
      await expect.poll(() => focused(menuBookmark)).toBe(true)
      expect(await menuBookmark.getAttribute('data-p06-pending')).toBeNull()
      scaffold.ctx.loader.remove(id)
      await menu.waitFor({ state: 'hidden' })
      await expect.poll(() => focused(avatar)).toBe(true)
      expect(await contributions.count()).toBe(0)
      expect(diagnostics.pageErrors).toEqual([])
    } finally { await browser.close() }
  } finally { await scaffold.close() }
}, 100_000)

async function capture(page: Page, filename: string): Promise<void> {
  const directory = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
  if (directory === undefined) return
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(directory, filename), animations: 'disabled' })
}

async function inspectFrame(page: Page, width: number, height: number): Promise<void> {
  const geometry = await page.locator('[data-action-screen]').evaluate((screen) => {
    const shell = screen.parentElement!
    const header = shell.querySelector('[data-shell-header]')!
    const shellBox = shell.getBoundingClientRect()
    const surface = screen.getBoundingClientRect()
    const headerBox = header.getBoundingClientRect()
    const style = getComputedStyle(screen)
    const canvas = document.createElement('canvas').getContext('2d')!
    canvas.fillStyle = style.backgroundColor
    canvas.fillRect(0, 0, 1, 1)
    return {
      shell: { left: shellBox.left, top: shellBox.top, right: shellBox.right, bottom: shellBox.bottom },
      shellFill: getComputedStyle(shell).backgroundColor,
      headerTop: headerBox.top, headerBottom: headerBox.bottom,
      screen: { right: surface.right, bottom: surface.bottom, top: surface.top },
      alpha: canvas.getImageData(0, 0, 1, 1).data[3],
      radius: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius],
      scrollWidth: document.documentElement.scrollWidth,
    }
  })
  expect(geometry.shell).toMatchObject({ left: 0, top: 0, right: width, bottom: height })
  expect(geometry.shellFill).not.toBe('rgba(0, 0, 0, 0)')
  expect(geometry.screen).toMatchObject({ right: width, bottom: height, top: geometry.headerBottom })
  expect(geometry.headerTop).toBe(0)
  expect(geometry.alpha).toBeGreaterThan(0)
  expect(geometry.alpha).toBeLessThan(255)
  expect(Number.parseFloat(geometry.radius[0]!)).toBeGreaterThan(0)
  expect(geometry.radius.slice(1)).toEqual(['0px', '0px', '0px'])
  expect(geometry.scrollWidth).toBe(width)
}

const searchCalls = (page: Page) => page.locator('html').getAttribute('data-p06-search-calls')

async function omitSearchGrant(page: Page, workspaceId: string): Promise<void> {
  await page.routeWebSocket('**/api/remote.mux', (client) => {
    const server = client.connectToServer()
    let accessStream: string | undefined
    client.onMessage((message) => {
      const frame = JSON.parse(String(message)) as { type: string; endpoint?: string; streamId: string }
      if (frame.type === 'open' && frame.endpoint === 'remoteAccess/follow') accessStream = frame.streamId
      server.send(message)
    })
    server.onMessage((message) => {
      const frame = JSON.parse(String(message)) as { type: string; streamId: string; value?: { type: string; owner?: boolean } }
      if (frame.streamId === accessStream && frame.type === 'item' && frame.value?.type === 'baseline') {
        client.send(JSON.stringify({ ...frame, value: { type: 'baseline', owner: false, grants: [
          { resource: { kind: 'workspace', id: workspaceId }, actions: ['workspace/inspectScope', 'workspace/follow'] },
        ] } }))
      } else client.send(message)
    })
  })
}

it('keeps the active search and header entries across 767 and 768 CSS pixels', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: picker, extraInstallAnchors: [fixture] })
  try {
    const rootA = join(scaffold.workspaceCwd, 'p06-a')
    const rootB = join(scaffold.workspaceCwd, 'p06-b')
    await mkdir(rootA)
    await mkdir(rootB)
    const workspaceA = await scaffold.ctx.workspaceRegistry.create(rootA, 'P06 Workspace A')
    const workspaceB = await scaffold.ctx.workspaceRegistry.create(rootB, 'P06 Workspace B')
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'en-US', colorScheme: 'light' })
      await page.addInitScript((workspaceId) => { sessionStorage.setItem('p06-workspace-a', workspaceId) }, workspaceA.id)
      const console = watchConsole(page)
      await page.goto(scaffold.authenticatedUrl)
      const fixtureId = await scaffold.ctx.loader.create({ name: '@fixture/pajamas-p06' })
      const header = page.locator('[data-shell-header]')
      const account = header.getByRole('button', { name: 'Account menu' })
      await account.waitFor()
      const contributions = header.locator('[data-p06-contribution]')
      await contributions.first().waitFor()
      if (process.platform === 'win32' || process.platform === 'linux') {
        const path = join(workspaceA.path, 'p06-registered-project')
        await mkdir(path)
        await page.evaluate(detail => document.dispatchEvent(new CustomEvent('p06-register-project', { detail })), {
          workspaceId: workspaceA.id, path,
        })
        await expect.poll(async () => {
          const value = await page.locator('html').getAttribute('data-p06-project')
          const project: unknown = value === null ? undefined : JSON.parse(value)
          return project
        }).toMatchObject({
          added: { ok: true, value: { created: true, project: { workspaceId: workspaceA.id, path } } },
          inspected: { ok: true, value: { kind: 'project', workspaceId: workspaceA.id, root: path } },
        })
      }
      await inspectFrame(page, 1280, 800)
      expect(await contributions.allTextContents()).toEqual(['Bookmarks 0', 'Activity 0'])
      await account.click()
      const accountDetails = header.getByRole('menuitem', { name: 'Test account' })
      await expect.poll(() => accountDetails.evaluate(element => element === document.activeElement)).toBe(true)
      await page.setViewportSize({ width: 767, height: 800 })
      await expect.poll(() => account.evaluate(element => element === document.activeElement)).toBe(true)
      await expect.poll(() => header.getByRole('menu').count()).toBe(0)
      await page.setViewportSize({ width: 1280, height: 800 })
      const bookmark = contributions.first()
      await bookmark.click()
      await capture(page, 'frame-en-1280-light.png')
      await page.setViewportSize({ width: 767, height: 800 })
      const headerActions = header.getByRole('button', { name: 'Account menu' })
      await headerActions.waitFor()
      await expect.poll(() => headerActions.evaluate(element => element === document.activeElement)).toBe(true)
      await headerActions.click()
      const menu = header.getByRole('menu', { name: 'Account menu' })
      expect((await menu.getByRole('menuitem').allTextContents()).slice(0, 3)).toEqual(['Bookmarks 1', 'Activity 0', 'Test account'])
      expect(await menu.getByRole('menuitem', { name: 'Test account', exact: true }).count()).toBe(1)
      await page.keyboard.press('ArrowDown')
      await expect.poll(() => menu.getByRole('menuitem', { name: 'Activity 0' }).evaluate(element => element === document.activeElement)).toBe(true)
      await capture(page, 'header-menu-en-767-light.png')
      await page.keyboard.press('Escape')
      await expect.poll(() => headerActions.getAttribute('aria-expanded')).toBe('false')

      const trigger = header.getByRole('button', { name: 'Search', exact: true })
      const input = page.locator('input[aria-label="Search"]')
      await trigger.click()
      await input.fill('unselected')
      await input.press('Enter')
      await page.getByText('Select a workspace to search', { exact: true }).waitFor()
      expect(await page.locator('[data-search-result]').count()).toBe(0)
      expect(await searchCalls(page)).toBeNull()
      await input.press('Escape')
      await selectWebFixtureWorkspace(page, 'P06 Workspace A')
      await page.setViewportSize({ width: 768, height: 800 })
      await page.locator('[data-sidebar-drawer]').waitFor({ state: 'detached' })
      const openSidebar = page.getByRole('button', { name: 'Open sidebar', exact: true })
      const collapseSidebar = page.getByRole('button', { name: 'Collapse sidebar', exact: true })
      if (await collapseSidebar.isVisible()) await collapseSidebar.click()
      await openSidebar.waitFor()
      const inspectHeaderSpacing = async () => {
        await expect.poll(async () => {
          const searchBox = (await trigger.boundingBox())!
          const firstContribution = (await contributions.first().boundingBox())!
          return Math.abs(searchBox.x + searchBox.width / 2 - 384) < 1
            && firstContribution.x - searchBox.x - searchBox.width >= 8
        }).toBe(true)
        expect(await contributions.first().evaluate((element) => {
          const list = element.closest('[data-slot="shell.header.contributions"]')?.parentElement?.parentElement
          return list !== undefined && list !== null && list.clientWidth >= list.scrollWidth
        })).toBe(true)
      }
      await inspectHeaderSpacing()
      await openSidebar.click()
      await collapseSidebar.waitFor()
      await inspectHeaderSpacing()
      await collapseSidebar.click()
      await trigger.click()
      await page.locator('[data-search-surface="desktop"]').waitFor()
      await expect.poll(() => input.evaluate(element => element === document.activeElement)).toBe(true)
      const beforeInput = await searchCalls(page)
      await input.dispatchEvent('compositionstart')
      await input.fill('intermediate')
      await input.press('Enter')
      expect(await searchCalls(page)).toBe(beforeInput)
      expect(await trigger.getAttribute('aria-expanded')).toBe('true')
      await input.dispatchEvent('compositionend')
      await input.fill('manual')
      const documents = page.locator('[data-search-group="fixture-documents"]')
      await documents.getByText('Documents A2', { exact: true }).waitFor()
      await input.press('ArrowDown')
      const selected = page.locator('[data-search-result][data-selected]')
      const selectedId = await selected.getAttribute('data-search-result')
      const activeGroup = await selected.evaluate(element => element.closest('[data-search-group]')?.getAttribute('data-search-group'))
      const completedCalls = await searchCalls(page)
      await capture(page, 'search-en-768-light.png')
      for (const width of [767, 768]) {
        await page.setViewportSize({ width, height: 800 })
        await page.locator(`[data-search-surface="${width < 768 ? 'mobile' : 'desktop'}"]`).waitFor()
        expect(await input.inputValue()).toBe('manual')
        expect(await selected.getAttribute('data-search-result')).toBe(selectedId)
        await expect.poll(() => input.evaluate(element => element === document.activeElement)).toBe(true)
        if (width === 767) await capture(page, 'search-en-767-light.png')
      }
      expect(await searchCalls(page)).toBe(completedCalls)
      await input.press('Enter')
      await expect.poll(() => page.locator('html').getAttribute('data-p06-opened'))
        .toBe(`${workspaceA.id}:${activeGroup}:${selectedId}`)

      await trigger.click()
      const beforeObsolete = Number(await searchCalls(page))
      await input.fill('obsolete')
      await expect.poll(async () => Number(await searchCalls(page))).toBe(beforeObsolete + 2)
      await page.getByText('Searching…', { exact: true }).first().waitFor()
      await capture(page, 'search-pending-en-768-light.png')
      await page.evaluate(workspaceId => document.dispatchEvent(new CustomEvent('p06-select-workspace', { detail: workspaceId })), workspaceB.id)
      await documents.getByText('Documents B1', { exact: true }).waitFor()
      await page.evaluate(() => document.dispatchEvent(new Event('p06-release-stale')))
      await expect.poll(() => page.locator('html').getAttribute('data-p06-search-aborted')).toBe(workspaceA.id)
      expect(await documents.getByText('Documents A1', { exact: true }).count()).toBe(0)
      await input.fill('fault')
      await documents.getByText('Documents B1', { exact: true }).waitFor()
      await page.locator('[data-search-group="fixture-notes"]').getByRole('alert').getByText('Search failed').waitFor()
      await input.fill('overflow')
      await page.getByText('Notes B20', { exact: true }).waitFor()
      await input.press('ArrowUp')
      await expect.poll(() => selected.evaluate((element) => {
        const box = element.getBoundingClientRect()
        const list = element.closest('[role="listbox"]')!.getBoundingClientRect()
        return box.bottom <= list.bottom && box.top >= list.top
      })).toBe(true)
      await input.press('ArrowDown')
      await expect.poll(() => selected.textContent()).toContain('Documents B1')
      await input.fill('missing')
      await page.getByText('No results', { exact: true }).waitFor()
      await input.press('Escape')
      await expect.poll(() => trigger.evaluate(element => element === document.activeElement)).toBe(true)

      const touch = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', colorScheme: 'dark', hasTouch: true, isMobile: true })
      await touch.addInitScript((workspaceId) => {
        sessionStorage.setItem('p06-workspace-a', workspaceId)
        localStorage.setItem('alakai.workspace.current.v1', JSON.stringify({ workspaceId }))
      }, workspaceA.id)
      await touch.goto(scaffold.authenticatedUrl)
      const touchSearch = touch.locator('[data-shell-header]').getByRole('button', { name: 'Поиск', exact: true })
      await touchSearch.tap()
      await inspectFrame(touch, 390, 844)
      const localizedInput = touch.locator('input[aria-label="Поиск"]')
      const close = touch.getByRole('button', { name: 'Закрыть', exact: true })
      await localizedInput.press('Shift+Tab')
      await expect.poll(() => close.evaluate(element => element === document.activeElement)).toBe(true)
      await close.press('Tab')
      await expect.poll(() => localizedInput.evaluate(element => element === document.activeElement)).toBe(true)
      await localizedInput.fill('проверка')
      await touch.getByText('Документы A1', { exact: true }).waitFor()
      await capture(touch, 'search-ru-390-dark-touch.png')
      await localizedInput.press('Escape')
      await capture(touch, 'frame-ru-390-dark.png')

      const denied = await browser.newPage({ locale: 'en-US' })
      await denied.addInitScript((workspaceId) => {
        sessionStorage.setItem('p06-workspace-a', workspaceId)
        localStorage.setItem('alakai.workspace.current.v1', JSON.stringify({ workspaceId }))
      }, workspaceA.id)
      const deniedQueries: string[] = []
      denied.on('request', (request) => {
        if (new URL(request.url()).pathname === '/api/session/searchWorkspace') deniedQueries.push(request.url())
      })
      await omitSearchGrant(denied, workspaceA.id)
      await denied.goto(scaffold.authenticatedUrl)
      await denied.locator('[data-p06-contribution]').first().waitFor()
      await denied.getByRole('button', { name: 'Search', exact: true }).click()
      const deniedInput = denied.getByRole('combobox', { name: 'Search', exact: true })
      await deniedInput.fill('denied')
      await deniedInput.press('Enter')
      await denied.getByText('Access denied', { exact: true }).waitFor()
      expect(await denied.locator('[data-search-result]').count()).toBe(0)
      expect(await searchCalls(denied)).toBeNull()
      expect(deniedQueries).toEqual([])

      scaffold.ctx.loader.remove(fixtureId)
      await expect.poll(() => contributions.count()).toBe(0)
      await account.click()
      expect(await accountDetails.count()).toBe(0)
      await header.getByRole('menuitem', { name: 'Settings', exact: true }).waitFor()
      expect(console.pageErrors).toEqual([])
    } finally { await browser.close() }
  } finally { await scaffold.close() }
})
