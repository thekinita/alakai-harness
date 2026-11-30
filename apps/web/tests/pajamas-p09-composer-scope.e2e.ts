/** New chat placement through the served Web composer and the real Host registry. */
import { mkdir, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import type {} from '@alakai-harness/alakai-agent-default-model'
import { launchWebScaffold } from './scaffold.ts'
import { revealNavigationDrawer, seedNewSessionShortcut } from './support.ts'

it('confirms a registered project before opening its draft and leaves existing placement fixed', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
    replayFixture: fileURLToPath(new URL('../../../snapshots/web/plan-narrow-viewport/session.v3.jsonl', import.meta.url)),
    replayProvidersOnly: true,
  })
  onTestFinished(() => scaffold.close())
  await scaffold.ctx.agentDefaultModel.saveSelection({ provider: 'deepseek-official', model: 'deepseek-v4-flash-vision-exp' })
  const root = join(scaffold.workspaceCwd, 'Composer Scope')
  const target = join(root, 'Project alpha')
  const withheld = join(root, 'Project beta')
  await mkdir(target, { recursive: true })
  await mkdir(withheld)
  const workspace = await scaffold.ctx.workspaceRegistry.create(root, 'Composer Scope')
  const { project } = await scaffold.ctx.workspaceRegistry.addProject(workspace.id, target)
  await scaffold.ctx.workspaceRegistry.addProject(workspace.id, withheld)
  const sessionsBefore = (await scaffold.ctx.sessionPersistence.list()).map(({ header }) => header.id).sort()

  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 960 }, colorScheme: 'light' })
  await seedNewSessionShortcut(page)
  await page.goto(scaffold.authenticatedUrl)
  await revealNavigationDrawer(page, 'en')
  await page.locator('[data-workspace-selector]').getByRole('button', { name: /Choose workspace/ }).click()
  await page.getByRole('menuitem', { name: 'Composer Scope', exact: true }).click()
  const scope = page.locator('[data-draft-context]').getByRole('button', { name: /Choose working directory/ })
  await scope.waitFor()
  const contextRow = page.locator('[data-draft-context]')
  await expect.poll(() => contextRow.getByRole('button').count()).toBeGreaterThanOrEqual(2)
  const heading = page.locator('[data-phase="hero"] h1')
  const phrase = await heading.textContent()
  const start = page.getByRole('button', { name: 'Start a draft', exact: true })
  const choose = async (name: string) => {
    await scope.click()
    await page.getByRole('menuitem', { name, exact: true }).click()
  }

  const responseHeld = Promise.withResolvers<undefined>()
  const release = Promise.withResolvers<undefined>()
  const responseDelivered = Promise.withResolvers<undefined>()
  await page.route('**/api/workspace/inspectScope', async (route) => {
    try {
      const response = await route.fetch()
      responseHeld.resolve(undefined)
      await release.promise
      await route.fulfill({ response })
      responseDelivered.resolve(undefined)
    } catch (error) {
      responseHeld.reject(error)
      responseDelivered.reject(error)
    }
  }, { times: 1 })
  void responseDelivered.promise.catch(() => { /* The test observes the same rejection after release. */ })
  try {
    await choose('Project beta')
    await responseHeld.promise
    await expect.poll(() => start.count()).toBe(0)
    await page.keyboard.press('Escape')
    await start.waitFor()
    await choose('Project alpha')
    await expect.poll(() => scope.getAttribute('title')).toBe(target)
    release.resolve(undefined)
    await responseDelivered.promise
    expect(await scope.getAttribute('title')).toBe(target)
  } finally {
    release.resolve(undefined)
  }
  await rename(withheld, `${withheld}-unavailable`)
  await choose('Project beta')
  await page.getByRole('alert').filter({ hasText: 'Could not verify that directory.' }).waitFor()
  expect(await scope.getAttribute('title')).toBe(target)
  expect(await heading.textContent()).toBe(phrase)
  expect((await scaffold.ctx.sessionPersistence.list()).map(({ header }) => header.id).sort()).toEqual(sessionsBefore)
  const evidence = process.env.ALAKAI_P09_CAPTURE_DIR
  if (evidence) await page.screenshot({ path: join(evidence, 'composer-scope-refused-en-wide-light.png') })
  await page.keyboard.press('Escape')
  await start.click()
  const input = page.locator('[data-composer-input][contenteditable="true"]')
  await input.fill('First project line')
  await input.press('Shift+Enter')
  await input.pressSequentially('Second project line')
  await page.locator('input[type="file"]').setInputFiles({ name: 'project-note.txt', mimeType: 'text/plain', buffer: Buffer.from('draft') })
  const attachment = page.getByTitle('project-note.txt')
  await attachment.waitFor()
  const fixedScope = page.locator('[data-session-scope]')
  await expect.poll(() => fixedScope.getAttribute('title')).toBe(target)
  expect(await scope.count()).toBe(0)
  const sessionId = workspace.sessionIds[0]!
  const placement = await scaffold.ctx.workspaceRegistry.verifySessionPlacement(sessionId)
  expect(placement).toMatchObject({ kind: 'project', workspaceId: workspace.id, projectId: project.id, root: target })

  await page.keyboard.press('ControlOrMeta+Shift+Period')
  await scope.waitFor()
  expect(await scope.getAttribute('title')).toBe(root)
  expect(workspace.sessionIds).toEqual([sessionId])
  await choose('Project alpha')
  await expect.poll(() => scope.getAttribute('title')).toBe(target)
  await start.click()
  await attachment.waitFor()
  expect(await input.innerText()).toBe('First project line\nSecond project line')
  expect(workspace.sessionIds).toEqual([sessionId])
  const restoredPhrase = await heading.textContent()

  const attemptedPrompts: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path === '/api/session/prompt') attemptedPrompts.push(path)
  })
  await input.dispatchEvent('compositionstart', { data: '候補' })
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true, bubbles: true, cancelable: true })
  await input.dispatchEvent('compositionend', { data: '候補' })
  expect(attemptedPrompts).toEqual([])
  expect(await input.innerText()).toBe('First project line\nSecond project line')
  expect(await heading.textContent()).toBe(restoredPhrase)

  await page.setViewportSize({ width: 390, height: 844 })
  const model = page.getByRole('button', { name: /Select model/ })
  const permission = page.getByRole('button', { name: /Access mode/ })
  const send = page.getByRole('button', { name: 'Send message', exact: true })
  const [permissionBounds, modelBounds, sendBounds] = await Promise.all([permission.boundingBox(), model.boundingBox(), send.boundingBox()])
  expect(permissionBounds && modelBounds && sendBounds && permissionBounds.x < modelBounds.x && modelBounds.x < sendBounds.x).toBe(true)
  expect(await model.locator('svg[data-icon="dsw-icon-chevron-down-outline-regular"]').count()).toBe(1)
  await model.press('Enter')
  const modelMenu = page.getByRole('menu', { name: 'Model and reasoning effort', exact: true })
  const modelRow = modelMenu.getByRole('menuitem', { name: /^Model/ })
  await modelRow.waitFor()
  await modelMenu.getByRole('menuitemradio').first().waitFor()
  expect(await modelMenu.count()).toBe(1)
  expect(await input.innerText()).toBe('First project line\nSecond project line')
  if (evidence) await page.screenshot({ path: join(evidence, 'composer-model-en-390-light.png'), animations: 'disabled' })
  await modelRow.press('Enter')
  const modelView = page.getByRole('group', { name: 'Model and reasoning effort', exact: true })
  await modelView.getByRole('menuitemradio').first().waitFor()
  await page.keyboard.press('Escape')
  await modelRow.waitFor()
  await page.keyboard.press('Escape')
  await expect.poll(() => model.evaluate(node => document.activeElement === node)).toBe(true)
  expect(await heading.textContent()).toBe(restoredPhrase)
  await page.getByRole('button', { name: /Remove file project-note\.txt/ }).press('Enter')
  await attachment.waitFor({ state: 'detached' })
  await expect.poll(() => input.evaluate(node => node === document.activeElement)).toBe(true)
  expect(await input.innerText()).toBe('First project line\nSecond project line')
}, 120_000)
