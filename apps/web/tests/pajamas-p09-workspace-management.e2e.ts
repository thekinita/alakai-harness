/** Built Web Workspace management through the selector while its Session list is flat. */
import { mkdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold, readPersistedEvents, seedSession } from './scaffold.ts'
import { revealNavigationDrawer } from './support.ts'

it('renames and removes a registered Workspace from the selector without changing its Session history', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
  })
  onTestFinished(() => scaffold.close())
  const path = join(scaffold.workspaceCwd, 'long-workspace-directory-for-the-management-menu')
  const title = 'Workspace with a long title that remains available in the compact management menu'
  await mkdir(path)
  const workspace = await scaffold.ctx.workspaceRegistry.create(path, title)
  const recording = await readFile(new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url), 'utf8')
  const sessionId = await seedSession({ ...scaffold, workspaceCwd: path }, recording, 'p09-managed-history')
  await workspace.attachSession(sessionId)
  const originalEvents = await readPersistedEvents(scaffold, sessionId)
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 390, height: 844 }, colorScheme: 'light' })
  await page.goto(scaffold.authenticatedUrl)
  await revealNavigationDrawer(page, 'en')
  const trigger = page.locator('[data-workspace-selector]').getByRole('button', { name: /Choose workspace/ })
  await trigger.click()
  await page.getByRole('menuitem', { name: title, exact: true }).click()
  await trigger.getByText(title, { exact: true }).waitFor()
  await revealNavigationDrawer(page, 'en')
  await page.getByRole('button', { name: 'View options' }).click()
  await page.getByRole('menuitem', { name: 'In one list' }).click()
  const manage = async () => {
    await revealNavigationDrawer(page, 'en')
    await trigger.press('Enter')
    await page.getByRole('menuitem', { name: 'Manage workspace', exact: true }).click()
  }

  await manage()
  const evidence = process.env.ALAKAI_P09_CAPTURE_DIR
  if (evidence) await page.screenshot({ path: join(evidence, 'workspace-management-en-390-light.png') })
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Rename workspace' })
  const name = dialog.getByRole('textbox', { name: 'Workspace name' })
  expect(await name.inputValue()).toBe(title)
  await page.route('**/api/workspace/rename', route => route.fulfill({ status: 503, body: 'Unavailable' }), { times: 1 })
  await name.fill('Renamed from the selector')
  await name.press('Enter')
  await dialog.getByRole('alert').waitFor()
  expect(await name.inputValue()).toBe('Renamed from the selector')
  expect(scaffold.ctx.workspaceRegistry.get(workspace.id)?.title).toBe(title)
  await name.press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await trigger.getByText('Renamed from the selector', { exact: true }).waitFor()

  await manage()
  await page.getByRole('menuitem', { name: 'Delete workspace', exact: true }).click()
  const deletion = page.getByRole('dialog', { name: 'Delete workspace' })
  await deletion.getByText(/Recover chat history/).waitFor()
  await deletion.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(scaffold.ctx.workspaceRegistry.get(workspace.id)).toBeDefined()
  await manage()
  await page.getByRole('menuitem', { name: 'Delete workspace', exact: true }).click()
  await deletion.getByRole('button', { name: 'Delete workspace', exact: true }).click()
  await deletion.waitFor({ state: 'hidden' })
  await expect.poll(() => scaffold.ctx.workspaceRegistry.get(workspace.id)).toBeUndefined()
  expect((await stat(path)).isDirectory()).toBe(true)
  expect(await readPersistedEvents(scaffold, sessionId)).toEqual(originalEvents)
  await page.getByText(/Your last workspace is unavailable/).waitFor()
}, 90_000)

it('creates a folder from Add at a long path and keeps the picker usable after cancellation and failure', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
  })
  onTestFinished(() => scaffold.close())
  const parent = join(scaffold.workspaceCwd, 'workspace-with-a-long-parent-folder-name', 'another-long-directory-name-for-the-narrow-picker')
  await mkdir(join(parent, 'Existing folder'), { recursive: true })
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 390, height: 844 }, colorScheme: 'dark' })
  await page.goto(scaffold.authenticatedUrl)
  await revealNavigationDrawer(page, 'en')
  const add = page.locator('[data-workspace-selector]').getByRole('button', { name: 'Add workspace', exact: true })
  await add.press('Enter')
  const picker = page.getByRole('dialog', { name: 'Select Workspace Directory' })
  await picker.getByRole('button', { name: 'Edit path' }).click()
  const path = picker.getByRole('textbox', { name: 'Edit path' })
  await path.fill(parent)
  await path.press('Enter')
  const launchCreate = picker.getByRole('button', { name: 'New folder', exact: true })
  await launchCreate.click()
  const create = page.getByRole('dialog', { name: 'New folder', exact: true })
  const name = create.getByRole('textbox', { name: 'Folder name' })
  await expect.poll(() => name.evaluate(node => node === document.activeElement)).toBe(true)
  await name.fill('Abandoned folder')
  await name.press('Escape')
  await create.waitFor({ state: 'hidden' })
  await expect.poll(() => launchCreate.evaluate(node => node === document.activeElement)).toBe(true)
  await launchCreate.press('Enter')
  await name.fill('Existing folder')
  await name.press('Enter')
  await create.getByRole('alert').waitFor()
  expect(await name.inputValue()).toBe('Existing folder')
  const evidence = process.env.ALAKAI_P09_CAPTURE_DIR
  if (evidence) await page.screenshot({ path: join(evidence, 'add-folder-conflict-en-390-dark.png') })
  await name.fill('Created in Web')
  await name.press('Enter')
  await create.waitFor({ state: 'hidden' })
  const created = join(parent, 'Created in Web')
  expect((await stat(created)).isDirectory()).toBe(true)
  const beforeSessions = await scaffold.ctx.sessionPersistence.list()
  await picker.getByRole('button', { name: 'Open', exact: true }).click()
  await page.getByRole('button', { name: 'Start a draft', exact: true }).waitFor()
  expect(scaffold.ctx.workspaceRegistry.list().some(workspace => workspace.path === created)).toBe(true)
  expect(await scaffold.ctx.sessionPersistence.list()).toEqual(beforeSessions)
}, 90_000)
