// Web e2e scenario: the real skill-load recording, seeded cold through the
// persistence seam, renders through ui-skill's keyed toolview without a model
// call. The disclosure proves replay-stable naming and exact durable output.
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { captureP11 } from './p11-evidence.ts'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden, fixtureUserPrompts,
  launchWebScaffold, seedSession, selectedSessionFixture, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { expandOwningTurnProcess, newEnglishPage, openWebFixtureSessionRow, revealNavigationDrawer, saveFailureShot } from './support.ts'

// Any generation path names the role; the owner's highest committed generation replays.
const FIXTURE = fileURLToPath(new URL('../../../snapshots/session/skill-load/session.v4.jsonl', import.meta.url))
const SNAPSHOT_DIR = fileURLToPath(new URL('../../../snapshots/web/skill-tool-row', import.meta.url))
const UI_EXPECTED = fileURLToPath(new URL('../../../snapshots/web/skill-tool-row/ui.expected.md', import.meta.url))
const MODE = webSnapshotMode()
const SEED_ID = 'skill-tool-row-web-e2e'
const WORKSPACE = 'Skill history fixtures'
const PROMPT = 'Load the editing-cordis-compositions skill with the skill tool, then reply DONE.'

describe.skipIf(MODE === 'record')('web e2e: dedicated Skill tool row', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  let workspaceId: string

  beforeAll(async () => {
    const fixture = await readFile(await selectedSessionFixture(FIXTURE), 'utf8')
    expect(fixtureUserPrompts(fixture)).toEqual([PROMPT])
    scaffold = await launchWebScaffold({ compareReplaySession: false })
    const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, WORKSPACE)
    await workspace.attachSession(await seedSession(scaffold, fixture, SEED_ID))
    workspaceId = workspace.id
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.addInitScript(id => { localStorage.setItem('alakai.workspace.current', JSON.stringify({ workspaceId: id })) }, workspaceId)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })

    await openWebFixtureSessionRow(page, WORKSPACE, SEED_ID)
    const skillRow = page.locator('[data-tool="skill"]')
    await expandOwningTurnProcess(page, skillRow)
    await skillRow.waitFor({ timeout: 15_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('expands the loaded skill to its exact recorded instructions', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-skill-tool-row'))
    const call = page.locator('[data-tool="skill"]')
    const row = call.getByRole('button', { name: 'Skill editing-cordis-compositions' })
    await expect.poll(() => row.getAttribute('aria-expanded')).toBe('false')
    expect(await call.getByText('editing-cordis-compositions', { exact: true }).count()).toBe(1)

    await row.press('Enter')
    await expect.poll(() => row.getAttribute('aria-expanded')).toBe('true')
    await call.getByText('Instructions', { exact: true }).waitFor()
    const output = call.locator('pre')
    await output.waitFor()
    expect(await output.textContent()).toContain('<skill_content name="editing-cordis-compositions">')
    expect(await output.textContent()).toContain('Agent presets are ordinary `@alakai-harness/alakai-agent-preset` declarations carried by bundle patches.')
    expect(await output.evaluate(element => getComputedStyle(element.parentElement!).maxHeight)).toBe('260px')
    await captureP11(page, 'skill-history-en-wide-light.png')

    const snapshot = (await captureStableAria(page, '[class*="centerCol"]', scaffold.workspaceCwd))
      .replaceAll(JSON.stringify(scaffold.workspaceCwd).slice(1, -1), '{{cwd}}')
      .replaceAll(basename(scaffold.workspaceCwd), '{{workspaceName}}')
      .replace(/\b\d{1,2}\/\d{1,2}(?= \{\{clock\}\})/g, '{{date}}')
      .split(SEED_ID).join('{{seededId}}')
    await compareOrRefreshGolden(UI_EXPECTED, snapshot, MODE)
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  }, 60_000)

  it('keeps the collapsed Skill line on the global ToolCall font-size axis', async () => {
    const call = page.locator('[data-tool="skill"]')
    const toggle = call.getByRole('button', { name: 'Skill editing-cordis-compositions' })
    if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click()
    await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('false')
    const row = call.locator(':scope > div').first()
    const title = call.getByText('Skill', { exact: true })
    const summary = call.getByText('editing-cordis-compositions', { exact: true })

    expect(await title.evaluate(element => getComputedStyle(element).fontSize)).toBe('13px')

    const previous = await page.evaluate(() => ({
      fontSize: {
        value: document.body.style.getPropertyValue('--alakai-content-font-size-secondary'),
        priority: document.body.style.getPropertyPriority('--alakai-content-font-size-secondary'),
      },
      delta: {
        value: document.body.style.getPropertyValue('--alakai-content-font-delta'),
        priority: document.body.style.getPropertyPriority('--alakai-content-font-delta'),
      },
    }))
    await page.evaluate(() => {
      document.body.style.setProperty('--alakai-content-font-size-secondary', '15px')
      document.body.style.setProperty('--alakai-content-font-delta', '2px')
    })
    try {
      expect(await title.evaluate(element => getComputedStyle(element).fontSize)).toBe('15px')
      expect(await summary.evaluate(element => getComputedStyle(element).fontSize)).toBe('15px')
      expect(await row.evaluate(element => getComputedStyle(element).height)).toBe('26px')
      expect(await row.locator('svg').first().evaluate(element => getComputedStyle(element).width)).toBe('16px')
    } finally {
      await page.evaluate((saved) => {
        const restore = (name: string, entry: { value: string; priority: string }): void => {
          if (entry.value === '') document.body.style.removeProperty(name)
          else document.body.style.setProperty(name, entry.value, entry.priority)
        }
        restore('--alakai-content-font-size-secondary', saved.fontSize)
        restore('--alakai-content-font-delta', saved.delta)
      }, previous)
    }
  })

  it('opens the recorded skill by touch in Russian at 390px', async () => {
    const compact = await browser.newPage({
      locale: 'ru-RU', colorScheme: 'dark', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    })
    try {
      await compact.addInitScript(id => { localStorage.setItem('alakai.workspace.current', JSON.stringify({ workspaceId: id })) }, workspaceId)
      await compact.goto(scaffold.authenticatedUrl)
      await revealNavigationDrawer(compact, 'ru')
      await openWebFixtureSessionRow(compact, WORKSPACE, SEED_ID)
      const call = compact.locator('[data-tool="skill"]')
      await expandOwningTurnProcess(compact, call)
      const toggle = call.getByRole('button', { name: 'Навык editing-cordis-compositions' })
      await toggle.tap()
      await call.getByRole('region', { name: 'Инструкции' }).waitFor()
      const output = call.locator('pre')
      await output.focus()
      expect(await output.evaluate(element => element === document.activeElement && element.scrollHeight > element.clientHeight)).toBe(true)
      expect(await compact.locator('html').evaluate(element => element.scrollWidth)).toBe(390)
      await captureP11(compact, 'skill-history-ru-390-dark.png')
    } finally {
      await compact.close()
    }
  }, 60_000)

  it('keeps its snapshot inventory closed', async () => {
    await assertFixtureInventory(SNAPSHOT_DIR, ['ui.expected.md'])
  })
})
