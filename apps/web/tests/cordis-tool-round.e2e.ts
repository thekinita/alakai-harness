/** Historical generated-plugin cards remain readable after their tool APIs are removed. */
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { SessionId } from '@alakai-harness/alakai-session/types'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type {} from '@alakai-harness/alakai-cordis-host-runner'
import { captureP11 } from './p11-evidence.ts'
import {
  captureStableAria, compareOrRefreshGolden, launchWebScaffold, seedSession, readPersistedEvents, parseSeedFixture, realizeSeedFixture,
  watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { connectFreshWorkspace, expandOwningTurnProcess, newEnglishPage, openWebFixtureSessionRow, revealNavigationDrawer } from './support.ts'

const FIXTURE = fileURLToPath(new URL('../../../snapshots/web/cordis-tool-round/session.v3.jsonl', import.meta.url))
const UI_EXPECTED = fileURLToPath(new URL('./expected/cordis-history/ui.expected.md', import.meta.url))
const MODE = webSnapshotMode()
const SEED_ID = 'cordis-history'

/** Resolve the archived fixture's system-prompt plugin name for the released V3 migration. */
async function readHistoricalRecording(): Promise<string> {
  return (await readFile(FIXTURE, 'utf8')).replace(
    '"source":{"kind":"plugin","plugin":"@deepseek-ai/dsh-system-prompt"}',
    '"source":{"kind":"plugin","plugin":"@alakai-harness/alakai-system-prompt"}',
  )
}

describe.skipIf(MODE === 'record')('web e2e: historical Cordis cards', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({ compareReplaySession: false })
    const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'Cordis history fixtures')
    await workspace.attachSession(await seedSession(scaffold, await readHistoricalRecording(), SEED_ID))
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.addInitScript(workspaceId => { localStorage.setItem('alakai.workspace.current', JSON.stringify({ workspaceId })) }, workspace.id)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await openWebFixtureSessionRow(page, 'Cordis history fixtures', SEED_ID)
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('renders recorded definition source and lifecycle results without registering retired tools', async () => {
    const persisted = await readPersistedEvents(scaffold, SessionId(SEED_ID))
    const expected = parseSeedFixture(realizeSeedFixture(scaffold, await readHistoricalRecording(), SEED_ID)).events
    const tools = (events: typeof persisted) => events.filter(event => event.type === 'tool/call' || event.type === 'tool/result')
      .map(event => ({ type: event.type, data: event.data }))
    expect(tools(persisted)).toEqual(tools(expected))
    const names = scaffold.ctx.tools.schemas().map(tool => tool.name)
    expect(names).not.toEqual(expect.arrayContaining(['cordis_define']))
    const define = page.locator('[data-tool="cordis_define"]').first()
    await expandOwningTurnProcess(page, define)
    await define.locator('[aria-expanded]').first().click()
    await define.getByRole('tab', { name: 'Host' }).click()
    await expect.poll(() => define.textContent()).toContain('snapshot-noop')
    await captureP11(page, 'cordis-define-en-wide-light.png')
    const stop = page.locator('[data-tool="cordis_stop"]').first()
    await expandOwningTurnProcess(page, stop)
    await expect.poll(() => stop.getAttribute('data-state')).toBe('ok')
    // The golden shows a reader above the tail; tool expansion can leave scroll sampling pending.
    const scrollport = page.locator('[data-conversation-scroll]')
    await scrollport.evaluate((element) => { element.scrollTop = 0 })
    await page.getByRole('button', { name: 'Back to bottom', exact: true }).waitFor()
    const snapshot = (await captureStableAria(page, '[class*="centerCol"]', scaffold.workspaceCwd))
      .replaceAll(SEED_ID, '{{seededId}}')
      .replaceAll(basename(scaffold.workspaceCwd), '{{workspaceName}}')
    await compareOrRefreshGolden(UI_EXPECTED, snapshot, MODE)
    expect(tripwire.pageErrors).toEqual([])
  })
})

it('runs and stops a process-local definition from the Cordis operations panel', async () => {
  const picker = fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url))
  const scaffold = await launchWebScaffold({ extraOverlayPath: picker })
  let browser: Browser | undefined
  try {
    browser = await chromium.launch()
    const page = await browser.newPage({ locale: 'en-US', colorScheme: 'dark', viewport: { width: 1440, height: 844 }, hasTouch: true })
    await page.addInitScript(() => { localStorage.setItem('alakai.locale', 'en') })
    await page.goto(scaffold.authenticatedUrl)
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
    const agent = scaffold.ctx.agents.list()[0]!
    const name = 'Long process-local fixture definition for narrow Cordis operations'
    const { pluginId } = scaffold.ctx.dynamicCordisRunner.define({
      sessionId: agent.id, plugin: { kind: 'new', idPrefix: 'demo' }, name,
      purpose: 'Display a complete purpose while running a no-op operation in the isolated Web fixture.',
      code: { host: 'return { apply() {} }' },
    })
    await page.reload({ waitUntil: 'load' })
    await revealNavigationDrawer(page, 'en')
    const trigger = page.getByRole('button', { name: 'Cordis plugins', exact: true })
    await trigger.press('Enter')
    const panel = page.locator('[data-cordis-panel]')
    const row = panel.getByRole('listitem').filter({ hasText: name })
    await row.waitFor()
    await row.getByRole('button', { name: 'Run', exact: true }).press('Enter')
    await expect.poll(() => scaffold.ctx.dynamicCordisRunner.inventory().find(item => item.pluginId === pluginId)?.activeRun).toBeDefined()
    await row.getByRole('button', { name: 'Stop', exact: true }).waitFor()
    expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    await captureP11(page, 'cordis-operations-en-wide-dark.png')
    await row.getByRole('button', { name: 'Stop', exact: true }).tap()
    await expect.poll(() => scaffold.ctx.dynamicCordisRunner.inventory().find(item => item.pluginId === pluginId)?.activeRun).toBeUndefined()
    const close = panel.getByRole('button', { name: 'Close Cordis panel', exact: true })
    await expect.poll(() => close.evaluate(element => element === document.activeElement)).toBe(true)
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    expect(await trigger.evaluate(element => element === document.activeElement)).toBe(true)
  } finally {
    try { await browser?.close() } finally { await scaffold.close() }
  }
}, 90_000)
