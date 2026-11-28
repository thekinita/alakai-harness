/** The built composer selects a declared model and effort through one popup and the real Host writer. */
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { chromium, webkit, type Page } from 'playwright'
import { expect, it, onTestFailed, onTestFinished } from 'vitest'
import {
  captureStableAria, compareOrRefreshGolden, launchWebScaffold, readPersistedEvents, watchConsole, webSnapshotMode,
} from './scaffold.ts'
import { RU_BROWSER_LOCALE, connectFreshWorkspace, connectFreshWorkspaceRu, saveFailureShot } from './support.ts'

const defaults = fileURLToPath(new URL('./declared-reasoning.overlay.yml', import.meta.url))
const picker = fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url))
const expected = fileURLToPath(new URL('./expected/declared-reasoning', import.meta.url))
const mode = webSnapshotMode()

async function capture(page: Page, name: string): Promise<void> {
  const directory = process.env.ALAKAI_P10_CAPTURE_DIR
  if (directory !== undefined) await page.screenshot({ path: join(directory, name), animations: 'disabled' })
}

it.skipIf(mode === 'record').each([
  { name: 'Chromium', engine: chromium },
  { name: 'WebKit', engine: webkit },
])('selects and clears real reasoning overrides in one composer popup ($name)', async ({ engine }) => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: [defaults, picker] })
  onTestFinished(() => scaffold.close())
  await scaffold.ctx.settings.update('llm-pi-ai', { providers: {
    'acme-gateway': {
      displayName: 'Acme Gateway',
      api: 'openai-completions',
      baseURL: 'https://gateway.acme.example/v1',
      reasoning: 'high',
      models: [
        { id: 'acme-think', name: 'Acme Think' },
        { id: 'acme-swift', name: 'Acme Swift' },
        { id: 'acme-lite', name: 'Acme Lite' },
        { id: 'acme-long', name: 'Acme Model with a descriptive name that needs more space' },
      ].map(model => ({ ...model, reasoningEfforts: { off: null, high: 'high', max: 'ultra' } })),
    },
    'acme-plain': {
      displayName: 'Acme Plain',
      api: 'openai-completions',
      baseURL: 'https://plain.acme.example/v1',
      models: [{ id: 'plain', name: 'Acme Without Reasoning', reasoningEfforts: false }],
    },
  } })

  const browser = await engine.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: RU_BROWSER_LOCALE, colorScheme: 'dark' })
  onTestFailed(() => saveFailureShot(page, 'web-e2e-declared-reasoning-' + engine.name()))
  const diagnostics = watchConsole(page)
  await page.goto(scaffold.authenticatedUrl)
  await connectFreshWorkspaceRu(page, scaffold.workspaceCwd)
  const sessionId = (await scaffold.ctx.sessionPersistence.list())[0]!.header.id
  const deepLink = new URL(scaffold.authenticatedUrl)
  deepLink.searchParams.set('session', sessionId)
  const current = { provider: 'acme-gateway', model: 'acme-think' }
  const lastSelection = async () => (await readPersistedEvents(scaffold, sessionId)).findLast(event => event.type === 'model/selection')?.data
  const input = page.locator('[data-composer-input][contenteditable="true"]')
  const trigger = page.getByRole('button', { name: /^Выберите модель/ })
  const panel = page.locator('[aria-label="Модель и рассуждения"][id$="-menu"]')
  const effort = panel.getByRole('group', { name: 'Усилие', exact: true })
  const reset = panel.getByRole('menuitem', { name: 'Сбросить усилие к значению модели по умолчанию' })
  const modelRow = panel.getByRole('menuitem', { name: /^Модель/ })
  const open = async () => {
    await trigger.click()
    await panel.waitFor()
  }

  await scaffold.ctx.sessionController.selectModel({ sessionId, ...current, reasoningEffort: 'high' })
  await expect.poll(lastSelection).toEqual({ ...current, reasoningEffort: 'high' })
  await input.fill('Черновик остаётся в этом чате')
  await page.locator('input[type="file"]').setInputFiles({
    name: 'draft-note.txt', mimeType: 'text/plain', buffer: Buffer.from('Synthetic draft attachment'),
  })
  const attachment = page.getByTitle('draft-note.txt')
  await attachment.waitFor()
  const lockedScope = await page.locator('[data-session-scope]').first().getAttribute('title')
  await trigger.press('Enter')
  await panel.waitFor()
  expect(await trigger.locator('svg[data-icon="dsw-icon-chevron-down-outline-regular"]').count()).toBe(1)
  expect(await effort.getByRole('menuitemradio').allTextContents()).toEqual(['Off', 'High', 'Max'])
  expect(await effort.getByRole('menuitemradio', { name: 'High' }).getAttribute('aria-checked')).toBe('true')
  expect(await panel.getByText('По умолчанию: High', { exact: true }).isVisible()).toBe(true)
  await compareOrRefreshGolden(join(expected, 'ui.expected.md'),
    await captureStableAria(page, '[aria-label="Модель и рассуждения"][id$="-menu"]', scaffold.workspaceCwd), mode)
  if (engine === chromium) await capture(page, 'model-effort-ru-1440-dark.png')

  const requests: string[] = []
  page.on('request', request => {
    const pathname = new URL(request.url()).pathname
    if (pathname === '/api/session/selectModel') requests.push(pathname)
  })
  const intercepted = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  await page.route('**/api/session/selectModel', async route => {
    const payload = route.request().postDataJSON() as { rpcId: string }
    intercepted.resolve()
    await release.promise
    await route.fulfill({ json: {
      type: 'server-response', rpcId: payload.rpcId,
      result: { ok: false, error: { code: 'session/writer-held', message: 'Synthetic writer refusal', details: { sessionId } } },
    } })
  }, { times: 1 })
  try {
    await reset.press('Enter')
    await intercepted.promise
    expect(await trigger.getAttribute('aria-busy')).toBe('true')
    expect(await reset.isDisabled()).toBe(true)
    expect(await effort.getByRole('menuitemradio', { name: 'Max' }).isDisabled()).toBe(true)
    expect(requests).toHaveLength(1)
  } finally {
    release.resolve()
  }
  await panel.getByRole('alert').waitFor()
  expect(await lastSelection()).toEqual({ ...current, reasoningEffort: 'high' })
  await compareOrRefreshGolden(join(expected, 'pointer-menu.expected.md'),
    await captureStableAria(page, '[aria-label="Модель и рассуждения"][id$="-menu"]', scaffold.workspaceCwd), mode)
  await panel.getByRole('button', { name: 'Повторить' }).click()
  await panel.waitFor({ state: 'detached' })
  await expect.poll(lastSelection).toEqual(current)
  await expect.poll(() => trigger.evaluate(node => node === document.activeElement)).toBe(true)
  expect(requests).toHaveLength(2)

  await open()
  expect(await reset.isDisabled()).toBe(true)
  const high = effort.getByRole('menuitemradio', { name: 'High' })
  const max = effort.getByRole('menuitemradio', { name: 'Max' })
  await high.press('ArrowRight')
  await expect.poll(() => max.evaluate(node => node === document.activeElement)).toBe(true)
  await max.press('Enter')
  await panel.waitFor({ state: 'detached' })
  await expect.poll(lastSelection).toEqual({ ...current, reasoningEffort: 'max' })
  await open()
  await reset.click()
  await panel.waitFor({ state: 'detached' })
  await expect.poll(lastSelection).toEqual(current)
  expect(await input.innerText()).toBe('Черновик остаётся в этом чате')
  expect(await attachment.isVisible()).toBe(true)
  expect(await page.locator('[data-session-scope]').first().getAttribute('title')).toBe(lockedScope)

  await open()
  const onePanel = await panel.elementHandle()
  await modelRow.click()
  const search = panel.getByRole('searchbox', { name: 'Поиск моделей…' })
  await expect.poll(() => search.evaluate(node => node === document.activeElement)).toBe(true)
  expect(await onePanel!.evaluate(node => node.isConnected && node.getAttribute('role') === 'group')).toBe(true)
  const swift = panel.getByRole('menuitemradio', { name: 'Acme Swift', exact: true })
  await swift.hover()
  await page.mouse.down()
  try {
    expect(await search.evaluate(node => node === document.activeElement)).toBe(true)
    await panel.getByText('Acme Gateway', { exact: true }).hover()
  } finally {
    await page.mouse.up()
  }
  expect(requests).toHaveLength(4)
  await panel.getByRole('menuitem', { name: 'Назад', exact: true }).click()
  await expect.poll(() => modelRow.evaluate(node => node === document.activeElement)).toBe(true)
  await onePanel!.dispose()
  await modelRow.click()
  await swift.click()
  await expect.poll(lastSelection).toEqual({ provider: 'acme-gateway', model: 'acme-swift' })
  await open()
  await modelRow.click()
  await panel.getByRole('menuitemradio', { name: 'Acme Without Reasoning', exact: true }).click()
  await expect.poll(lastSelection).toEqual({ provider: 'acme-plain', model: 'plain' })
  await open()
  expect(await effort.count()).toBe(0)
  expect(await reset.count()).toBe(0)
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached' })
  await expect.poll(() => trigger.evaluate(node => node === document.activeElement)).toBe(true)
  expect(await attachment.isVisible()).toBe(true)

  await page.goto(deepLink.href)
  await expect.poll(() => trigger.getAttribute('aria-label')).toContain('Acme Without Reasoning')
  expect(await input.innerText()).toBe('Черновик остаётся в этом чате')
  expect(diagnostics.pageErrors).toEqual([])

  if (engine === chromium) {
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US', colorScheme: 'light', hasTouch: true, isMobile: true })
    await mobile.goto(scaffold.authenticatedUrl)
    await connectFreshWorkspace(mobile, scaffold.workspaceCwd, 'Mobile model fixture')
    const mobileSession = (await scaffold.ctx.sessionPersistence.list()).find(({ header }) => header.id !== sessionId)!.header.id
    const mobileSelection = async () => (await readPersistedEvents(scaffold, mobileSession)).findLast(event => event.type === 'model/selection')?.data
    const model = mobile.getByRole('button', { name: /^Select model, current Acme/ })
    const popup = mobile.locator('[aria-label="Model and reasoning effort"][id$="-menu"]')
    await model.tap()
    await popup.getByRole('menuitem', { name: /^Model/ }).tap()
    const longModel = 'Acme Model with a descriptive name that needs more space'
    await popup.getByRole('menuitemradio', { name: longModel, exact: true }).tap()
    await expect.poll(mobileSelection).toEqual({ provider: 'acme-gateway', model: 'acme-long' })
    await popup.waitFor({ state: 'detached' })
    await expect.poll(() => model.getAttribute('aria-label')).toContain(longModel)
    await model.tap()
    await popup.getByRole('menuitemradio', { name: 'Max' }).tap()
    await expect.poll(mobileSelection).toEqual({ provider: 'acme-gateway', model: 'acme-long', reasoningEffort: 'max' })
    await popup.waitFor({ state: 'detached' })
    await model.tap()
    const bounds = (await popup.boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390)
    expect(await mobile.locator('html').evaluate(node => node.scrollWidth)).toBe(390)
    await capture(mobile, 'model-effort-en-390-light.png')
    await popup.getByRole('menuitem', { name: 'Reset effort to model default' }).tap()
    await expect.poll(mobileSelection).toEqual({ provider: 'acme-gateway', model: 'acme-long' })
  }
}, 120_000)
