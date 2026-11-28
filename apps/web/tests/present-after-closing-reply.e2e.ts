/** A delivery declared in the closing reply's step reaches the completed turn's cards when later steps add no text. */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { captureP11 } from './p11-evidence.ts'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  launchWebScaffold, seedSession, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { newEnglishPage, openWebFixtureSessionRow, saveFailureShot } from './support.ts'

const SNAPSHOT_DIR = fileURLToPath(new URL('../../../snapshots/web/present-after-closing-reply', import.meta.url))
const MODE = webSnapshotMode()
const SEED_ID = 'present-after-closing-reply'

describe('web e2e: delivery after the closing reply', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    await writeFile(join(scaffold.workspaceCwd, 'report.txt'), 'DRAFT_REPORT\n')
    const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'Delivery history fixtures')
    await workspace.attachSession(await seedSession(scaffold, await readFile(join(SNAPSHOT_DIR, 'session.v4.jsonl'), 'utf8'), SEED_ID))
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.addInitScript(workspaceId => { localStorage.setItem('alakai.workspace.current', JSON.stringify({ workspaceId })) }, workspace.id)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await openWebFixtureSessionRow(page, 'Delivery history fixtures', SEED_ID)
    await page.getByText('REPORT_READY', { exact: true }).waitFor()
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('shows the delivery card under the closing reply and previews the file', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-present-after-closing-reply'))
    const row = page.locator('[data-turn-tail] [data-presented-files-row]')
    await row.waitFor()
    const card = row.locator('[data-presented-file]')
    expect(await card.count()).toBe(1)
    expect(await card.innerText()).toContain('report.txt')
    expect(await card.innerText()).toContain('Draft report')
    // The grid excludes the Host-desktop notice, which depends on the test platform.
    const cards = (await captureStableAria(page, '[data-turn-tail] [data-presented-files-row]', scaffold.workspaceCwd))
      .replaceAll(JSON.stringify(scaffold.workspaceCwd).slice(1, -1), '{{cwd}}')
    await captureP11(page, 'deliverable-history-en-wide-light.png')
    await compareOrRefreshGolden(join(SNAPSHOT_DIR, 'ui.expected.md'), cards, MODE)
    const preview = card.getByRole('button', { name: `Preview ${scaffold.workspaceCwd}/report.txt in sidebar`, exact: true })
    await preview.click()
    await page.locator('[data-rightbar-col] [data-document-preview]').getByText('DRAFT_REPORT', { exact: true }).waitFor()
    await captureP11(page, 'deliverable-preview-en-wide-light.png')
    await preview.click({ button: 'right' })
    const download = page.getByRole('menuitem', { name: 'Download', exact: true })
    const [downloaded] = await Promise.all([page.waitForEvent('download'), download.click()])
    expect(downloaded.suggestedFilename()).toBe('report.txt')
    expect(await readFile(await downloaded.path(), 'utf8')).toBe('DRAFT_REPORT\n')
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
    await assertFixtureInventory(SNAPSHOT_DIR, ['session.v4.jsonl', 'ui.expected.md'])
  })
})
