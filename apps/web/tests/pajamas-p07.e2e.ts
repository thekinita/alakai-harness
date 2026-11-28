/** Assembled Web shell, workspace navigation and optional Inspector. */
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold, seedSession, watchConsole } from './scaffold.ts'
import { revealNavigationDrawer } from './support.ts'

const picker = fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url))
const recording = new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url)
const inspectorProfile = fileURLToPath(new URL('../../../packages/experimental/inspector-profile', import.meta.url))
const inspectorOverlay = fileURLToPath(new URL('./fixtures/shared-inspector.patch.yml', import.meta.url))

async function capture(page: Page, name: string): Promise<void> {
  const directory = process.env.ALAKAI_PAJAMAS_CAPTURE_DIR
  if (directory === undefined) return
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.screenshot({ path: join(directory, name), animations: 'disabled' })
}

it('composes startup, navigation, Settings, Plugins, the right panel and Inspector in Web', async () => {
  const scaffold = await launchWebScaffold({
    profile: { packages: [{ dir: inspectorProfile, enabled: true }], hmr: false },
    extraOverlayPath: [picker, inspectorOverlay],
  })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'Design system')
  const engineering = join(scaffold.workspaceCwd, 'engineering')
  await mkdir(engineering)
  await scaffold.ctx.workspaceRegistry.create(engineering, 'Engineering')
  const previousChat = await seedSession(scaffold, await readFile(recording, 'utf8'), 'p07-review-chat')
  await workspace.attachSession(previousChat)
  await scaffold.ctx.sessionController.rename({ sessionId: previousChat, title: 'P07 review chat' })

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US', colorScheme: 'light' })
  const diagnostics = watchConsole(page)
  await page.addInitScript(({ workspaceId }) => { localStorage.setItem('alakai.workspace.current.v1', JSON.stringify({ workspaceId })) },
    { workspaceId: workspace.id })
  const renderer = (url: URL) => url.pathname.endsWith('/plugins/') && url.search.includes('alakai-client-ui-renderer/client.js')
  const loading = Promise.withResolvers<void>()
  await page.route(renderer, async (route) => {
    await loading.promise
    await route.continue()
  })
  try {
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'commit' })
    await page.locator('[data-alakai-boot-spinner]').waitFor({ timeout: 15_000 })
    await capture(page, 'boot-en-1440-light.png')
  } finally {
    loading.resolve()
    await page.unrouteAll({ behavior: 'wait' })
  }
  await page.locator('div[data-phase="hero"] h1[lang="haw"]').waitFor({ timeout: 30_000 })
  expect(await page.locator('[data-alakai-boot]').count()).toBe(0)
  await page.getByRole('button', { name: 'Start a draft', exact: true }).waitFor()

  const selector = page.locator('[data-workspace-selector]').getByRole('button', { name: /^Choose workspace/ })
  await selector.waitFor()
  await expect.poll(() => selector.textContent()).toContain('Design system')
  const header = page.locator('[data-shell-header]')
  const collapse = page.getByRole('button', { name: 'Collapse sidebar', exact: true })
  expect((await selector.boundingBox())!.y).toBeGreaterThanOrEqual((await header.boundingBox())!.height)
  expect((await collapse.boundingBox())!.y).toBeGreaterThan(830)
  expect(await page.getByText('Alakaʻi Local Build', { exact: true }).count()).toBe(0)
  await capture(page, 'new-chat-sidebar-en-1440-light.png')
  await selector.focus()
  await selector.press('Enter')
  const alternative = page.getByRole('menuitem', { name: 'Engineering', exact: true })
  await alternative.waitFor()
  await capture(page, 'workspace-menu-en-1440-light.png')
  await page.keyboard.press('Escape')
  await expect.poll(() => selector.evaluate(node => node === document.activeElement)).toBe(true)
  await expect.poll(() => selector.getAttribute('aria-expanded')).toBe('false')
  await selector.press('Enter')
  await alternative.click()
  await expect.poll(() => selector.textContent()).toBe('Engineering')
  await selector.press('Enter')
  await page.getByRole('menu').getByText('Design system', { exact: true }).click()
  await expect.poll(() => selector.evaluate(node => node === document.activeElement)).toBe(true)
  await expect.poll(() => selector.getAttribute('aria-expanded')).toBe('false')

  const avatar = header.getByRole('button', { name: 'Account menu' })
  await avatar.click()
  await header.getByRole('menuitem', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('heading', { name: 'Settings', exact: true })
  await settings.waitFor()
  expect(await page.getByRole('dialog', { name: 'Settings', exact: true }).count()).toBe(0)
  await page.keyboard.press('Escape')
  expect(await settings.isVisible()).toBe(true)
  await capture(page, 'settings-en-1440-light.png')
  await avatar.click()
  await header.getByRole('menuitem', { name: 'Plugins', exact: true }).click()
  await page.getByRole('heading', { name: 'Plugins', exact: true }).waitFor()
  await capture(page, 'plugins-en-1440-light.png')

  const workspaceRow = page.getByRole('treeitem', { name: 'Design system', exact: true })
  if (await workspaceRow.getAttribute('aria-expanded') !== 'true') await workspaceRow.click()
  await page.getByRole('treeitem').filter({ has: page.getByText('P07 review chat', { exact: true }) }).click()
  await page.getByRole('button', { name: 'Open right sidebar' }).click()
  await page.locator('[data-sidebar-right-open]').waitFor()
  await capture(page, 'right-panel-en-1440-light.png')
  const devtools = (url: URL) => url.pathname.endsWith('/inspector/devtools/devtools_app.html')
  await page.route(devtools, route => route.fulfill({ status: 404, body: 'Synthetic missing inspector page' }))
  await page.keyboard.press('ControlOrMeta+Shift+Period')
  const inspector = page.locator('[data-inspector-panel]')
  await inspector.getByText('Chrome DevTools could not load.', { exact: true }).waitFor()
  await capture(page, 'inspector-recovery-en-1440-light.png')
  await page.unrouteAll({ behavior: 'wait' })
  await inspector.getByRole('button', { name: 'Retry', exact: true }).click()
  await page.frameLocator('iframe[data-inspector-devtools]').getByRole('tab', { name: 'Console', exact: true }).waitFor()
  await capture(page, 'inspector-en-1440-light.png')
  await inspector.getByRole('button', { name: 'Collapse', exact: true }).click()
  expect(await inspector.isVisible()).toBe(false)
  expect(diagnostics.pageErrors).toEqual([])

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', colorScheme: 'dark', hasTouch: true, isMobile: true })
  await mobile.goto(scaffold.authenticatedUrl)
  const mobileAvatar = mobile.locator('[data-shell-header]').getByRole('button', { name: 'Меню аккаунта' })
  await mobileAvatar.tap()
  await mobile.getByRole('menuitem', { name: 'Настройки', exact: true }).tap()
  const mobileSettings = mobile.getByRole('heading', { name: 'Настройки', exact: true })
  const backToChat = mobile.getByRole('button', { name: 'Вернуться в чат', exact: true })
  await mobileSettings.waitFor()
  const mobileTitle = (await mobileSettings.boundingBox())!
  expect((await backToChat.boundingBox())!.y).toBeGreaterThanOrEqual(mobileTitle.y + mobileTitle.height)
  await capture(mobile, 'settings-ru-390-dark.png')
  await mobileAvatar.tap()
  await mobile.getByRole('menuitem', { name: 'Плагины', exact: true }).tap()
  await mobile.getByRole('heading', { name: 'Плагины', exact: true }).waitFor()
  await capture(mobile, 'plugins-ru-390-dark.png')
  expect(await mobile.locator('html').evaluate(node => node.scrollWidth)).toBe(390)

  await revealNavigationDrawer(mobile, 'ru')
  const mobileSelector = mobile.locator('[data-workspace-selector]')
  await mobileSelector.waitFor()
  await capture(mobile, 'sidebar-ru-390-dark.png')
  await mobile.keyboard.press('Escape')
  await mobileSelector.waitFor({ state: 'hidden' })
  await mobile.keyboard.press('ControlOrMeta+Shift+Period')
  const mobileInspector = mobile.locator('[data-inspector-panel]')
  const resize = mobileInspector.getByRole('separator', { name: 'Изменение размера панели инспектора NodeJS' })
  const initialHeight = Number(await resize.getAttribute('aria-valuenow'))
  await resize.press('ArrowUp')
  await expect.poll(async () => Number(await resize.getAttribute('aria-valuenow'))).toBe(initialHeight + 5)
  await mobile.frameLocator('iframe[data-inspector-devtools]').getByRole('tab', { name: 'Console', exact: true }).waitFor()
  await capture(mobile, 'inspector-ru-390-dark.png')
  await mobileInspector.getByRole('button', { name: 'Свернуть', exact: true }).tap()
  await mobileInspector.waitFor({ state: 'hidden' })

  const denied = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', colorScheme: 'dark' })
  const cleanUrl = new URL(scaffold.authenticatedUrl)
  cleanUrl.search = ''
  const response = await denied.goto(cleanUrl.href)
  expect(response?.status()).toBe(401)
  await denied.getByRole('heading', { name: 'Требуется доступ', exact: true }).waitFor()
  await capture(denied, 'unauthorized-ru-390-dark.png')
}, 180_000)
