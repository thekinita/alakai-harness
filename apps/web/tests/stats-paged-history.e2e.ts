// Web e2e scenario: full-session stats over paged history. A deterministic
// 28-turn log (56 chat messages — more than one 50-message history page)
// seeded cold through the REAL persistence API must render whole-log turn/step
// counts from the sessionStats projection on first open, and loading the
// older page must NOT change them. This pins the bug the projection fixed:
// the pre-projection window fold recounted per loaded page, so 加载更早 grew
// the counter. Zero model calls; the seed is generated, not recorded, because
// no line of it is model output.
import { mkdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { createSystemMessage } from '@alakai-harness/alakai-llm'
import { SESSION_FORMAT_VERSION } from '@alakai-harness/alakai-session'
import { afterAll, beforeAll, describe, expect, it, onTestFailed, onTestFinished } from 'vitest'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  launchWebScaffold, readPersistedEvents, seedSession, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'

const SNAPSHOT_DIR = fileURLToPath(new URL('./expected/stats-paged-history', import.meta.url))
const UI_EXPECTED = fileURLToPath(new URL('./expected/stats-paged-history/ui.expected.md', import.meta.url))
const MODE = webSnapshotMode()
const SEED_ID = 'stats-paged-history-web-e2e'
const STATS_OVERLAY = fileURLToPath(new URL('./client-ui-stats-panel.overlay.yml', import.meta.url))
const STATS_ANCHOR = fileURLToPath(new URL('../../../packages/experimental/client-ui-stats/package.json', import.meta.url))

/** Turn count: 2 chat messages per turn, so 28 turns overflow one 50-message page. */
const TURNS = 28
const FULL_COUNTS = `${TURNS} turns ${TURNS} steps`

/**
 * Generate the seed: TURNS closed single-step turns of one short user prompt
 * and one short assistant reply each. Fixed times pin displayed dates;
 * the empty system head precedes every user message in the current format.
 * @param turns - closed turns to generate.
 * @returns session.jsonl text for {@link seedSession}.
 */
function buildSeed(turns: number): string {
  const lines = [JSON.stringify({
    type: 'session', version: SESSION_FORMAT_VERSION, id: '{{sessionId}}',
    createdAt: 1784974100000, cwd: '{{cwd}}/workspace', isSeeded: false, delegationDepth: 0,
  })]
  let seq = 0
  let time = 1784974100000
  const at = (event: Record<string, unknown>): void => {
    lines.push(JSON.stringify({ ...event, seq: seq++, time: time++ }))
  }
  for (let turn = 1; turn <= turns; turn++) {
    at({ type: 'turn/start', data: { turn } })
    at({ type: 'step/start', data: { turn, step: 1 } })
    if (turn === 1) {
      at({
        type: 'system/message',
        data: { turn, step: 1, message: createSystemMessage('') },
        surfaceOp: 'append',
      })
    }
    at({
      type: 'user/message',
      data: {
        id: `00000000-0000-4000-9000-${String(turn).padStart(12, '0')}`,
        role: 'user',
        content: [{ type: 'text', text: `m${turn}` }],
        source: { kind: 'user' },
      },
      surfaceOp: 'append',
    })
    at({
      type: 'assistant/message',
      data: {
        stream: [],
        turn,
        step: 1,
        message: {
          id: `00000000-0000-4000-8000-${String(turn).padStart(12, '0')}`,
          role: 'assistant',
          content: [{ type: 'text', text: `r${turn}` }],
          source: { kind: 'model', provider: 'snapshot', model: 'snapshot-replier' },
        },
      },
      surfaceOp: 'append',
    })
    at({ type: 'step/end', data: { turn, step: 1 } })
    at({ type: 'turn/end', data: { turn, reason: { kind: 'completed' } } })
  }
  return `${lines.join('\n')}\n`
}

describe('web e2e: whole-session stats survive history paging', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    if (MODE === 'record') throw new Error('stats-paged-history is a keyless assembled snapshot')
    scaffold = await launchWebScaffold({})
    await seedSession(scaffold, buildSeed(TURNS), SEED_ID)
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('renders full-session counts on the partial tail page and keeps them across load-older', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-stats-paged'))
    const groupRow = page.locator('[role="treeitem"]').first()
    await groupRow.waitFor({ timeout: 15_000 })
    await groupRow.click()
    const sessionRow = page.locator('[role="treeitem"]').nth(1)
    await sessionRow.waitFor({ timeout: 10_000 })
    await sessionRow.click()
    // Settled barrier: the newest recorded reply renders from the tail page.
    await expect.poll(() => page.getByText(`r${TURNS}`, { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    // The tail page is partial (56 messages > one 50-message page): the first
    // turns are NOT loaded, yet the strip already reports the whole log —
    // the sessionStats projection, not the window fold.
    expect(await page.getByText('m1', { exact: true }).count()).toBe(0)
    await expect.poll(() => page.getByText(FULL_COUNTS, { exact: false }).count(), { timeout: 10_000 }).toBe(1)
    const strip = page.getByText(FULL_COUNTS, { exact: false }).locator('..')
    const stripBeforePaging = await strip.textContent()

    // 加载更早: prepending the older page must not move ANY strip figure —
    // counts, wall times, or token groups.
    await page.getByRole('button', { name: 'Load earlier' }).click()
    await expect.poll(() => page.getByText('m1', { exact: true }).count(), { timeout: 10_000 }).toBe(1)
    expect(await strip.textContent()).toBe(stripBeforePaging)
    // With the whole log loaded, the window mounts one turn-tail footer per
    // settled turn — the loaded-window probe the scroll/perf lanes count now
    // that the strip is whole-log-scoped.
    expect(await page.locator('[data-chat-flow-key^="9:turn-tail"]').count()).toBe(TURNS)
  }, 60_000)

  it('matches the paged-stats aria golden', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-stats-paged-aria'))
    const snapshot = await captureStableAria(page, '[class*="centerCol"]', scaffold.workspaceCwd, {
      replacements: [[basename(scaffold.workspaceCwd), '{{workspace}}'], [SEED_ID, '{{seededId}}']],
    })
    await compareOrRefreshGolden(UI_EXPECTED, snapshot, MODE)
  })

  it('issued zero model calls and stayed clean', async () => {
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
    await assertFixtureInventory(SNAPSHOT_DIR, ['ui.expected.md'])
  })
})

it.skipIf(MODE === 'record')('retries a failed older page in Statistics and keeps keyboard focus', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: STATS_OVERLAY, extraInstallAnchors: [STATS_ANCHOR] })
  onTestFinished(() => scaffold.close())
  const sessionId = await seedSession(scaffold, buildSeed(TURNS), SEED_ID)
  const seeded = await readPersistedEvents(scaffold, sessionId)
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  await page.emulateMedia({ colorScheme: 'light' })
  const tripwire = watchConsole(page)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-stats-paging-retry'))

  const releaseRetry = Promise.withResolvers<undefined>()
  const attempts: number[] = []
  await page.route('**/api/session/page', async (route) => {
    const request = route.request().postDataJSON() as {
      method?: string
      payload?: { args?: { request?: { beforeSeq?: number } } }
    }
    const cursor = request.payload?.args?.request?.beforeSeq
    if (request.method !== 'session/page' || cursor === undefined) return route.continue()
    attempts.push(cursor)
    if (attempts.length === 2) await releaseRetry.promise
    if (attempts.length <= 2) {
      await route.fulfill({ status: 503, body: 'Fixture history page unavailable' })
      return
    }
    await route.continue()
  })
  try {
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.getByRole('treeitem').first().click()
    await page.getByRole('treeitem').nth(1).click()
    await page.getByText(`r${TURNS}`, { exact: true }).waitFor()
    await expect.poll(() => scaffold.ctx.agents.get(sessionId)?.session.id).toBe(sessionId)
    const opened = scaffold.ctx.agents.get(sessionId)
    if (opened === undefined) throw new Error('The history fixture did not finish opening')
    await scaffold.ctx.sessions.flush(opened.session)
    const before = await readPersistedEvents(scaffold, sessionId)
    expect(before.slice(0, seeded.length)).toEqual(seeded)
    await page.getByRole('tab', { name: 'Statistics', exact: true }).click()
    const region = page.getByRole('region', { name: 'Statistics', exact: true })
    const table = region.getByRole('table', { name: 'Statistics', exact: true })
    const latest = table.locator(`tr[data-turn="${TURNS}"]`)
    const oldest = table.locator('tr[data-turn="1"]')
    const retry = region.getByRole('button', { name: 'Load failed, retry', exact: true })
    await retry.waitFor()
    expect(attempts).toHaveLength(1)
    expect(await latest.count()).toBe(1)
    expect(await oldest.count()).toBe(0)

    await retry.focus()
    await retry.press('Enter')
    const loading = region.getByRole('button', { name: 'Loading earlier turns…', exact: true })
    await loading.waitFor()
    await expect.poll(() => attempts.length).toBe(2)
    expect(await loading.evaluate(node => node === document.activeElement)).toBe(true)
    releaseRetry.resolve(undefined)
    await retry.waitFor()
    expect(await retry.evaluate(node => node === document.activeElement)).toBe(true)
    expect(await latest.count()).toBe(1)
    expect(await oldest.count()).toBe(0)
    const directory = process.env.ALAKAI_P08_CAPTURE_DIR
    if (directory !== undefined) {
      await mkdir(directory, { recursive: true })
      await page.screenshot({ path: join(directory, 'stats-history-retry-focused.png'), animations: 'disabled' })
    }

    await retry.press('Space')
    await oldest.waitFor({ state: 'attached' })
    expect(attempts).toHaveLength(3)
    expect(new Set(attempts).size).toBe(1)
    expect(await latest.count()).toBe(1)
    expect(await retry.count()).toBe(0)
    expect(await readPersistedEvents(scaffold, sessionId)).toEqual(before)
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  } finally {
    releaseRetry.resolve(undefined)
  }
}, 60_000)
