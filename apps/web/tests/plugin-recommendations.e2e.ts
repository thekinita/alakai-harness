/** Replay model output through the shipped Web profile and decide its real propose_action card. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { pluginRecordOf } from '@alakai-harness/alakai-session'
import type {} from '@alakai-harness/alakai-plugin-manager'
import {
  acknowledgeReloadConnectionLoss, assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  fixtureUserPrompts, launchWebScaffold, readPersistedEvents, watchConsole, type WebScaffold,
} from './scaffold.ts'
import { connectFreshWorkspace, expandOwningTurnProcess, newEnglishPage, RU_BROWSER_LOCALE } from './support.ts'
import { actionCardWeb, captureActionCard, expectCardFits, openRecordedActionTurn, setActionCardTheme } from './action-card-test-support.ts'

const directory = fileURLToPath(new URL('../../../snapshots/web/plugin-recommendations', import.meta.url))
const fixture = join(directory, 'session.v4.jsonl')
const voiceBundle = '@alakai-harness/alakai-experimental-voice-input-bundle'

describe('official plugin recommendation in a conversation', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let restoreCatalog: (() => void) | undefined

  beforeAll(async () => {
    scaffold = await launchWebScaffold({ ...actionCardWeb, replayFixture: fixture, compareReplaySession: process.platform === 'win32' ? false : 'read-only',
    })
    // The recorded conversation exercises voice input; unrelated installed plugins vary by Host.
    // Keep the real inventory read so accidental enablement still changes the observed selection.
    const listBundles = scaffold.ctx.pluginManager.listBundles.bind(scaffold.ctx.pluginManager)
    const catalog = vi.spyOn(scaffold.ctx.pluginManager, 'listBundles')
      .mockImplementation(async () => (await listBundles()).filter(bundle => bundle.name === voiceBundle))
    restoreCatalog = () => { catalog.mockRestore() }
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
  })

  afterAll(async () => {
    try { await browser?.close() } finally {
      try { await scaffold?.close() } finally { restoreCatalog?.() }
    }
  })

  it('offers the propose_action call as one card below the answer, and reports a dismissal on the next request', async () => {
    const tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
    const input = page.locator('[data-composer-input]').first()
    const settled = scaffold.whenTurnSettled()
    const prompts = fixtureUserPrompts(await readFile(fixture, 'utf8'))
    await input.fill(prompts[0]!)
    await input.press('Enter')
    const sessionId = await settled
    const card = page.locator('[data-action-card]')
    await card.waitFor({ state: 'visible' })
    expect(await card.count()).toBe(1)
    expect(await page.locator('[data-turn-tail] [data-action-card][data-action="enable_official_plugin"]').count()).toBe(1)
    const answer = page.getByText('Voice input transcribes your recordings locally into the composer. You can enable it below.', { exact: true })
    const answerBox = await answer.boundingBox()
    const cardBox = await card.boundingBox()
    expect(answerBox).not.toBeNull()
    expect(cardBox!.y).toBeGreaterThanOrEqual(answerBox!.y + answerBox!.height)
    expect(await page.getByText('enable_official_plugin').count()).toBe(0)
    await card.getByText('Voice input', { exact: true }).waitFor()
    expect(await card.getByRole('button', { name: 'Enable', exact: true }).isEnabled()).toBe(true)
    expect((await scaffold.ctx.pluginManager.listBundles()).find(bundle => bundle.name === voiceBundle)?.enabled).toBe(false)
    await compareOrRefreshGolden(join(directory, 'offered.expected.md'), await captureStableAria(page, '[data-action-card]', scaffold.workspaceCwd), scaffold.mode)
    const proposalRow = page.locator('[data-tool="propose_action"][data-state="ok"]')
    await proposalRow.waitFor({ state: 'attached' })
    await expandOwningTurnProcess(page, proposalRow)
    await proposalRow.getByText('Proposed', { exact: true }).waitFor()
    await compareOrRefreshGolden(join(directory, 'proposal.expected.md'), await captureStableAria(page, '[data-tool="propose_action"]', scaffold.workspaceCwd), scaffold.mode)
    await page.getByRole('tab', { name: 'Trajectory', exact: true }).click()
    await page.getByRole('toolbar', { name: 'Trajectory toolbar' }).waitFor()
    await page.getByRole('tab', { name: 'Chat', exact: true }).click()
    await card.waitFor()
    await page.setViewportSize({ width: 620, height: 900 })
    expect(await card.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    await card.getByRole('button', { name: 'Not now', exact: true }).click()
    await card.getByRole('status').getByText('Dismissed', { exact: true }).waitFor()
    const warnings = tripwire.warnings.length
    await page.reload({ waitUntil: 'load' })
    await page.locator('[data-search-root]').getByRole('button', { name: 'Search', exact: true }).click()
    const search = page.getByRole('combobox', { name: 'Search', exact: true })
    await search.fill(prompts[0]!)
    await search.press('Enter')
    await page.getByRole('option').filter({ hasText: 'I want to dictate long' }).click()
    await card.getByRole('status').getByText('Dismissed', { exact: true }).waitFor()
    acknowledgeReloadConnectionLoss(tripwire, warnings)
    expect(await card.count()).toBe(1)
    expect(await card.getByRole('button').count()).toBe(1)
    expect((await scaffold.ctx.pluginManager.listBundles()).find(bundle => bundle.name === voiceBundle)?.enabled).toBe(false)
    await compareOrRefreshGolden(join(directory, 'dismissed.expected.md'), await captureStableAria(page, '[data-action-card]', scaffold.workspaceCwd), scaffold.mode)
    const statusSettled = scaffold.whenTurnSettled()
    await input.fill(prompts[1]!)
    await input.press('Enter')
    await statusSettled
    await page.getByText('Voice input is not enabled: you dismissed the card.', { exact: true }).waitFor()
    expect(await card.count()).toBe(1)
    await card.getByRole('button', { name: 'View details: Voice input', exact: true }).click()
    await page.locator(`[data-plugin-detail="${voiceBundle}"]`).waitFor({ state: 'visible' })
    expect((await scaffold.ctx.pluginManager.listBundles()).find(bundle => bundle.name === voiceBundle)?.enabled).toBe(false)
    const decisions = (await readPersistedEvents(scaffold, sessionId)).map(pluginRecordOf)
      .filter(record => record?.type === 'plugin:action-cards/decision')
    expect(decisions.map(record => record?.data)).toEqual([
      { action: 'enable_official_plugin', callId: 'call_plugin_card', phase: 'dismissed' },
    ])
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
    if (scaffold.mode === 'replay') await assertFixtureInventory(directory, [
      'session.v4.jsonl', 'offered.expected.md', 'dismissed.expected.md', 'proposal.expected.md', 'proposal-refusal.expected.md', 'system-prompt.expected.md', 'tool-schemas.expected.json',
    ])
  })
})

it('enables the official plugin with touch and restores the recorded decision', async () => {
  const scaffold = await launchWebScaffold({ ...actionCardWeb, compareReplaySession: false })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: RU_BROWSER_LOCALE, hasTouch: true, isMobile: true })
  const sessionId = await openRecordedActionTurn(scaffold, page, fixture, 'p12-enable-plugin')
  const card = page.locator('[data-action-card]')
  await setActionCardTheme(page, 'ru', 'system', 'dark')
  await expectCardFits(card)
  const enable = card.getByRole('button', { name: 'Включить', exact: true })
  await expect.poll(() => enable.isEnabled()).toBe(true)
  expect((await scaffold.ctx.pluginManager.listBundles()).find(item => item.name === voiceBundle)?.enabled).toBe(false)
  await card.scrollIntoViewIfNeeded()
  await captureActionCard(page, 'plugin-ru-390-system-dark')
  await enable.tap()
  const status = card.getByRole('status').filter({ hasText: /Включено|Перезапустите ALAKAI/ })
  await status.waitFor()
  expect((await scaffold.ctx.pluginManager.listBundles()).find(item => item.name === voiceBundle)?.enabled).toBe(true)
  const decisions = (await readPersistedEvents(scaffold, sessionId)).map(pluginRecordOf)
    .filter(record => record?.type === 'plugin:action-cards/decision')
  expect(decisions.at(-1)?.data).toMatchObject({ action: 'enable_official_plugin', callId: 'call_plugin_card', phase: 'enabled' })
  await page.reload()
  await status.waitFor()
  expect(await enable.count()).toBe(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(false)
  await card.scrollIntoViewIfNeeded()
  await captureActionCard(page, 'plugin-ru-wide-system-light-enabled')
}, 180_000)

it('uses the fallback after a card body unload, then removes action cards when the bundle is disabled', async () => {
  const scaffold = await launchWebScaffold({ ...actionCardWeb, compareReplaySession: false })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  const sessionId = await openRecordedActionTurn(scaffold, page, fixture, 'p12-fallback')
  const card = page.locator('[data-action-card]')
  const details = card.getByRole('button', { name: /View details/ })
  await details.waitFor()
  const body = [...scaffold.ctx.loader.entries()].find(entry => entry.options.id === 'client-ui-plugin-recommendations')
  expect(body?.fiber).toBeDefined()
  await body!.update({ disabled: true })
  await details.waitFor({ state: 'detached' })
  const dismiss = card.getByRole('button', { name: 'Not now', exact: true })
  await dismiss.waitFor()
  expect(await card.getByRole('button').count()).toBe(1)
  await card.scrollIntoViewIfNeeded()
  await captureActionCard(page, 'fallback-en-wide-light')
  await page.route('**/api/actionCards/act', async route => {
    const { rpcId } = route.request().postDataJSON() as { rpcId: string }
    await route.fulfill({ json: { type: 'server-response', rpcId, result: { ok: true,
      value: { status: 'unconfirmed', reason: 'closing' } } } })
  }, { times: 1 })
  await dismiss.press('Enter')
  await card.getByRole('alert').getByText('Could not confirm the result. Reconnect and check the card before retrying.', { exact: true }).waitFor()
  await captureActionCard(page, 'fallback-en-wide-light-unconfirmed')
  await dismiss.press('Enter')
  await card.getByRole('status').getByText('Dismissed', { exact: true }).waitFor()
  expect(await card.evaluate(element => element === document.activeElement)).toBe(true)
  await expect.poll(async () => (await readPersistedEvents(scaffold, sessionId)).map(pluginRecordOf)
    .findLast(record => record?.type === 'plugin:action-cards/decision')?.data)
    .toMatchObject({ action: 'enable_official_plugin', phase: 'dismissed' })
  const bundle = '@alakai-harness/alakai-personalized-recommendations'
  expect((await scaffold.ctx.pluginManager.setBundleEnabled(bundle, false)).application).toBe('applied')
  await card.waitFor({ state: 'detached' })
  await page.reload()
  await page.getByText('Voice input transcribes your recordings locally into the composer. You can enable it below.', { exact: true }).waitFor()
  expect(await card.count()).toBe(0)
  expect(await page.locator('[data-tool="propose_action"]:not([data-variant])').count()).toBe(0)
  await captureActionCard(page, 'bundle-off-en-wide-light')
}, 180_000)

it('discloses a recorded refused proposal without adding a card to the answer', async () => {
  const scaffold = await launchWebScaffold({ ...actionCardWeb, compareReplaySession: false })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  const reason = 'Load the official-plugins skill before proposing a plugin.'
  await openRecordedActionTurn(scaffold, page, fixture, 'p12-refused', reason)
  const selector = '[data-tool="propose_action"][data-state="error"]'
  const row = page.locator(selector)
  await row.waitFor({ state: 'attached' })
  await expandOwningTurnProcess(page, row)
  const disclosure = row.getByRole('button', { name: /Not shown/ })
  await disclosure.press('Enter')
  await row.getByText(reason, { exact: true }).waitFor()
  expect(await page.locator('[data-action-card]').count()).toBe(0)
  await compareOrRefreshGolden(join(directory, 'proposal-refusal.expected.md'), await captureStableAria(page, selector, scaffold.workspaceCwd), scaffold.mode)
  await page.setViewportSize({ width: 390, height: 844 })
  await row.scrollIntoViewIfNeeded()
  await captureActionCard(page, 'proposal-refused-en-390-light')
  await disclosure.press('Space')
  expect(await disclosure.getAttribute('aria-expanded')).toBe('false')
  expect(await disclosure.evaluate(element => element.matches(':focus-visible'))).toBe(true)
})
