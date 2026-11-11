/** P01 baseline capture against the real keyless scaffold; no model requests or golden updates. */
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, describe, expect, it } from 'vitest'
import { createMessage, createUserMessage } from '@alakai-harness/alakai-llm'
import { SESSION_FORMAT_VERSION } from '@alakai-harness/alakai-session'
import { launchWebScaffold, seedSession, watchConsole, type WebScaffold } from './scaffold.ts'
import { openSettings } from './support.ts'

const OUTPUT = fileURLToPath(new URL('../../../.ui-review/pajamas/p01/inventory/evidence-required', import.meta.url))
const PICKER = fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url))
const SEED_COUNT = 24

interface CaptureRecord {
  readonly id: string
  readonly capturedAt: string
  readonly width: number
  readonly height: number
  readonly sha256: string
  readonly note: string
}

describe('Pajamas P01 mandatory real baseline captures', () => {
  let scaffold: WebScaffold | undefined
  let browser: Browser | undefined
  let page: Page | undefined
  const captures: CaptureRecord[] = []

  afterAll(async () => {
    try { await browser?.close() } finally { await scaffold?.close() }
  })

  it('captures populated Conversation, dock, scrolled sidebar, settled rail and Settings inventory', async () => {
    let stage = 'launch'
    await mkdir(OUTPUT, { recursive: true })
    try {
      scaffold = await launchWebScaffold({ extraOverlayPath: PICKER })
      // Current typed messages avoid depending on historical fixture prompt-source migrations.
      const seed = [
        { type: 'session', version: SESSION_FORMAT_VERSION, id: '{{session:1}}', createdAt: 0, isSeeded: false, cwd: '{{cwd}}', delegationDepth: 0 },
        { type: 'turn/start', data: { turn: 1 } },
        { type: 'user/message', data: createUserMessage({ content: [{ type: 'text', text: 'Show the P01 synthetic baseline.' }], source: { kind: 'user' } }), surfaceOp: 'append' },
        { type: 'step/start', data: { turn: 1, step: 1 } },
        { type: 'assistant/message', data: { turn: 1, step: 1, stream: [], message: createMessage({ role: 'assistant', content: [{ type: 'text', text: 'DONE' }], source: { kind: 'model', provider: 'fixture', model: 'fixture' } }) }, surfaceOp: 'append' },
        { type: 'step/end', data: { turn: 1, step: 1 } },
        { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
      ].map(record => JSON.stringify(record)).join('\n') + '\n'
      for (let index = 0; index < SEED_COUNT; index += 1) {
        await seedSession(scaffold, seed, `pajamas-p01-${String(index).padStart(2, '0')}`)
      }
      await writeFile(join(scaffold.workspaceCwd, 'a.txt'), 'alpha\n')
      await writeFile(join(scaffold.workspaceCwd, 'b.txt'), 'beta\n')
      browser = await chromium.launch()
      page = await browser.newPage({ viewport: { width: 1440, height: 800 }, locale: 'en-US', colorScheme: 'light' })
      const currentPage = page
      const tripwire = watchConsole(currentPage)
      await currentPage.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
      await currentPage.locator('[data-sidebar-list-area]').waitFor({ timeout: 30_000 })

      const capture = async (id: string, note: string): Promise<void> => {
        await currentPage.mouse.move(1430, 790)
        await currentPage.waitForFunction(() => document.querySelector('[data-animating]') === null)
        const png = await currentPage.screenshot({ path: join(OUTPUT, `${id}.png`), fullPage: true })
        await writeFile(join(OUTPUT, `${id}.aria.yml`), `${await currentPage.locator('body').ariaSnapshot()}\n`)
        const viewport = currentPage.viewportSize()
        if (viewport === null) throw new Error('Baseline capture requires a fixed viewport')
        captures.push({ id, capturedAt: new Date().toISOString(), ...viewport, sha256: createHash('sha256').update(png).digest('hex'), note })
        await writeFile(join(OUTPUT, 'manifest.json'), `${JSON.stringify({ kind: 'Actual original scaffold UI; visual review required', captures }, null, 2)}\n`)
      }

      stage = 'reveal long sidebar'
      const bucket = currentPage.getByText('Ungrouped', { exact: true }).locator('..').locator('..')
      await bucket.waitFor({ timeout: 15_000 })
      if (await bucket.getAttribute('aria-expanded') !== 'true') {
        await currentPage.getByText('Ungrouped', { exact: true }).click()
      }
      const rows = currentPage.locator('[role="tree"][aria-label="Sessions"] [role="treeitem"]')
      await expect.poll(async () => {
        const more = currentPage.getByRole('button', { name: /Show \d+ more sessions/ })
        if (await rows.count() < SEED_COUNT && await more.count() > 0) await more.click()
        return rows.count()
      }, { timeout: 30_000 }).toBeGreaterThanOrEqual(SEED_COUNT)
      const list = currentPage.locator('[data-sidebar-list-area]')
      await expect.poll(() => list.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true)
      await list.evaluate(node => { node.scrollTop = node.scrollHeight })
      await expect.poll(() => list.evaluate(node => node.scrollTop)).toBeGreaterThan(0)
      await currentPage.getByRole('button', { name: 'Collapse sidebar', exact: true }).waitFor()
      await capture('b05-long-sidebar-scrolled-en-light-wide', '24 real cold-seeded Sessions; actual list overflow and nonzero scrollTop. Current collapse position is baseline, not target acceptance.')

      stage = 'open populated history'
      await list.evaluate(node => { node.scrollTop = 0 })
      // The first treeitem is the Ungrouped header; the next is a persisted Session.
      await rows.nth(1).click()
      await currentPage.getByText('DONE', { exact: true }).waitFor({ timeout: 20_000 })
      await currentPage.getByRole('tab', { name: 'Chat', exact: true }).waitFor()
      await capture('b02-populated-chat-en-light-wide', 'Current-format synthetic Session cold history over real HTTP/Remote; no model request. Conversation Session header is distinct from future global app header.')

      stage = 'open real right dock'
      await currentPage.locator('[data-sidebar-right-expand]').click()
      await currentPage.locator('[data-rightbar-col] [data-sidebar-right-open]').waitFor({ timeout: 15_000 })
      await expect.poll(() => currentPage.locator('[data-rightbar-col]').evaluate(node => node.getBoundingClientRect().width)).toBeGreaterThan(100)
      await capture('b02-populated-chat-right-dock-en-light-wide', 'Synthetic populated Chat with actual production right dock and its default tab/guide; no fabricated external browser or document content.')

      stage = 'capture Trajectory'
      await currentPage.getByRole('tab', { name: 'Trajectory', exact: true }).click()
      await currentPage.locator('[data-trajectory-scroll]').waitFor({ timeout: 15_000 })
      await capture('b02-populated-trajectory-right-dock-en-light-wide', 'Same persisted Session in real Trajectory view with right dock open.')
      await currentPage.getByRole('tab', { name: 'Chat', exact: true }).click()

      stage = 'settle collapsed rail'
      await currentPage.getByRole('button', { name: 'Collapse sidebar', exact: true }).click()
      await currentPage.locator('[data-sidebar-collapsed="true"]').waitFor()
      const railToggle = currentPage.locator('[data-sidebar-toggle]')
      await railToggle.waitFor({ state: 'visible' })
      await expect.poll(() => currentPage.locator('[class*="sidebarCol"]').first().evaluate(node => node.getBoundingClientRect().width)).toBeLessThanOrEqual(80)
      await capture('b05-settled-collapsed-rail-en-light-wide', 'Collapsed frame track and rendered expand control after animation settlement; supersedes earlier transition screenshot.')
      await railToggle.click()
      await currentPage.getByRole('button', { name: 'Collapse sidebar', exact: true }).waitFor()

      stage = 'settled Settings inventory'
      await openSettings(currentPage, 'en')
      const settings = currentPage.getByRole('dialog', { name: 'Settings', exact: true })
      await settings.getByRole('button', { name: 'Built-in plugins', exact: true }).click()
      const preset = settings.getByRole('button', { name: 'Choose the agent preset to inspect', exact: true })
      await preset.waitFor({ timeout: 20_000 })
      expect(await preset.textContent()).toBe('Standard mode (default)')
      expect(await settings.getByText('Reading plugins…', { exact: true }).count()).toBe(0)
      await capture('b03-settings-inventory-settled-en-light-wide', 'Actual read-only Built-in plugins inventory with preset switcher populated; original Settings remains a modal baseline.')
      await writeFile(join(OUTPUT, 'console.json'), `${JSON.stringify({ pageErrors: tripwire.pageErrors, warnings: tripwire.warnings }, null, 2)}\n`)
      expect(tripwire.pageErrors).toEqual([])
      expect(tripwire.warnings).toEqual([])
      await writeFile(join(OUTPUT, 'result.json'), `${JSON.stringify({ status: 'captured; visual review pending', captures: captures.length, modelRequests: 'none requested' }, null, 2)}\n`)
    } catch (error) {
      if (page !== undefined) {
        await page.screenshot({ path: join(OUTPUT, 'failure.png'), fullPage: true })
        await writeFile(join(OUTPUT, 'failure.aria.yml'), `${await page.locator('body').ariaSnapshot()}\n`)
      }
      await writeFile(join(OUTPUT, 'result.json'), `${JSON.stringify({ status: 'failed', stage, message: error instanceof Error ? error.message : String(error), captures: captures.length }, null, 2)}\n`)
      throw error
    }
  }, 180_000)
})
