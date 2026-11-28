// Keyless assembled-browser coverage for the opt-in Statistics view: the
// experimental client plugin is mounted only by the test overlay, so this Web
// composition is the package's user-visible evidence outside the jsdom lane.
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed, onTestFinished } from 'vitest'
import * as yaml from 'js-yaml'
import { entryListSchema } from '@deepseek-ai/cordis-plugin-include'
import {
  createAssistantMessage, createMessage, createUserMessage, ToolCallId,
  type AssistantStreamRecord, type TokenUsage,
} from '@alakai-harness/alakai-llm'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden, fixtureUserPrompts,
  launchWebScaffold, selectedSessionFixture, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import {
  connectFreshWorkspace, newEnglishPage, pinBrowserClock, pinHostClock, saveFailureShot,
} from './support.ts'

const SNAPSHOT_DIR = fileURLToPath(new URL('./snapshots/client-ui-stats-panel', import.meta.url))
const PANEL_EXPECTED = join(SNAPSHOT_DIR, 'panel.expected.md')
const OVERLAY = fileURLToPath(new URL('./client-ui-stats-panel.overlay.yml', import.meta.url))
const RECORDED_DIR = fileURLToPath(new URL('../../../snapshots/web/client-ui-stats', import.meta.url))
const RECORDED_SESSION = join(RECORDED_DIR, '../lifecycle-chrome/session.v4.jsonl')
const RECORDED_EXPECTED = join(RECORDED_DIR, 'stats.expected.md')
const INSTALL_ANCHORS = [
  fileURLToPath(new URL('../../../packages/experimental/client-ui-stats/package.json', import.meta.url)),
]
const MODE = webSnapshotMode()

/** Overlay layer entries, for the composition guard below. */
function profileEntries(path: string): unknown[] {
  const parsed = yaml.load(readFileSync(path, 'utf8'), { schema: entryListSchema })
  if (!Array.isArray(parsed)) throw new Error(`profile layer at ${path} must be a list`)
  return parsed
}

/** Usage one fixture assistant round reports. */
const USAGE: TokenUsage = {
  inputTokens: 1_200,
  outputTokens: 240,
  cacheReadTokens: 3_600,
  cacheWriteTokens: 400,
}

/** Compact stream whose first token arrives at the absolute Session time `firstTokenAt`. */
function stream(firstTokenAt: number): AssistantStreamRecord[] {
  return [{ type: 'text-chunks', time0: firstTokenAt, index: 0, dt: [200], texts: ['Ready.'] }]
}

describe('Statistics view overlay', () => {
  it('mounts the experimental client plugin over the shipped Web surface', () => {
    expect(profileEntries(OVERLAY)).toEqual([{
      insert: [{ id: 'ui-client-ui-stats', name: '@alakai-harness/alakai-experimental-client-ui-stats' }],
    }])
  })
})

it.skipIf(MODE === 'record')('renders Statistics for the existing lifecycle recording', async () => {
  const clock = pinHostClock()
  onTestFinished(() => { clock.mockRestore() })
  const scaffold = await launchWebScaffold({
    extraOverlayPath: OVERLAY,
    extraInstallAnchors: INSTALL_ANCHORS,
    replayFixture: RECORDED_SESSION,
    compareReplaySession: false,
  })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  await pinBrowserClock(page)
  const tripwire = watchConsole(page)
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  await connectFreshWorkspace(page, scaffold.workspaceCwd)
  const prompts = fixtureUserPrompts(readFileSync(await selectedSessionFixture(RECORDED_SESSION), 'utf8'))
  expect(prompts).toHaveLength(1)
  const settled = scaffold.whenTurnSettled()
  const composer = page.locator('[data-composer-input]').first()
  await composer.fill(prompts[0]!)
  await composer.press('Enter')
  await settled
  await page.getByText('LIGHTHOUSE', { exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Statistics', exact: true }).click()
  const table = page.getByRole('table', { name: 'Statistics', exact: true })
  await table.waitFor()
  const turn = table.locator('tbody tr[data-turn="1"]')
  expect(await turn.getByRole('cell').nth(4).innerText()).toBe('0.02K')
  const snapshot = await captureStableAria(page, 'table[aria-label="Statistics"]', scaffold.workspaceCwd)
  await compareOrRefreshGolden(RECORDED_EXPECTED, snapshot, MODE)
  await assertFixtureInventory(RECORDED_DIR, ['stats.expected.md'])
  expect(tripwire.pageErrors).toEqual([])
  expect(tripwire.warnings).toEqual([])
}, 60_000)

describe('web e2e: Statistics view', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  let clock: ReturnType<typeof pinHostClock>

  async function capture(name: string): Promise<void> {
    const directory = process.env.ALAKAI_P08_CAPTURE_DIR
    if (directory === undefined) return
    await mkdir(directory, { recursive: true })
    await page.screenshot({ path: join(directory, `stats-${name}.png`), animations: 'disabled' })
  }

  beforeAll(async () => {
    clock = pinHostClock()
    scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, extraInstallAnchors: INSTALL_ANCHORS })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    await page.emulateMedia({ colorScheme: 'light' })
    await pinBrowserClock(page)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
    const agent = scaffold.ctx.agents.list()[0]
    if (agent === undefined) throw new Error('connected workspace did not create an Agent')
    agent.session.append('turn/start', { turn: 1 })
    agent.session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Show the measured round.' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    agent.session.append('step/start', { turn: 1, step: 1 })
    await new Promise((resolve) => { setTimeout(resolve, 60) })
    // Real timestamps: the compact stream's time0 is an absolute Session time,
    // so the measured first token must sit between this step's start and the
    // settled message, exactly as a live round records them.
    const firstTokenAt = Date.now() - 10
    agent.session.append('assistant/message', {
      turn: 1,
      step: 1,
      message: createAssistantMessage({
        content: [{ type: 'text', text: 'Ready.' }],
        source: { provider: 'fixture', model: 'fixture' },
      }),
      stream: stream(firstTokenAt),
      usage: USAGE,
    }, { surfaceOp: 'append' })
    agent.session.append('tool/call', {
      turn: 1,
      step: 1,
      callId: ToolCallId('call-1'),
      name: 'read',
      arguments: JSON.stringify({ file_path: '/work/notes.md' }),
    })
    agent.session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createMessage({
        role: 'tool',
        content: [{ type: 'text', text: 'one\ntwo' }],
        source: { kind: 'tool', callId: ToolCallId('call-1') },
        toolCallId: ToolCallId('call-1'),
      }),
    }, { surfaceOp: 'append' })
    agent.session.append('step/end', { turn: 1, step: 1 })
    agent.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    await scaffold.ctx.sessions.flush(agent.session)
    await page.getByText('Ready.').waitFor({ timeout: 10_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    clock?.mockRestore()
    await scaffold?.close()
  })

  it('renders the measured context, timing, cache, and tool columns', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-client-ui-stats-panel'))
    await page.getByRole('tab', { name: 'Statistics', exact: true }).click()
    const table = page.locator('table[aria-label="Statistics"]')
    await table.waitFor({ timeout: 10_000 })
    expect(await table.getByRole('columnheader', { name: 'Context', exact: true }).count()).toBe(1)
    expect(await table.getByRole('columnheader', { name: 'Output', exact: true }).count()).toBe(1)
    expect(await table.getByRole('columnheader', { name: 'Cache hit', exact: true }).count()).toBe(1)
    expect(await table.getByText('Turn 1', { exact: false }).count()).toBeGreaterThan(0)
    expect(await table.getByText('Step 1', { exact: false }).count()).toBeGreaterThan(0)
    expect(await table.getByText('read ×1', { exact: false }).count()).toBeGreaterThan(0)
    // The measured columns carry the fixture's real accounting, and the timing
    // columns are measured rather than the dash placeholder. Durations and the
    // derived throughput/clock vary with the run, so the golden tokenizes them.
    const cells = await table.locator('tbody tr').first().locator('td').allInnerTexts()
    expect(cells[3]).toBe('5.2K')
    expect(cells[4]).toBe('0.24K')
    expect(cells[5]).toBe('69.23%')
    expect(cells[6]).not.toBe('—')
    expect(cells[8]).not.toBe('—')
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
    await capture('settled-en-wide-light')
    const snapshot = await captureStableAria(page, 'table[aria-label="Statistics"]', scaffold.workspaceCwd, {
      replacements: [[cells[6]!, '{{ttft}}'], [cells[8]!, '{{tps}}']],
    })
    await compareOrRefreshGolden(PANEL_EXPECTED, snapshot, MODE)
  }, 60_000)

  it('keeps narrow Statistics keyboard navigation and missing values readable during a live update', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-client-ui-stats-narrow'))
    await page.getByRole('tab', { name: 'Statistics', exact: true }).click()
    await scaffold.ctx.settings.update('locale', { preference: 'ru' })
    await scaffold.ctx.settings.update('ui-theme', { preference: 'dark' })
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(() => page.locator('html').getAttribute('lang')).toBe('ru')
    await expect.poll(() => page.locator('body').getAttribute('data-ds-dark-theme')).toBe('')
    const region = page.getByRole('region', { name: 'Статистика', exact: true })
    const table = region.getByRole('table')
    await table.waitFor()

    const turn = table.locator('tr[data-turn="1"]').getByRole('button', { expanded: true })
    await turn.press('Enter')
    expect(await table.locator('tr[data-turn="1"]').getByRole('button', { expanded: false }).count()).toBe(1)
    await table.locator('tr[data-turn="1"]').getByRole('button', { expanded: false }).press('Space')
    expect(await turn.evaluate(node => node === document.activeElement)).toBe(true)
    await region.focus()
    await region.press('ArrowRight')
    await expect.poll(() => region.evaluate(node => node.scrollLeft)).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    await region.evaluate((node) => { node.scrollLeft = 0 })
    const details = table.getByRole('button', { name: 'Развернуть или свернуть подробности инструментов шага 1' })
    await details.press('Enter')
    await expect.poll(() => details.getAttribute('aria-expanded')).toBe('true')
    await region.evaluate((node) => { node.scrollLeft = node.scrollWidth })
    const wrap = table.getByRole('button', { name: 'Перенос', exact: true })
    expect(await wrap.evaluate((node) => {
      const viewport = node.closest('[role="region"]')!.getBoundingClientRect()
      const control = node.getBoundingClientRect()
      return control.width > 0 && control.left >= viewport.left && control.right <= viewport.right
    })).toBe(true)
    await wrap.press('Space')
    expect(await wrap.getAttribute('aria-pressed')).toBe('true')
    await capture('diagnostics-ru-narrow-dark')
    await region.evaluate((node) => { node.scrollLeft = 0 })
    await details.press('Space')

    const agent = scaffold.ctx.agents.list()[0]
    if (agent === undefined) throw new Error('Statistics fixture lost its Agent')
    const prompt = 'Значения ожидающей операции в узкой панели с длинным заголовком и без расчётных метрик'
    agent.session.append('turn/start', { turn: 2 })
    try {
      agent.session.append('user/message', createUserMessage({
        content: [{ type: 'text', text: prompt }], source: { kind: 'user' },
      }), { surfaceOp: 'append' })
      agent.session.append('step/start', { turn: 2, step: 1 })
      const running = table.locator('tr[data-turn="2"]')
      await running.getByText(prompt, { exact: true }).waitFor()
      expect(await running.getByText(prompt, { exact: true }).evaluate(node =>
        node.clientHeight >= node.scrollHeight && node.clientWidth >= node.scrollWidth)).toBe(true)
      expect(await running.getByRole('cell').nth(3).innerText()).toBe('—')
      await running.scrollIntoViewIfNeeded()
      await region.evaluate((node) => { node.scrollLeft = 0 })
      await capture('running-ru-narrow-dark')
      await region.evaluate((node) => { node.scrollLeft = node.scrollWidth })
      await capture('running-ru-narrow-dark-metrics')
    } finally {
      agent.session.append('step/end', { turn: 2, step: 1 })
      agent.session.append('turn/end', { turn: 2, reason: { kind: 'completed' } })
    }
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  }, 60_000)

  it.skipIf(MODE === 'record')('keeps the fixture inventory closed', async () => {
    await assertFixtureInventory(SNAPSHOT_DIR, ['panel.expected.md'])
  })
})
