/** Current multi-workspace UI baseline using synthetic data and the real keyless scaffold. */
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, describe, expect, it } from 'vitest'
import { createMessage, createUserMessage } from '@alakai-harness/alakai-llm'
import { SESSION_FORMAT_VERSION } from '@alakai-harness/alakai-session'
import { launchWebScaffold, seedSession, watchConsole, type WebScaffold } from './scaffold.ts'

const OUTPUT = fileURLToPath(new URL('../../../.ui-review/pajamas/p01/inventory/evidence-workspaces', import.meta.url))
const PICKER = fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url))
const ALPHA = 'P01 Alpha workspace'
const BETA = 'P01 Beta nested workspace'
const SHARED_TITLE = 'Shared baseline chat'

interface CaptureRecord {
  readonly id: string
  readonly capturedAt: string
  readonly sha256: string
  readonly note: string
}

describe('Pajamas P01 existing multi-workspace baseline', () => {
  let scaffold: WebScaffold | undefined
  let browser: Browser | undefined
  let page: Page | undefined
  const captures: CaptureRecord[] = []

  afterAll(async () => {
    try { await browser?.close() } finally { await scaffold?.close() }
  })

  it('captures existing grouped, workspace-tree, flat and aggregate search with two workspaces', async () => {
    let stage = 'launch'
    await mkdir(OUTPUT, { recursive: true })
    try {
      scaffold = await launchWebScaffold({ extraOverlayPath: PICKER })
      const alphaPath = join(scaffold.workspaceCwd, 'projects-with-long-directory-names', 'alpha-workspace-for-p01-baseline')
      const betaPath = join(alphaPath, 'nested-projects-with-long-directory-names', 'beta-workspace-for-p01-baseline')
      await mkdir(betaPath, { recursive: true })
      const alpha = await scaffold.ctx.workspaceRegistry.create(alphaPath, ALPHA)
      const beta = await scaffold.ctx.workspaceRegistry.create(betaPath, BETA)
      const seed = [
        { type: 'session', version: SESSION_FORMAT_VERSION, id: '{{session:1}}', createdAt: 0, isSeeded: false, cwd: '{{cwd}}', delegationDepth: 0 },
        { type: 'turn/start', data: { turn: 1 } },
        { type: 'user/message', data: createUserMessage({ content: [{ type: 'text', text: 'Show the P01 workspace synthetic baseline.' }], source: { kind: 'user' } }), surfaceOp: 'append' },
        { type: 'step/start', data: { turn: 1, step: 1 } },
        { type: 'assistant/message', data: { turn: 1, step: 1, stream: [], message: createMessage({ role: 'assistant', content: [{ type: 'text', text: 'DONE' }], source: { kind: 'model', provider: 'fixture', model: 'fixture' } }) }, surfaceOp: 'append' },
        { type: 'step/end', data: { turn: 1, step: 1 } },
        { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
      ].map(record => JSON.stringify(record)).join('\n') + '\n'
      const seeded = []
      for (const [workspace, suffix, uniqueTitle] of [[alpha, 'alpha', 'Alpha-only baseline'], [beta, 'beta', 'Beta-only baseline']] as const) {
        for (const [kind, title] of [['shared', SHARED_TITLE], ['unique', uniqueTitle]] as const) {
          // seedSession owns header.cwd; this descriptor keeps persistence/Host shared and seeds the correct directory.
          const sessionId = await seedSession({ ...scaffold, workspaceCwd: workspace.path }, seed, `pajamas-p01-${suffix}-${kind}`)
          await workspace.attachSession(sessionId)
          await scaffold.ctx.sessionController.rename({ sessionId, title })
          seeded.push({ sessionId, workspaceId: workspace.id, title, cwd: workspace.path })
        }
      }
      await writeFile(join(OUTPUT, 'synthetic-entities.json'), `${JSON.stringify({ kind: 'Synthetic temporary workspace/Session inventory only', workspaces: [{ id: alpha.id, title: alpha.title, path: alpha.path }, { id: beta.id, title: beta.title, path: beta.path }], sessions: seeded }, null, 2)}\n`)

      browser = await chromium.launch()
      page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'en-US', colorScheme: 'light' })
      const ui = page
      const tripwire = watchConsole(ui)
      await ui.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
      await ui.getByRole('button', { name: 'View options', exact: true }).waitFor({ timeout: 30_000 })
      const capture = async (id: string, note: string): Promise<void> => {
        await ui.mouse.move(1430, 990)
        await ui.waitForFunction(() => document.querySelector('[data-animating]') === null)
        await ui.evaluate(async () => {
          await Promise.all(document.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity)
            .map(animation => animation.finished.catch(() => undefined)))
        })
        const png = await ui.screenshot({ path: join(OUTPUT, `${id}.png`), fullPage: true })
        await writeFile(join(OUTPUT, `${id}.aria.yml`), `${await ui.locator('body').ariaSnapshot()}\n`)
        captures.push({ id, capturedAt: new Date().toISOString(), sha256: createHash('sha256').update(png).digest('hex'), note })
        await writeFile(join(OUTPUT, 'manifest.json'), `${JSON.stringify({ kind: 'Current existing product UI with synthetic workspace data; visual review pending', viewport: { width: 1440, height: 1000 }, locale: 'en-US', theme: 'light', captures }, null, 2)}\n`)
      }
      const expandWorkspace = async (title: string): Promise<void> => {
        const row = ui.getByRole('treeitem').filter({ has: ui.getByText(title, { exact: true }) }).first()
        await row.waitFor({ timeout: 15_000 })
        if (await row.getAttribute('aria-expanded') !== 'true') await row.click()
        await expect.poll(() => row.getAttribute('aria-expanded')).toBe('true')
      }

      stage = 'grouped workspaces'
      await expandWorkspace(ALPHA)
      await expandWorkspace(BETA)
      await ui.getByText('Alpha-only baseline', { exact: true }).click()
      await ui.getByText('DONE', { exact: true }).waitFor({ timeout: 15_000 })
      await expect.poll(() => ui.getByText(SHARED_TITLE, { exact: true }).count()).toBe(2)
      await capture('b10-grouped-two-workspaces', 'Existing grouped UI: two registered workspaces, four synthetic Sessions, colliding chat titles; Alpha-only Session selected. No target workspace filtering is asserted.')

      stage = 'view options menu'
      await ui.getByRole('button', { name: 'View options', exact: true }).click()
      await ui.getByRole('menuitem', { name: 'Workspace Tree', exact: true }).waitFor()
      await capture('b10-current-view-options', 'Actual grouping/order/archive menu; existing preferences, not an accepted target migration policy.')

      stage = 'workspace tree'
      await ui.getByRole('menuitem', { name: 'Workspace Tree', exact: true }).click()
      await expandWorkspace(ALPHA)
      await expandWorkspace(BETA)
      await expect.poll(() => ui.evaluate(() => localStorage.getItem('alakai.workspace.view.v5'))).toContain('workspace-tree')
      await expect.poll(() => ui.getByText(SHARED_TITLE, { exact: true }).count()).toBe(2)
      await capture('b10-workspace-tree', 'Existing Workspace Tree with Beta nested under Alpha by canonical directory path; both workspaces retain their own Session memberships.')

      stage = 'flat list'
      await ui.getByRole('button', { name: 'View options', exact: true }).click()
      await ui.getByRole('menuitem', { name: 'In one list', exact: true }).click()
      await expect.poll(() => ui.evaluate(() => localStorage.getItem('alakai.workspace.view.v5'))).toContain('flat')
      await expect.poll(() => ui.getByText(SHARED_TITLE, { exact: true }).count()).toBe(2)
      await ui.getByText('Beta-only baseline', { exact: true }).waitFor()
      await capture('b10-flat-two-workspaces', 'Existing flat view combines Sessions of Alpha and Beta; active Alpha-only Session remains selected. This is current behavior, not target current-workspace-only acceptance.')

      stage = 'cross-workspace search'
      await ui.getByRole('button', { name: 'Search sessions', exact: true }).click()
      const search = ui.getByRole('textbox', { name: 'Search session names', exact: true })
      await search.fill(SHARED_TITLE)
      const results = ui.getByRole('tree', { name: 'Search results', exact: true }).getByRole('treeitem')
      await expect.poll(() => results.count(), { timeout: 15_000 }).toBe(2)
      await ui.getByRole('status', { name: 'Searching session history…', exact: true }).waitFor({ state: 'hidden', timeout: 15_000 })
      expect(await results.count()).toBe(2)
      await capture('b10-search-shared-across-workspaces', 'Current search returns both same-title Sessions while the Alpha-only conversation remains active; the synthetic inventory disambiguates memberships. This does not implement target local search.')

      stage = 'single-workspace search match'
      await search.fill('Beta-only baseline')
      await expect.poll(() => results.count(), { timeout: 15_000 }).toBe(1)
      await results.getByText('Beta-only baseline', { exact: true }).waitFor()
      await ui.getByRole('status', { name: 'Searching session history…', exact: true }).waitFor({ state: 'hidden', timeout: 15_000 })
      expect(await results.count()).toBe(1)
      await capture('b10-search-beta-from-alpha-conversation', 'Existing aggregate search finds Beta-only Session while Alpha conversation remains open; no navigation or running task was initiated.')

      stage = 'empty search result'
      await search.fill('p01-no-synthetic-session-has-this-title')
      await ui.getByText('No matching sessions', { exact: true }).waitFor({ timeout: 15_000 })
      expect(await results.count()).toBe(0)
      await capture('b10-search-no-match', 'Current trustworthy zero search result after a completed query; no registry/error/denied behavior is implied.')
      const redact = (_key: string, value: unknown): unknown => typeof value === 'string' ? value.replace(/https?:\/\/[^\s"'<>]+/g, '[URL omitted]') : value
      await writeFile(join(OUTPUT, 'console.json'), `${JSON.stringify({ pageErrors: tripwire.pageErrors, warnings: tripwire.warnings }, redact, 2)}\n`)
      expect(tripwire.pageErrors).toEqual([])
      expect(tripwire.warnings).toEqual([])
      await writeFile(join(OUTPUT, 'result.json'), `${JSON.stringify({ status: 'captured; visual review pending', captures: captures.length, modelRequests: 'none requested', scope: 'B10 existing grouped/tree/flat/search only; B11 target selection/filtering not accepted' }, null, 2)}\n`)
    } catch (error) {
      if (page !== undefined) {
        await page.screenshot({ path: join(OUTPUT, 'failure.png'), fullPage: true })
        await writeFile(join(OUTPUT, 'failure.aria.yml'), `${await page.locator('body').ariaSnapshot()}\n`)
      }
      const message = (error instanceof Error ? error.message : String(error)).replace(/https?:\/\/[^\s"'<>]+/g, '[URL omitted]')
      await writeFile(join(OUTPUT, 'result.json'), `${JSON.stringify({ status: 'failed', stage, message, captures: captures.length }, null, 2)}\n`)
      throw error
    }
  }, 180_000)
})
