/** The completed answer offers creation through a propose_action card; choosing a location does not start it. */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import type {} from '@alakai-harness/alakai-subagent'
import { pluginRecordOf } from '@alakai-harness/alakai-session'
import {
  acknowledgeReloadConnectionLoss, assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  fixtureUserPrompts, launchWebScaffold, readPersistedEvents, watchConsole, type WebScaffold,
} from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage } from './support.ts'
import { actionCardWeb, captureActionCard, expectCardFits, openRecordedActionTurn, setActionCardTheme } from './action-card-test-support.ts'

const directory = fileURLToPath(new URL('../../../snapshots/web/creation-recommendations', import.meta.url))
const fixture = join(directory, 'session.v4.jsonl')

describe('creation recommendation after an explicit wish', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page

  beforeAll(async () => {
    scaffold = await launchWebScaffold({ ...actionCardWeb, replayFixture: fixture, compareReplaySession: process.platform === 'win32' ? false : 'read-only',
    })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
  })
  afterAll(async () => { await browser?.close(); await scaffold?.close() })

  it('shows one card below the answer, lets the user change location, and restores a dismissal', async () => {
    const tripwire = watchConsole(page)
    await page.setViewportSize({ width: 620, height: 900 })
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
    const [session] = await scaffold.ctx.sessionPersistence.list()
    expect(session).toBeDefined()
    const sessionUrl = new URL(scaffold.authenticatedUrl)
    sessionUrl.searchParams.set('session', session!.header.id)
    const input = page.locator('[data-composer-input]').first()
    const card = page.locator('[data-action-card]')
    expect(await card.count()).toBe(0)
    const settled = scaffold.whenTurnSettled()
    await input.fill(fixtureUserPrompts(await readFile(fixture, 'utf8'))[0]!)
    await input.press('Enter')
    await settled
    await card.waitFor({ state: 'visible' })
    expect(await card.count()).toBe(1)
    expect(await page.locator('[data-turn-tail] [data-action-card]').count()).toBe(1)
    const answer = page.getByText('I can create a persistent counter with increment and reset controls. Choose its location below.', { exact: true })
    const answerBox = await answer.boundingBox()
    const cardBox = await card.boundingBox()
    expect(answerBox).not.toBeNull()
    expect(cardBox!.y).toBeGreaterThanOrEqual(answerBox!.y + answerBox!.height)
    expect(await card.getByRole('button', { name: 'Create', exact: true }).isEnabled()).toBe(true)
    await setActionCardTheme(page, 'en', 'light')
    await page.setViewportSize({ width: 390, height: 844 })
    await expectCardFits(card)
    await card.scrollIntoViewIfNeeded()
    await captureActionCard(page, 'creation-en-390-light')
    await page.setViewportSize({ width: 620, height: 900 })
    await compareOrRefreshGolden(join(directory, 'offered.expected.md'), await captureStableAria(page, '[data-action-card]', scaffold.workspaceCwd), scaffold.mode)
    const info = card.getByRole('button', { name: 'How creation works and token usage', exact: true })
    expect(await info.getAttribute('aria-expanded')).toBe('true')
    expect(await card.getByRole('note').innerText()).toContain('large number of tokens')
    await info.focus()
    await info.press('Space')
    expect(await card.getByRole('note').count()).toBe(0)
    const infoWarnings = tripwire.warnings.length
    await page.goto(sessionUrl.href, { waitUntil: 'load' })
    await card.waitFor({ state: 'visible' })
    acknowledgeReloadConnectionLoss(tripwire, infoWarnings)
    expect(await info.getAttribute('aria-expanded')).toBe('false')
    await info.focus()
    await info.press('Enter')
    expect(await info.getAttribute('aria-expanded')).toBe('true')
    expect(await card.getByRole('note').innerText()).toContain('large number of tokens')
    expect(await card.getByRole('note').innerText()).toContain('keep chatting here')
    expect(await card.getByRole('button', { name: 'Create', exact: true }).isEnabled()).toBe(true)
    expect(await card.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    await compareOrRefreshGolden(join(directory, 'info.expected.md'), await captureStableAria(page, '[data-action-card]', scaffold.workspaceCwd), scaffold.mode)
    await info.press('Space')
    expect(await info.getAttribute('aria-expanded')).toBe('false')
    expect(await card.getByRole('note').count()).toBe(0)
    const expand = card.getByRole('button', { name: 'Show more', exact: true })
    const plan = page.locator(`[id="${await expand.getAttribute('aria-controls')}"]`)
    const compactHeight = await plan.evaluate(element => element.clientHeight)
    const previewText = await plan.innerText()
    expect(previewText.endsWith('…')).toBe(true)
    // The preview keeps about 260 Latin-letter widths before the ellipsis; a trailing space may be trimmed.
    const previewLength = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(previewText)).length
    expect(previewLength).toBeGreaterThan(200)
    expect(previewLength).toBeLessThanOrEqual(261)
    await expand.click()
    expect(await plan.evaluate(element => element.clientHeight)).toBeGreaterThan(compactHeight)
    expect(await card.getByRole('button', { name: 'Create', exact: true }).isEnabled()).toBe(true)
    await compareOrRefreshGolden(join(directory, 'expanded.expected.md'), await captureStableAria(page, '[data-action-card]', scaffold.workspaceCwd), scaffold.mode)
    await card.getByRole('button', { name: 'Show less', exact: true }).click()
    const location = card.getByRole('button', { name: 'Add to: Right sidebar', exact: true })
    await location.press('Enter')
    expect(await page.getByRole('menuitem').count()).toBe(4)
    expect(await page.getByRole('menu').evaluate(element => element.contains(document.activeElement))).toBe(true)
    await compareOrRefreshGolden(join(directory, 'location-menu.expected.md'), await captureStableAria(page, '[role="menu"]', scaffold.workspaceCwd), scaffold.mode)
    await page.getByRole('menuitem').first().press('Escape')
    expect(await page.getByRole('menu').count()).toBe(0)
    expect(await location.evaluate(element => element === document.activeElement)).toBe(true)
    expect(await location.evaluate(element => element.matches(':focus-visible'))).toBe(true)
    await location.click()
    await page.getByRole('menuitem', { name: /Write your own/ }).click()
    const custom = card.getByRole('textbox', { name: 'Where should it appear?', exact: true })
    expect(await card.getByRole('button', { name: 'Create', exact: true }).isEnabled()).toBe(false)
    await custom.fill('A left sidebar entry that opens a full-page calendar')
    expect(await card.getByRole('button', { name: 'Create', exact: true }).isEnabled()).toBe(true)
    await compareOrRefreshGolden(join(directory, 'custom-location.expected.md'), await captureStableAria(page, '[data-action-card]', scaffold.workspaceCwd), scaffold.mode)
    await card.getByRole('button', { name: 'Add to: Write your own', exact: true }).click()
    await page.getByRole('menuitem', { name: /Session tab/ }).click()
    expect(await card.getByRole('button', { name: 'Add to: Session tab', exact: true }).isVisible()).toBe(true)
    expect(await custom.count()).toBe(0)
    await compareOrRefreshGolden(join(directory, 'options.expected.md'), await captureStableAria(page, '[data-action-card]', scaffold.workspaceCwd), scaffold.mode)
    expect(await card.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    await card.getByRole('button', { name: 'Not now', exact: true }).press('Enter')
    await card.getByRole('status').getByText('Dismissed', { exact: true }).waitFor()
    const warnings = tripwire.warnings.length
    await page.reload({ waitUntil: 'load' })
    await card.getByRole('status').getByText('Dismissed', { exact: true }).waitFor()
    acknowledgeReloadConnectionLoss(tripwire, warnings)
    expect(await card.getByRole('button', { name: 'Create', exact: true }).count()).toBe(0)
    expect(await card.getByRole('button', { name: 'Show more', exact: true }).isVisible()).toBe(true)
    expect((await scaffold.ctx.pluginManager.listBundles()).some(bundle => bundle.name.startsWith('@alakai-local/view-'))).toBe(false)
    await compareOrRefreshGolden(join(directory, 'dismissed.expected.md'), await captureStableAria(page, '[data-action-card]', scaffold.workspaceCwd), scaffold.mode)
    const statusSettled = scaffold.whenTurnSettled()
    await input.fill(fixtureUserPrompts(await readFile(fixture, 'utf8'))[1]!)
    await input.press('Enter')
    await statusSettled
    await page.getByText('The counter proposal was dismissed. Creation never started.', { exact: true }).waitFor()
    expect(await card.count()).toBe(1)
    expect(await card.getByRole('button', { name: 'Create', exact: true }).count()).toBe(0)
    // On Windows the surrounding Host skill and shell catalogs differ from the recording.
    const events = await readPersistedEvents(scaffold, session!.header.id)
    const proposals = events.filter(event => event.type === 'tool/call').filter(event => event.data.name === 'propose_action')
    expect(proposals).toHaveLength(1)
    const decisions = events.map(pluginRecordOf).filter(record => record?.type === 'plugin:action-cards/decision')
    expect(decisions.map(record => record?.data)).toEqual([{
      callId: proposals[0]!.data.callId, action: 'create_personalized_page', phase: 'dismissed', data: { slot: 'page' },
    }])
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
    if (scaffold.mode === 'replay') await assertFixtureInventory(directory, [
      'session.v4.jsonl', 'offered.expected.md', 'info.expected.md', 'expanded.expected.md', 'options.expected.md', 'dismissed.expected.md', 'location-menu.expected.md', 'custom-location.expected.md', 'system-prompt.expected.md', 'tool-schemas.expected.json',
    ])
  })
})

it('creates, removes and restores the selected page through the real profile manager', async () => {
  const scaffold = await launchWebScaffold({ ...actionCardWeb, compareReplaySession: false })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  const creation = Promise.withResolvers<void>()
  const generate = vi.spyOn(scaffold.ctx.subagents, 'startActivation').mockImplementation(async (spec) => {
    const request = spec.prompt.find(block => block.type === 'text')
    if (request === undefined || spec.cwd === undefined || spec.childId === undefined) throw new Error('Creator request is incomplete')
    const { packageName, location } = JSON.parse(request.text) as { packageName: string; location: string }
    expect(location).toBe('page')
    await writeFile(join(spec.cwd, 'package.json'), JSON.stringify({
      name: packageName, version: '1.0.0', type: 'module', main: './index.js', exports: { '.': './index.js' },
      alakai: { bundle: { patch: './cordis.patch.yml' } },
    }))
    await writeFile(join(spec.cwd, 'cordis.patch.yml'), JSON.stringify([{ insert: [{ id: packageName + ':page', name: packageName }] }]))
    await writeFile(join(spec.cwd, 'index.js'), 'export function apply() {}\n')
    return { childId: spec.childId, name: 'creator', dispose: async () => creation.resolve(),
      result: creation.promise.then(() => ({ output: [], stopReason: 'completed' as const, structured: { ready: true } })) }
  })
  const sessionId = await openRecordedActionTurn(scaffold, page, fixture, 'p12-create-page')
  const card = page.locator('[data-action-card]')
  await setActionCardTheme(page, 'en', 'dark')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await card.getByRole('button', { name: 'Add to: Right sidebar', exact: true }).press('Enter')
  await page.getByRole('menuitem', { name: /Session tab/ }).click()
  await card.getByRole('button', { name: 'Create', exact: true }).press('Enter')
  await card.getByRole('status').getByText('Creating in the background', { exact: true }).waitFor()
  await expect.poll(() => generate.mock.calls.length).toBe(1)
  await expectCardFits(card)
  await card.scrollIntoViewIfNeeded()
  await captureActionCard(page, 'creation-en-wide-dark-pending')
  creation.resolve()
  const installed = card.getByRole('status').getByText('Installed', { exact: true })
  await installed.waitFor()
  const bundle = (await scaffold.ctx.pluginManager.listBundles()).find(item => item.name.startsWith('@alakai-local/view-'))
  expect(bundle).toMatchObject({ installed: true, enabled: true })
  const name = bundle!.name
  await card.getByRole('button', { name: 'Undo', exact: true }).press('Enter')
  await card.getByRole('status').getByText('Removed', { exact: true }).waitFor()
  expect((await scaffold.ctx.pluginManager.listBundles()).find(item => item.name === name)?.installed).not.toBe(true)
  await card.getByRole('button', { name: 'Restore', exact: true }).press('Enter')
  await installed.waitFor()
  expect(generate).toHaveBeenCalledOnce()
  expect((await scaffold.ctx.pluginManager.listBundles()).find(item => item.name === name)).toMatchObject({ installed: true, enabled: true })
  await page.reload()
  await installed.waitFor()
  await card.scrollIntoViewIfNeeded()
  await captureActionCard(page, 'creation-en-wide-dark-restored')
  const decisions = (await readPersistedEvents(scaffold, sessionId)).map(pluginRecordOf)
    .filter(record => record?.type === 'plugin:action-cards/decision')
  expect(decisions.at(-1)?.data).toMatchObject({ phase: 'installed', data: { slot: 'page', bundleName: name } })
}, 180_000)
