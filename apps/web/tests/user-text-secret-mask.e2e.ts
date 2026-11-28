/** A cold-seeded user message that carries a credential draws it masked behind its reveal control. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import type { WorkspaceId } from '@alakai-harness/alakai-workspace/types'
import {
  assertFixtureInventory, compareOrRefreshGolden, fixtureUserPrompts,
  launchWebScaffold, parseSeedFixture, renderSeedFixture, seedSession, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { newEnglishPage, openWebFixtureSessionRow, saveFailureShot } from './support.ts'

const SNAPSHOT_DIR = fileURLToPath(new URL('../../../snapshots/web/user-text-secret-mask', import.meta.url))
// Borrowed read-only: this scenario needs any settled user message, not a new recording.
const SEED = fileURLToPath(new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url))
const MODE = webSnapshotMode()
const sessionKey = 'user-text-secret-mask'
// Assembled at run time so the repository holds no literal in a credential format.
const KEY = ['sk', '-', '0123456789abcdef0123456789abcdef'].join('')
const PROMPT = `${KEY} is the key for this task.`

describe('web e2e: credential mask in user text', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  let workspaceId: WorkspaceId

  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    const source = await readFile(SEED, 'utf8')
    const { headerLine, events } = parseSeedFixture(source)
    const raw = renderSeedFixture(headerLine, events.map(event => event.type === 'user/message' && event.data.source.kind === 'user'
      ? { ...event, data: { ...event.data, content: [{ type: 'text', text: PROMPT }] } }
      : event))
    expect(fixtureUserPrompts(raw), 'adapted seed must carry the credential prompt').toContain(PROMPT)
    const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'Mask fixture')
    workspaceId = workspace.id
    await workspace.attachSession(await seedSession(scaffold, raw, sessionKey))
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.addInitScript(workspaceId => {
      localStorage.setItem('alakai.workspace.current', JSON.stringify({ workspaceId }))
    }, workspace.id)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await openWebFixtureSessionRow(page, 'Mask fixture', sessionKey)
    await page.getByRole('button', { name: 'Show secret', exact: true }).waitFor()
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('masks the credential in the bubble and reveals it from its own control', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-user-text-secret-mask'))
    const text = page.locator('[class*="bubble"]', { has: page.locator('[data-secret]') })
    await compareOrRefreshGolden(join(SNAPSHOT_DIR, 'bubble.expected.md'), await text.ariaSnapshot(), MODE)
    expect(await text.textContent()).not.toContain(KEY)
    const run = page.locator('[data-secret]')
    // The mask marks and the control share one vertical center.
    const centers = await run.evaluate((box) => {
      const middle = (element: Element): number => {
        const rect = element.getBoundingClientRect()
        return rect.top + rect.height / 2
      }
      const [value, control] = [...box.children]
      return { mask: middle(value!.lastElementChild!), control: middle(control!) }
    })
    expect(Math.abs(centers.control - centers.mask)).toBeLessThanOrEqual(1)
    const masked = { run: await run.boundingBox(), bubble: await text.boundingBox() }
    await page.getByRole('button', { name: 'Show secret', exact: true }).press('Space')
    await expect.poll(() => text.textContent()).toBe(PROMPT)
    // The monospace run keeps one mask character per original character, so revealing does not move the line.
    const revealed = { run: await run.boundingBox(), bubble: await text.boundingBox() }
    for (const part of ['run', 'bubble'] as const) {
      expect(revealed[part]).not.toBeNull()
      expect(masked[part]).not.toBeNull()
      for (const edge of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(revealed[part]![edge] - masked[part]![edge])).toBeLessThan(1)
      }
    }
    const hide = page.getByRole('button', { name: 'Hide secret', exact: true })
    expect(await hide.evaluate(node => node === document.activeElement)).toBe(true)
    await hide.press('Enter')
    await expect.poll(() => text.textContent()).not.toContain(KEY)
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
    await assertFixtureInventory(SNAPSHOT_DIR, ['bubble.expected.md'])
  })

  it('keeps the Russian credential control within a touch-width message', async () => {
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', colorScheme: 'dark', hasTouch: true, isMobile: true })
    try {
      await mobile.addInitScript(id => {
        localStorage.setItem('alakai.workspace.current', JSON.stringify({ workspaceId: id }))
      }, workspaceId)
      const url = new URL(scaffold.authenticatedUrl)
      url.searchParams.set('session', sessionKey)
      await mobile.goto(url.href)
      const secret = mobile.locator('[data-secret]')
      const show = secret.getByRole('button', { name: 'Показать секрет', exact: true })
      await show.waitFor()
      expect(await secret.textContent()).not.toContain(KEY)
      expect(await mobile.locator('html').evaluate(node => node.scrollWidth)).toBe(390)
      const capture = process.env.ALAKAI_P10_CAPTURE_DIR
      if (capture !== undefined) await mobile.screenshot({ path: join(capture, 'secret-mask-ru-390-dark.png') })
      await show.tap()
      await expect.poll(() => secret.textContent()).toContain(KEY)
      expect(await mobile.locator('html').evaluate(node => node.scrollWidth)).toBe(390)
      await secret.getByRole('button', { name: 'Скрыть секрет', exact: true }).tap()
      await expect.poll(() => secret.textContent()).not.toContain(KEY)
    } finally {
      await mobile.close()
    }
  })
})
