/** Built Web search for a bounded real page, partial content and cancellation. */
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import type { WorkspaceSessionSearchValue } from '@alakai-harness/alakai-api-session-controller/types'
import { launchWebScaffold, seedSession } from './scaffold.ts'
import { newEnglishPage, revealNavigationDrawer } from './support.ts'

it('reports bounded Workspace results and retries partial search on the real header', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./fixtures/pajamas-p08-search.patch.yml', import.meta.url)),
  })
  onTestFinished(() => scaffold.close())
  const path = join(scaffold.workspaceCwd, 'Ranked P08')
  await mkdir(path)
  const workspace = await scaffold.ctx.workspaceRegistry.create(path, 'Ranked P08')
  const recording = await readFile(new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url), 'utf8')
  for (const title of ['P08 ranked', 'P08 ranked prefix']) {
    const id = await seedSession({ ...scaffold, workspaceCwd: path }, recording, title.toLowerCase().replaceAll(' ', '-'))
    await workspace.attachSession(id)
    await scaffold.ctx.sessionController.rename({ sessionId: id, title })
  }
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  await page.goto(scaffold.authenticatedUrl)
  await revealNavigationDrawer(page, 'en')
  const selector = page.locator('[data-workspace-selector]').getByRole('button', { name: /Choose workspace/ })
  await selector.click()
  await page.getByRole('menuitem', { name: 'Ranked P08', exact: true }).click()
  await selector.getByText('Ranked P08', { exact: true }).waitFor()
  const headerSearch = page.locator('[data-search-root]').getByRole('button', { name: 'Search', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Search', exact: true })
  const query = dialog.getByRole('combobox', { name: 'Search' })
  const options = dialog.getByRole('option')
  const more = dialog.getByText('More results available', { exact: true })
  const search = async (text: string): Promise<void> => {
    await query.fill(text)
    await query.press('Enter')
  }
  await headerSearch.click()
  await search('P08 ranked')
  await more.waitFor()
  expect(await options.count()).toBe(1)
  expect(await options.first().locator('span').textContent()).toBe('P08 ranked')

  const endpoint = '**/api/session/searchWorkspace'
  await page.route(endpoint, async route => {
    const response = await route.fetch()
    const envelope = await response.json() as { result: { ok: true; value: WorkspaceSessionSearchValue } }
    const { items } = envelope.result.value
    const value = { status: 'partial', items, error: 'content-unavailable' } satisfies WorkspaceSessionSearchValue
    await route.fulfill({ response, json: { ...envelope, result: { ...envelope.result, value } } })
  }, { times: 1 })
  await search('ranked')
  await dialog.getByText('Chat content is unavailable. Showing matches from chat details.', { exact: true }).waitFor()
  expect(await options.count()).toBe(1)
  expect(await more.count()).toBe(0)
  await dialog.getByRole('button', { name: 'Retry', exact: true }).click()
  await more.waitFor()
  expect(await dialog.getByRole('alert').count()).toBe(0)

  const held = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const delivered = Promise.withResolvers<void>()
  void delivered.promise.catch(() => {})
  await page.route(endpoint, async route => {
    try {
      const response = await route.fetch()
      held.resolve()
      await release.promise
      await route.fulfill({ response })
      delivered.resolve()
    } catch (error: unknown) {
      held.reject(error)
      delivered.reject(error)
    }
  }, { times: 1 })
  try {
    await search('prefix')
    await held.promise
    await query.press('Escape')
    release.resolve()
    await delivered.promise
    expect(await dialog.count()).toBe(0)
    expect(await headerSearch.evaluate(node => document.activeElement === node)).toBe(true)
  } finally {
    release.resolve()
  }
}, 120_000)
