/** The preset settings page selects a preset and shows what it declares; creating one starts a Creator-mode task. */
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { SessionId } from '@alakai-harness/alakai-session'
import { compareOrRefreshGolden, launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold } from './scaffold.ts'
import { openSettings, RU_BROWSER_LOCALE, connectFreshWorkspaceRu, saveFailureShot } from './support.ts'

const EXPECTED = fileURLToPath(new URL('./expected/agent-preset-authoring', import.meta.url))
const picker = fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url))
const mode = webSnapshotMode()

describe('web e2e: preset roster guidance', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  beforeAll(async () => {
    scaffold = await launchWebScaffold({ profile: { packages: [] }, developerTools: true, extraOverlayPath: picker })
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { width: 1680, height: 1000 }, locale: RU_BROWSER_LOCALE })
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await openSettings(page, 'ru')
    await page.getByRole('region', { name: 'Настройки' }).getByRole('button', { name: 'Настройки агента' }).click()
    await page.getByRole('heading', { name: 'Настройки агента' }).waitFor()
  }, 120_000)
  afterAll(async () => { await browser?.close(); await scaffold?.close() })

  it('shows the shipped roster with mode help and a read-only view, and no editing actions', async () => {
    onTestFailed(() => saveFailureShot(page, 'preset-roster-section'))
    await expect.poll(() => page.locator('[data-agent-preset-id]').count()).toBe(4)
    const settings = page.getByRole('region', { name: 'Настройки' })
    const snapshot = await settings.ariaSnapshot()
    await compareOrRefreshGolden(join(EXPECTED, 'section.expected.md'), snapshot, mode)
    expect(snapshot).toContain('Позвольте агенту помочь мне создать пресет')
    expect(snapshot).toContain('Посмотреть конфигурацию: Стандартный режим')
    expect(snapshot).not.toContain('Копировать пресет')
    expect(snapshot).not.toContain('Редактировать плагин')
    expect(snapshot).not.toContain('Открыть каталог')
    expect(snapshot).not.toContain('Удалить')
  })

  it('reads mode details and examples without changing the new-task default', async () => {
    onTestFailed(() => saveFailureShot(page, 'preset-roster-guide'))
    const settings = page.getByRole('region', { name: 'Настройки' })
    const trigger = settings.getByRole('button', { name: 'Подробности режима: Режим PTC', exact: true })
    await trigger.click()
    const guide = page.getByRole('dialog', { name: 'Режим PTC', exact: true })
    await guide.getByRole('tabpanel').getByRole('heading').first().waitFor()
    await guide.getByRole('tab', { name: 'Как использовать', exact: true }).click()
    await guide.getByRole('tabpanel').getByRole('heading').first().waitFor()
    await guide.getByRole('tab', { name: 'Как использовать', exact: true }).press('Escape')
    await guide.waitFor({ state: 'detached' })
    expect(await trigger.evaluate(element => document.activeElement === element)).toBe(true)
    expect(await settings.locator('[data-agent-preset-id="standard"] button[aria-pressed="true"]').count()).toBe(1)
  })

  it('views a shipped composition read-only', async () => {
    onTestFailed(() => saveFailureShot(page, 'preset-roster-view'))
    const settings = page.getByRole('region', { name: 'Настройки' })
    await settings.getByRole('button', { name: 'Посмотреть конфигурацию: Режим PTC', exact: true }).click()
    const viewer = page.getByRole('dialog', { name: 'Посмотреть конфигурацию · Режим PTC', exact: true })
    await viewer.waitFor({ timeout: 10_000 })
    // The real shipped declaration, not a golden: the viewer shows whatever
    // the deployment ships, and this lane only asserts it is shown read-only
    // in the Loader's own dialect.
    const shown = await viewer.locator('pre').textContent()
    expect(shown).toContain("- id: persona\n  name: '@alakai-harness/alakai-persona'\n")
    expect(shown).toContain('- id: workflow-ptc\n')
    expect(shown).toContain("disabled: !!js process.platform === 'win32'\n")
    expect(shown).not.toContain('__jsExpr')
    expect(await viewer.getByRole('textbox').count()).toBe(0)
    await viewer.getByRole('button', { name: 'Закрыть', exact: true }).last().click()
    await viewer.waitFor({ state: 'detached', timeout: 10_000 })
    expect(await settings.locator('[data-agent-preset-id="standard"] button[aria-pressed="true"]').count()).toBe(1)
  })

  it('starts a Creator-mode task from the section entry', async () => {
    onTestFailed(() => saveFailureShot(page, 'preset-roster-creator'))
    // The entry stages the self-referential preset and lands a new task on it,
    // so the flow needs a connected workspace to enter.
    await page.getByRole('region', { name: 'Настройки' }).getByRole('button', { name: 'Вернуться в чат', exact: true }).last().click()
    await connectFreshWorkspaceRu(page, scaffold.workspaceCwd)
    await openSettings(page, 'ru')
    const settings = page.getByRole('region', { name: 'Настройки' })
    await settings.getByRole('button', { name: 'Настройки агента' }).click()
    await settings.getByRole('button', { name: 'Позвольте агенту помочь мне создать пресет', exact: true }).click()
    await settings.waitFor({ state: 'detached', timeout: 10_000 })
    await expect.poll(async () => {
      const id = await page.locator('[data-conversation-session]:visible').first().getAttribute('data-conversation-session')
      if (id === null) return undefined
      const session = scaffold.ctx.sessions.get(SessionId(id))
      return session === undefined ? undefined : scaffold.ctx.sessionProjections.snapshot(session).values.agentPreset
    }, { timeout: 15_000 }).toBe('cordis')
    const visible = page.locator('[data-conversation-session]:visible').first()
    const id = SessionId((await visible.getAttribute('data-conversation-session'))!)
    expect(await visible.locator('[data-composer-input]').innerText()).toBe('')
    expect(scaffold.ctx.sessions.get(id)!.snapshotEvents().some(event => event.type === 'user/message' || event.type === 'turn/start')).toBe(false)
    expect(scaffold.ctx.agentPresets.defaultId).toBe('standard')
    const capture = process.env.ALAKAI_P10_CAPTURE_DIR
    if (capture !== undefined) await page.screenshot({ path: join(capture, 'creator-draft-ru-wide-light.png') })
  })

  it('runs without page errors or model calls', () => { expect(tripwire.pageErrors).toEqual([]) })
})
