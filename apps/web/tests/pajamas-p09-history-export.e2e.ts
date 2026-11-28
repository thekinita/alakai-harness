/** Inspect and export the same durable Session through the assembled Web profile. */
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold, readPersistedEvents, seedSession } from './scaffold.ts'
import { openWebFixtureChat, selectWebFixtureWorkspace } from './support.ts'

it('inspects recorded events by keyboard and exports the original log through both entry points', async () => {
  const scaffold = await launchWebScaffold({})
  onTestFinished(() => scaffold.close())
  const workspaceCwd = join(scaffold.workspaceCwd, 'history-export')
  await mkdir(workspaceCwd)
  const workspace = await scaffold.ctx.workspaceRegistry.create(workspaceCwd, 'History export workspace')
  const recording = await readFile(new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url), 'utf8')
  const sessionId = await seedSession({ ...scaffold, workspaceCwd }, recording, 'p09-history-export')
  await workspace.attachSession(sessionId)
  const title = 'P09 control recording'
  await scaffold.ctx.sessionController.rename({ sessionId, title })
  await expect.poll(async () => (await readPersistedEvents(scaffold, sessionId))
    .findLast(event => event.type === 'session/title')?.data.title).toBe(title)
  const sourceEvents = await readPersistedEvents(scaffold, sessionId)
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 960 }, colorScheme: 'light' })
  await page.goto(scaffold.authenticatedUrl)
  await selectWebFixtureWorkspace(page, 'History export workspace')
  await openWebFixtureChat(page, title)
  await page.getByText(/Use the bash tool to run exactly/).waitFor()

  const evidence = process.env.ALAKAI_P09_CAPTURE_DIR
  if (evidence) await page.screenshot({ path: join(evidence, 'chat-en-1440-light.png') })
  await page.getByRole('tab', { name: 'Trajectory', exact: true }).click()
  const plot = page.getByLabel('Timeline overview; drag horizontally to focus events')
  await plot.waitFor()
  await plot.press('ArrowRight')
  await plot.press('Shift+ArrowRight')
  const focused = page.locator('tr[data-timeline-focus="outside"]')
  await expect.poll(() => focused.count()).toBeGreaterThan(0)
  const domain = page.locator('[data-timeline-domain]')
  const zoom = () => domain.evaluate(node => getComputedStyle(node).getPropertyValue('--trajectory-domain-width'))
  expect(await zoom()).toBe('100%')
  await plot.press('Equal')
  await expect.poll(zoom).not.toBe('100%')
  await plot.press('Alt+ArrowRight')
  await plot.press('Minus')
  await expect.poll(zoom).toBe('100%')
  await plot.press('Escape')
  await expect.poll(() => focused.count()).toBe(0)
  await plot.press('Enter')
  const details = page.getByRole('complementary', { name: 'Event details' })
  await details.waitFor()
  if (evidence) await page.screenshot({ path: join(evidence, 'trajectory-details-en-1440-light.png') })
  await details.getByRole('button', { name: 'Close details' }).click()
  await page.locator('tr[data-kind="user"]').filter({ hasText: 'Use the bash tool to run exactly' }).first().click()
  const summary = details.getByRole('tab', { name: 'Summary', exact: true })
  const raw = details.getByRole('tab', { name: 'Raw', exact: true })
  await summary.click()
  await expect.poll(() => summary.getAttribute('aria-selected')).toBe('true')
  await raw.click()
  await expect.poll(() => raw.getAttribute('aria-selected')).toBe('true')
  await details.getByText(/Use the bash tool to run exactly/).last().waitFor()
  await details.getByRole('button', { name: 'Close details' }).click()
  expect(await readPersistedEvents(scaffold, sessionId)).toEqual(sourceEvents)

  const more = page.getByRole('button', { name: 'More actions', exact: true })
  const selectAction = async (action: string) => {
    await more.click()
    await page.getByRole('menuitem', { name: action, exact: true }).click()
  }
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const markdown = page.waitForResponse(response => new URL(response.url()).pathname === '/api/session.markdown')
  await selectAction('Copy Session as Markdown')
  const markdownResponse = await markdown
  expect(markdownResponse.ok()).toBe(true)
  const copied = await markdownResponse.text()
  expect(copied).toContain('Use the bash tool to run exactly')
  await page.getByText('Session copied as Markdown.', { exact: true }).waitFor()
  expect((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n')).toBe(copied)
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: () => Promise.reject(new Error('fixture clipboard refused')) })
  })
  await selectAction('Copy Session as Markdown')
  await page.getByText('Could not write to the clipboard. Check clipboard permission and try again.', { exact: true }).waitFor()

  const route = '**/api/session.export?*'
  const held = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const settled = Promise.withResolvers<void>()
  const downloads: string[] = []
  page.on('download', download => { downloads.push(download.suggestedFilename()) })
  await page.route(route, async intercepted => {
    expect(intercepted.request().method()).toBe('HEAD')
    held.resolve()
    await release.promise
    try { await intercepted.abort() } catch (error) {
      if (!String(error).includes('Route is already handled')) throw error
    } finally { settled.resolve() }
  }, { times: 1 })
  try {
    await selectAction('Download session log')
    await held.promise
    const preparation = page.getByRole('dialog', { name: 'Exporting session', exact: true })
    await preparation.getByRole('status').waitFor()
    if (evidence) await page.screenshot({ path: join(evidence, 'export-pending-en-1440-light.png'), animations: 'disabled' })
    await preparation.getByRole('button', { name: 'Cancel download', exact: true }).click()
    await preparation.waitFor({ state: 'hidden' })
  } finally {
    release.resolve()
  }
  await settled.promise
  expect(downloads).toEqual([])
  await page.route(route, intercepted => intercepted.fulfill({ status: 503 }), { times: 1 })
  await selectAction('Download session log')
  const error = page.getByRole('dialog', { name: 'Session export failed', exact: true })
  await error.getByRole('alert').waitFor()
  const next = page.waitForEvent('download')
  await error.getByRole('button', { name: 'Try again', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toContain(sessionId)
  const entries = unzipSync(await readFile(await download.path()))
  const log = Object.entries(entries).find(([name]) => /session\.v\d+\.jsonl$/.test(name))
  if (log === undefined) throw new Error('The ZIP is missing its root Session log')
  const [header, ...archivedEvents] = strFromU8(log[1]).trimEnd().split('\n')
  expect(JSON.parse(header!)).toMatchObject({ id: sessionId })
  expect(archivedEvents.map(line => JSON.parse(line))).toEqual(sourceEvents)
  expect(downloads).toEqual([download.suggestedFilename()])
  expect(await readPersistedEvents(scaffold, sessionId)).toEqual(sourceEvents)
  await page.getByRole('dialog', { name: 'Session download started' }).getByText('Close', { exact: true }).click()

  await page.getByRole('tab', { name: 'Chat', exact: true }).click()
  const input = page.locator('[data-composer-input][contenteditable="true"]')
  const slash = page.waitForEvent('download')
  await input.fill('/export')
  await input.press('Enter')
  const slashDownload = await slash
  expect(slashDownload.suggestedFilename()).toBe(download.suggestedFilename())
  expect(downloads).toHaveLength(2)
  await page.getByRole('dialog', { name: 'Session download started' }).getByText('Close', { exact: true }).click()

  await scaffold.ctx.settings.update('locale', { preference: 'ru' })
  await scaffold.ctx.settings.update('ui-theme', { preference: 'dark' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => page.locator('html').getAttribute('lang')).toBe('ru')
  await expect.poll(() => page.locator('body').getAttribute('data-ds-dark-theme')).not.toBeNull()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  if (evidence) await page.screenshot({ path: join(evidence, 'chat-ru-390-dark.png'), animations: 'disabled' })
  await page.getByRole('tab', { name: 'Траектория', exact: true }).click()
  await page.locator('[data-timeline-domain]').waitFor()
  const toolsLabel = page.getByRole('region', { name: 'Хронология траектории' }).getByText('Инструменты', { exact: true })
  expect(await toolsLabel.evaluate(node => {
    const text = document.createRange()
    text.selectNodeContents(node)
    const content = text.getBoundingClientRect()
    const lane = node.parentElement!.getBoundingClientRect()
    return content.left >= lane.left && content.right <= lane.right
  })).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  if (evidence) await page.screenshot({ path: join(evidence, 'trajectory-ru-390-dark.png'), animations: 'disabled' })
  await page.route(route, intercepted => intercepted.fulfill({ status: 503 }), { times: 1 })
  await page.getByRole('button', { name: 'Другие действия', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Скачать журнал сеанса', exact: true }).click()
  const localizedError = page.getByRole('dialog', { name: 'Экспорт сеанса не удался', exact: true })
  await localizedError.getByRole('alert').waitFor()
  await localizedError.getByRole('button', { name: 'Повторить', exact: true }).waitFor()
  if (evidence) await page.screenshot({ path: join(evidence, 'export-error-ru-390-dark.png'), animations: 'disabled' })
  await localizedError.getByRole('button', { name: 'Закрыть', exact: true }).last().click()
}, 120_000)
