// Web e2e scenario: the configuration pages on the Plugins page — the official
// pages a deployment's exposed host-plane namespaces produce, one field edited
// through the real wire down to `$ALAKAI_HOME/cordis.patch.yml`, the override badge
// and reset that layering produces, and a community bundle's row configuration
// registered by its own browser half. Zero model calls: everything is client
// state plus the settings document and the profile on a blank frame, so there
// is no fixture and a stray stream would fail loud on the open llm seam.
import { mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Browser, Locator, Page } from 'playwright'
import { chromium } from 'playwright'
import { HIDDEN_BUNDLES } from '@alakai-harness/alakai-official-bundles'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { join } from 'node:path'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { RU_BROWSER_LOCALE, saveFailureShot , openPluginManager } from './support.ts'

const SNAPSHOT_DIR = fileURLToPath(new URL('./expected/plugin-config', import.meta.url))
const OFFICIAL_EXPECTED = join(SNAPSHOT_DIR, 'official.expected.md')
const ROW_EXPECTED = join(SNAPSHOT_DIR, 'row.expected.md')
const BUNDLE_EXPECTED = join(SNAPSHOT_DIR, 'bundle.expected.md')
const FIXTURE_PLUGINS = fileURLToPath(new URL('./fixtures/plugins', import.meta.url))
const MODE = webSnapshotMode()
const UNUSED_KEY_ENV = 'ALAKAI_PLUGIN_CONFIG_E2E_UNUSED_KEY'

describe('web e2e: plugin configuration pages', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  let composedTimeout: string

  beforeAll(async () => {
    // The live-client fixture is a bundle with a browser half; switched on
    // below, that half registers its row's configuration into the page.
    // Legacy Messages search names an unset credential so the goldens show the
    // unconfigured key whatever keys the host environment carries.
    scaffold = await launchWebScaffold({
      extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
      deepSeekSearch: { apiKeyEnv: UNUSED_KEY_ENV },
      profile: { packages: [{ dir: join(FIXTURE_PLUGINS, 'fixture-live-client') }] },
    })
    composedTimeout = String(scaffold.ctx.shell.resolve({ command: 'true' }).timeoutMs)
    browser = await chromium.launch()
    // Chinese browser: the pages assert the localized copy the client derives
    // from it, as the rest of the settings surface does.
    page = await browser.newPage({ viewport: { width: 1680, height: 1000 }, locale: RU_BROWSER_LOCALE })
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  /**
   * Show the Plugins page's cards. The scenarios share one page so the
   * settings document accumulates across them. Return from the previously
   * selected detail before exercising the Plugins list.
   */
  async function openPlugins(): Promise<Locator> {
    const panel = page.locator('[data-plugin-panel]')
    if (!await panel.isVisible()) {
      await openPluginManager(page, 'ru')
    }
    await panel.waitFor({ timeout: 10_000 })
    const back = panel.getByRole('button', { name: /^Вернуться к / })
    while (await back.count() > 0) {
      await back.first().click()
    }
    await panel.getByRole('heading', { name: 'Встроенные настройки плагина', exact: true }).waitFor({ timeout: 20_000 })
    return panel
  }

  /** Open one official plugin's page from its card and wait for its form. */
  async function openPage(panel: Locator, title: string): Promise<void> {
    await panel.getByRole('button', { name: `Посмотреть ${title}`, exact: true }).click()
    await panel.locator('[data-plugin-config]').waitFor({ timeout: 10_000 })
  }

  /** The shell page keeps its stable id when its translated title changes. */
  async function openShell(panel: Locator): Promise<void> {
    await panel.locator('[data-plugin-item="shell"]').getByRole('button', { name: /^Посмотреть / }).click()
    await panel.getByLabel('Таймаут команды (мс)', { exact: true }).waitFor()
  }

  /** The settings document as the Host has written it so far. */
  async function settingsDocument(): Promise<string> {
    return readFile(join(scaffold.harnessHome, 'profiles', 'scaffold', 'cordis.patch.yml'), 'utf8').catch(() => '')
  }

  it('validates, retries and resets the Agent loop limit on the built page', async () => {
    const panel = await openPlugins()
    await openPage(panel, 'Цикл агента')
    const parallel = panel.getByLabel('Параллельные вызовы инструментов', { exact: true })
    await parallel.waitFor()
    const defaultValue = await parallel.inputValue()
    const override = defaultValue === '3' ? '4' : '3'
    const save = panel.getByRole('button', { name: 'Сохранить', exact: true })
    await parallel.fill('invalid')
    await expect.poll(() => save.isDisabled()).toBe(true)
    const viewport = page.viewportSize()!
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      const drawer = page.locator('[data-sidebar-drawer]')
      await drawer.waitFor()
      if (await drawer.getAttribute('data-sidebar-collapsed') === null) {
        await page.locator('[data-sidebar-mask]').click({ position: { x: 382, y: 100 } })
      }
      await expect.poll(() => drawer.getAttribute('data-sidebar-collapsed')).toBe('true')
      await parallel.scrollIntoViewIfNeeded()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
      if (process.env.ALAKAI_P08_CAPTURE_DIR) {
        await page.screenshot({ path: join(process.env.ALAKAI_P08_CAPTURE_DIR, 'agent-loop-invalid-ru-390.png'), animations: 'disabled' })
      }
    } finally {
      await page.setViewportSize(viewport)
    }
    await parallel.fill(override)
    await page.route('**/api/settings/mutate', async (route) => {
      const envelope = route.request().postDataJSON() as { rpcId: string }
      await route.fulfill({ json: {
        type: 'server-response', rpcId: envelope.rpcId,
        result: { ok: false, error: { code: 'settings/rejected', message: 'Test write refused', details: {} } },
      } })
    }, { times: 1 })
    await save.click()
    const retry = panel.getByRole('button', { name: 'Повторить сохранение', exact: true })
    await retry.waitFor()
    expect(await parallel.inputValue()).toBe(override)
    expect(await settingsDocument()).not.toContain(`maxParallelToolCalls: ${override}`)
    await retry.click()
    await expect.poll(settingsDocument).toContain(`maxParallelToolCalls: ${override}`)
    await openPage(await openPlugins(), 'Цикл агента')
    await expect.poll(() => parallel.inputValue()).toBe(override)
    await panel.getByRole('button', { name: 'Сбросить настройки по умолчанию' }).click()
    await save.click()
    await expect.poll(settingsDocument).not.toContain('maxParallelToolCalls:')
    await expect.poll(() => parallel.inputValue()).toBe(defaultValue)
  }, 90_000)

  it('keeps configuration pages first and opens the full experimental plugin list separately', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-cards'))
    const panel = await openPlugins()

    // Every page the shipped web composition exposes: the shell executor, the
    // agent loop, subagent selection, and the DeepSeek search provider.
    await panel.getByRole('button', { name: 'Посмотреть Веб-поиск и загрузка', exact: true }).waitFor({ timeout: 20_000 })
    const basic = panel.locator('[data-plugin-group="basic"]')
    expect(await basic.locator('[data-plugin-item]').count()).toBe(4)
    expect(await basic.locator(':scope > ul > li').evaluateAll(cards => cards.map(card => card.getAttribute('data-plugin-item'))))
      .toEqual(['subagent', 'web-search', 'agent-loop', 'shell'])
    for (const title of ['Субагент', 'Веб-поиск и загрузка', 'Цикл агента', 'Ракушка']) {
      expect(await basic.getByRole('button', { name: `Посмотреть ${title}`, exact: true }).count()).toBe(1)
    }
    // A card carries the one-liner; the fields wait for the page.
    expect(await basic.getByText('Ограничьте продолжительность выполнения каждой команды и объем вывода.', { exact: true }).count()).toBe(1)
    expect(await panel.getByLabel('Таймаут команды (мс)').count()).toBe(0)

    const extensions = panel.locator('[data-plugin-group="extensions"]')
    const more = panel.getByRole('button', { name: 'Ещё', exact: true })
    expect(await extensions.getByRole('heading', { name: 'Экспериментальные плагины', exact: true }).count()).toBe(1)
    expect(await extensions.getByRole('button', { name: 'Ещё', exact: true }).textContent()).toBe('Ещё')
    expect(await extensions.getByRole('list').isVisible()).toBe(true)
    expect(await panel.locator('[data-plugin-group="more"]').count()).toBe(0)
    await more.focus()
    await page.keyboard.press('Enter')
    await panel.getByRole('heading', { name: 'Экспериментальные плагины', exact: true, level: 1 }).waitFor()
    // The More list omits the shipped bundles whose own rows do not run (the visibility rule lives in
    // ui-plugin-manager), so it holds fewer cards than the installed optional-bundle list.
    const bundles = await scaffold.ctx.pluginManager.listBundles()
    expect(await panel.locator('[data-plugin-group="more"] [data-plugin-package]').count())
      .toBe(bundles.filter(bundle => !HIDDEN_BUNDLES.has(bundle.name)
        && bundle.name !== '@alakai-harness/alakai-experimental-liveshare'
        && bundle.official && (bundle.listedByDefault !== false || bundle.enabled || bundle.installed)).length)
    expect(await basic.count()).toBe(0)
    expect(await extensions.count()).toBe(0)
    expect(await panel.locator('[data-plugin-group="bundles"]').count()).toBe(0)
    await panel.getByRole('button', { name: 'Посмотреть Инструменты разработчика', exact: true }).click()
    await panel.locator('[data-plugin-detail]').waitFor()
    await panel.getByRole('button', { name: 'Вернуться к Экспериментальные плагины', exact: true }).click()
    await panel.getByRole('heading', { name: 'Экспериментальные плагины', exact: true, level: 1 }).waitFor()
    await panel.getByRole('button', { name: 'Вернуться к плагинам', exact: true }).focus()
    await page.keyboard.press('Space')
    expect(await extensions.getByRole('list').isVisible()).toBe(true)
    expect(await panel.locator('[data-plugin-group="more"]').count()).toBe(0)
    await more.click()
    await page.reload({ waitUntil: 'load' })
    await openPlugins()
    expect(await extensions.getByRole('list').isVisible()).toBe(true)
    expect(await panel.locator('[data-plugin-group="more"]').count()).toBe(0)

    const snapshot = await captureStableAria(page, '[data-plugin-panel]', scaffold.workspaceCwd)
    await compareOrRefreshGolden(OFFICIAL_EXPECTED, snapshot, MODE)
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('selects search and fetch providers independently and keeps each provider’s settings', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-search-api-settings'))
    const panel = await openPlugins()
    await openPage(panel, 'Веб-поиск и загрузка')
    // A menu's accessible name is its label followed by the selected entry, so the menus are found by id.
    const searchMenu = panel.locator('#plugin-config-web-search-provider')
    const fetchMenu = panel.locator('#plugin-config-web-fetch-provider')
    const searchSection = panel.getByRole('region', { name: 'Поставщик веб-поиска', exact: true })
    const fetchSection = panel.getByRole('region', { name: 'Поставщик загрузки веб-страниц', exact: true })
    const count = panel.getByLabel('Результаты по поиску', { exact: true })
    const save = panel.getByRole('button', { name: 'Сохранить', exact: true })
    /** Pick one entry from a menu. */
    async function choose(menu: Locator, label: string): Promise<void> {
      await menu.click()
      await page.getByRole('menuitem', { name: label, exact: true }).click()
    }
    /** Open a menu and read its entries in order, then close it. */
    async function entries(menu: Locator): Promise<string[]> {
      await menu.click()
      const items = await page.getByRole('menuitem').allTextContents()
      await page.keyboard.press('Escape')
      await expect.poll(() => page.getByRole('menuitem').count()).toBe(0)
      return items
    }
    // The shipped composition selects the DeepSeek Search API and local fetch, and the page writes nothing on mount.
    expect(await searchMenu.textContent()).toBe('DeepSeek Search API')
    expect(await fetchMenu.textContent()).toBe('Прямая загрузка')
    expect(await panel.getByRole('button', { name: 'Поставщик веб-поиска DeepSeek Search API', exact: true }).count()).toBe(1)
    expect(await panel.getByRole('button', { name: 'Поставщик загрузки веб-страниц Прямая загрузка', exact: true }).count()).toBe(1)
    expect(await entries(searchMenu)).toEqual(['DeepSeek Search API', 'DeepSeek (прежняя версия)'])
    expect(await entries(fetchMenu)).toEqual(['Прямая загрузка', 'DeepSeek Fetch API'])
    expect(await settingsDocument()).not.toContain('searchProvider:')
    // The page fixes the menu order itself; the Loader imports plugins concurrently, so the
    // Host's registration order is not the YAML row order and only its membership is checked here.
    const hostWeb = scaffold.ctx.get('web') as { listProviders(): Record<'search' | 'fetch', { id: string }[]> } | undefined
    expect(hostWeb?.listProviders().search.map(provider => provider.id).sort()).toEqual(['deepseek-official', 'deepseek-search-api'])
    expect(await panel.getByRole('link', { name: 'Руководство по поиску и получению', exact: true }).getAttribute('href'))
      .toBe('https://api-docs.deepseek.com/guides/search')
    // Each section shows the description its selected provider registered with the Host, in the active language.
    expect(await searchSection.getByText('Напрямую запрашивает поисковый сервис и возвращает заголовки, URL и фрагменты без дополнительного вызова модели. Использует учётную запись DeepSeek текущего разговора или ключ API DeepSeek; возможна оплата API.', { exact: true }).count()).toBe(1)
    expect(await fetchSection.getByText('Загружает URL напрямую с этого компьютера без ключа API и оплаты, включая адреса интрасети и loopback. Декодирует только текст, HTML, JSON и XML; без JavaScript, cookie и PDF. Можно также попробовать DeepSeek Fetch API.', { exact: true }).count()).toBe(1)
    // The Fetch API suggestion is text, not an action.
    expect(await fetchSection.getByRole('button').count()).toBe(1)
    expect(await save.isDisabled()).toBe(true)

    // The Search panel holds only the result count.
    expect(await searchSection.getByRole('textbox').count()).toBe(1)
    expect(await count.inputValue()).toBe('10')
    await count.fill('51')
    await panel.getByText('Введите целое число от 1 до 50 или оставьте поле пустым, чтобы использовать значение по умолчанию.', { exact: true }).waitFor()
    expect(await save.isDisabled()).toBe(true)
    for (const menu of [searchMenu, fetchMenu]) expect(await menu.isDisabled()).toBe(true)
    await count.fill('10')
    expect(await save.isDisabled()).toBe(true)

    // The Fetch API takes no settings here, so its section shows no panel.
    await choose(fetchMenu, 'DeepSeek Fetch API')
    expect(await fetchSection.getByText('Загружает публичные URL на серверах DeepSeek и возвращает Markdown. Использует учётную запись DeepSeek текущего разговора или ключ API DeepSeek, возможна оплата API; адреса интрасети и loopback недоступны.', { exact: true }).count()).toBe(1)
    expect(await fetchSection.getByRole('textbox').count()).toBe(0)
    expect(await fetchSection.getByRole('button').count()).toBe(1)
    await save.click()
    await expect.poll(() => save.isDisabled()).toBe(true)
    await expect.poll(settingsDocument).toContain('fetchProvider: deepseek-fetch-api')

    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await openPlugins()
    await openPage(panel, 'Веб-поиск и загрузка')
    expect(await searchMenu.textContent()).toBe('DeepSeek Search API')
    expect(await fetchMenu.textContent()).toBe('DeepSeek Fetch API')
    const snapshot = await captureStableAria(page, '[data-plugin-panel]', scaffold.workspaceCwd)
    await compareOrRefreshGolden(join(SNAPSHOT_DIR, 'web-search.expected.md'), snapshot, MODE)

    await choose(fetchMenu, 'Прямая загрузка')
    await save.click()
    await expect.poll(() => save.isDisabled()).toBe(true)
    await expect.poll(settingsDocument).not.toContain('fetchProvider: deepseek-fetch-api')

    await choose(searchMenu, 'DeepSeek (прежняя версия)')
    const messagesEndpoint = panel.locator('#plugin-config-web-search-endpoint')
    expect(await panel.getByLabel('Максимум поисков на запрос', { exact: true }).inputValue()).toBe('5')
    await messagesEndpoint.fill('https://messages.test/anthropic/v1')
    await save.click()
    await expect.poll(() => save.isDisabled()).toBe(true)
    await expect.poll(settingsDocument).toContain('searchProvider: deepseek-official')
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await openPlugins()
    await openPage(panel, 'Веб-поиск и загрузка')
    expect(await searchMenu.textContent()).toBe('DeepSeek (прежняя версия)')
    expect(await messagesEndpoint.inputValue()).toBe('https://messages.test/anthropic/v1')
    expect(await entries(searchMenu)).toEqual(['DeepSeek Search API', 'DeepSeek (прежняя версия)'])
    expect(await save.isDisabled()).toBe(true)
    expect(await settingsDocument()).toContain('searchProvider: deepseek-official')
    await choose(searchMenu, 'DeepSeek Search API')
    await count.fill('20')
    await save.click()
    await expect.poll(() => save.isDisabled()).toBe(true)
    await expect.poll(settingsDocument).not.toContain('searchProvider:')
    expect(await settingsDocument()).toContain('count: 20')
    expect(await settingsDocument()).not.toMatch(/ApiKeyEnv:|searchBaseURL:|fetchBaseURL:/)
    expect(tripwire.pageErrors).toEqual([])
  })

  it('saves subagent limits and resets them to the deployment defaults', async () => {
    const panel = await openPlugins()
    await openPage(panel, 'Субагент')
    const depth = panel.getByLabel('Максимальная глубина рекурсии', { exact: true })
    const capacity = panel.getByLabel('Предел параллелизма субагентов', { exact: true })
    expect(await depth.inputValue()).toBe('1')
    expect(await capacity.inputValue()).toBe('8')
    await depth.fill('2')
    await capacity.fill('12')
    await panel.getByRole('button', { name: 'Сохранить', exact: true }).click()
    await expect.poll(() => panel.getByRole('button', { name: 'Сохранить', exact: true }).isDisabled()).toBe(true)
    await expect.poll(settingsDocument).toContain('maxActiveSubagents: 12')
    await expect.poll(settingsDocument).toContain('maxDepth: 2')
    await openPlugins()
    await openPage(panel, 'Субагент')
    const snapshot = await captureStableAria(page, '[data-plugin-panel]', scaffold.workspaceCwd)
    await compareOrRefreshGolden(join(SNAPSHOT_DIR, 'subagent.expected.md'), snapshot, MODE)
    const controlHeight = await depth.evaluate(element => element.getBoundingClientRect().height)
    await depth.fill('1.5')
    expect(await depth.evaluate(element => element.getBoundingClientRect().height)).toBe(controlHeight)
    expect(await panel.getByRole('button', { name: 'Сохранить', exact: true }).isDisabled()).toBe(true)
    await depth.fill('2')
    await panel.getByRole('button', { name: 'Сбросить настройки по умолчанию', exact: true }).first().click()
    await panel.getByRole('button', { name: 'Сбросить настройки по умолчанию', exact: true }).first().click()
    await panel.getByRole('button', { name: 'Сохранить', exact: true }).click()
    await expect.poll(() => panel.getByRole('button', { name: 'Сохранить', exact: true }).isDisabled()).toBe(true)
    await openPlugins()
    await openPage(panel, 'Субагент')
    expect(await depth.inputValue()).toBe('1')
    expect(await capacity.inputValue()).toBe('8')
    await panel.getByRole('button', { name: 'Вернуться к плагинам', exact: true }).click()
  })

  it('opens field explanations with the keyboard and retains unsaved edits', async () => {
    const panel = await openPlugins()
    await openPage(panel, 'Субагент')
    const depth = panel.getByLabel('Максимальная глубина рекурсии', { exact: true })
    await depth.fill('2')
    const depthHelp = panel.getByRole('button', { name: 'О максимальной глубине рекурсии', exact: true })
    expect(await panel.getByRole('region', { name: 'О максимальной глубине рекурсии', exact: true }).count()).toBe(0)
    await depthHelp.press('Enter')
    const depthRules = panel.getByRole('region', { name: 'О максимальной глубине рекурсии', exact: true })
    await depthRules.waitFor()
    expect(await depthRules.getByText('Ограничивает количество уровней субагентов, которые может создать агент.', { exact: true }).count()).toBe(1)
    const depthTable = depthRules.getByRole('table', { name: 'О максимальной глубине рекурсии', exact: true })
    expect(await depthTable.getByRole('row', { name: '0 Отключить субагенты', exact: true }).count()).toBe(1)
    expect(await depthTable.getByRole('row', { name: '1 Только главный агент может создавать субагентов.', exact: true }).count()).toBe(1)
    expect(await depthRules.getByText('Если инструмент определяет собственную максимальную глубину рекурсии, этот параметр имеет приоритет.', { exact: true }).count()).toBe(1)
    await depthHelp.press('Enter')
    expect(await depthRules.count()).toBe(0)
    expect(await depth.inputValue()).toBe('2')
    await panel.getByRole('button', { name: 'О пределе параллелизма субагентов', exact: true }).click()
    const capacityRules = panel.getByRole('region', { name: 'О пределе параллелизма субагентов', exact: true })
    expect(await capacityRules.getByText('Общее количество действующих субагентов под одним и тем же основным агентом на всех уровнях рекурсии. Главный Агент исключен. Новые запросы на запуск отклоняются при достижении предела.', { exact: true }).count()).toBe(1)
    await panel.getByRole('button', { name: 'Вернуться к плагинам', exact: true }).click()
    await openPage(panel, 'Субагент')
    expect(await depth.inputValue()).toBe('1')
  })

  it('saves limits and the model allowlist together from the shared card', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-subagent-model-selection'))
    const panel = await openPlugins()
    await openPage(panel, 'Субагент')
    const toggle = panel.getByRole('switch', { name: 'Разрешить агентам выбирать модели для субагентов' })

    await panel.getByLabel('Максимальная глубина рекурсии', { exact: true }).fill('2')
    await toggle.click()
    const models = panel.getByRole('group', { name: 'Модели агенты могут выбирать' })
    await models.waitFor({ timeout: 10_000 })
    const firstModel = models.getByRole('checkbox').first()
    await firstModel.check()
    const save = panel.getByRole('button', { name: 'Сохранить', exact: true })
    await save.click()

    // The Save label returns only after both namespace controllers settle.
    await expect.poll(() => save.isDisabled(), { timeout: 10_000 }).toBe(true)
    const saved = await settingsDocument()
    expect(saved).toContain('id: subagent-model-selection-settings')
    expect(saved).toContain('maxDepth: 2')
    expect(saved).toContain('enabled: true')
    expect(saved).toContain('allowedModels:')
    expect(saved).toContain('provider:')
    expect(saved).toContain('model:')
    await expect.poll(() => toggle.getAttribute('aria-checked'), { timeout: 5_000 }).toBe('true')

    await toggle.click()
    await save.click()
    await expect.poll(async () => (await settingsDocument()).includes('enabled: false'), { timeout: 10_000 })
      .toBe(true)
    await expect.poll(() => toggle.getAttribute('aria-checked'), { timeout: 5_000 }).toBe('false')
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('keeps a staged edit after a refused save and writes it on retry', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-write'))
    const panel = await openPlugins()
    await openShell(panel)
    const entry = [...scaffold.ctx.loader.entries()].find(row => row.options.id === 'bash-sandbox')!
    const fiber = entry.fiber

    const timeout = panel.getByLabel('Таймаут команды (мс)')
    await timeout.waitFor({ timeout: 10_000 })
    // The composed default this deployment ships, before any user layer.
    expect(await timeout.inputValue()).toBe(composedTimeout)
    await timeout.fill('12000')
    await timeout.blur()

    // Nothing crosses the wire until the user saves: leaving the control is
    // not a decision to store the value.
    expect(await settingsDocument()).not.toContain('timeoutMs')
    const save = panel.getByRole('button', { name: 'Сохранить', exact: true })
    await expect.poll(() => save.isEnabled(), { timeout: 5_000 }).toBe(true)
    await page.route('**/api/settings/mutate', async (route) => {
      const envelope = route.request().postDataJSON() as { rpcId: string }
      await route.fulfill({ json: {
        type: 'server-response', rpcId: envelope.rpcId,
        result: { ok: false, error: { code: 'settings/rejected', message: 'Test write refused', details: {} } },
      } })
    }, { times: 1 })
    await save.scrollIntoViewIfNeeded()
    const bounds = await save.boundingBox()
    await save.click()
    const retry = panel.getByRole('button', { name: 'Повторить сохранение', exact: true })
    await retry.waitFor()
    expect(await timeout.inputValue()).toBe('12000')
    expect(await settingsDocument()).not.toContain('timeoutMs')
    expect(await retry.boundingBox()).toEqual(bounds)

    const originalViewport = page.viewportSize()!
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      await expect.poll(() => timeout.inputValue()).toBe('12000')
      await retry.scrollIntoViewIfNeeded()
      const capture = process.env.ALAKAI_P05_CAPTURE_DIR
      if (capture) {
        await mkdir(capture, { recursive: true })
        await page.screenshot({ path: join(capture, 'shell-save-refused-ru-390-light.png'), animations: 'disabled' })
      }
      await page.emulateMedia({ colorScheme: 'dark' })
      await expect.poll(() => page.locator('body').getAttribute('data-ds-dark-theme')).toBe('')
      expect(await timeout.inputValue()).toBe('12000')
      if (capture) await page.screenshot({ path: join(capture, 'shell-save-refused-ru-390-dark.png'), animations: 'disabled' })
      await retry.click()
      await panel.getByText('Изменения сохранены.', { exact: true }).waitFor()
    } finally {
      await page.emulateMedia({ colorScheme: null })
      await page.setViewportSize(originalViewport)
    }

    await expect.poll(async () => (await settingsDocument()).includes('timeoutMs: 12000'), { timeout: 10_000 })
      .toBe(true)
    expect(scaffold.ctx.shell.resolve({ command: 'true' }).timeoutMs).toBe(12000)
    expect(entry.fiber === fiber).toBe(true)
    // Presence in the user layer is what the badge reports, and the reset is
    // offered only for a field that has one.
    await expect.poll(() => panel.getByText('Переопределено').count(), { timeout: 5_000 }).toBe(1)
    expect(await panel.getByRole('button', { name: 'Сбросить настройки по умолчанию' }).count()).toBe(1)
    // A settled form offers no save to repeat.
    await expect.poll(() => save.isDisabled(), { timeout: 5_000 }).toBe(true)
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('drops a staged edit when the page is left, without touching the document', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-leave'))
    const panel = await openPlugins()
    await openShell(panel)
    const timeout = panel.getByLabel('Таймаут команды (мс)')
    await timeout.waitFor({ timeout: 10_000 })

    await timeout.fill('7000')
    await panel.getByRole('button', { name: 'Вернуться к плагинам' }).click()
    await panel.getByRole('heading', { name: 'Встроенные настройки плагина', exact: true }).waitFor({ timeout: 10_000 })
    await openShell(panel)

    await expect.poll(() => panel.getByLabel('Таймаут команды (мс)').inputValue(), { timeout: 5_000 }).toBe('12000')
    expect(await settingsDocument()).toContain('timeoutMs: 12000')
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('refuses to save a draft that is not a number', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-invalid'))
    const panel = await openPlugins()
    await openShell(panel)
    const timeout = panel.getByLabel('Таймаут команды (мс)')
    await timeout.waitFor({ timeout: 10_000 })

    await timeout.fill('soon')

    const save = panel.getByRole('button', { name: 'Сохранить', exact: true })
    await expect.poll(() => save.isDisabled(), { timeout: 5_000 }).toBe(true)
    expect(await panel.getByText('Введите число или оставьте поле пустым, чтобы использовать значение по умолчанию.').count()).toBe(1)
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('clears the field back to the composed default on reset', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-reset'))
    const panel = await openPlugins()
    await openShell(panel)
    const timeout = panel.getByLabel('Таймаут команды (мс)')
    await timeout.waitFor({ timeout: 10_000 })
    expect(await timeout.inputValue()).toBe('12000')

    // The reset stages the composed default; the document still carries the
    // override until the save lands.
    await panel.getByRole('button', { name: 'Сбросить настройки по умолчанию' }).click()
    await expect.poll(() => timeout.inputValue(), { timeout: 5_000 }).toBe(composedTimeout)
    expect(await settingsDocument()).toContain('timeoutMs: 12000')

    await panel.getByRole('button', { name: 'Сохранить', exact: true }).click()

    await expect.poll(async () => (await settingsDocument()).includes('timeoutMs'), { timeout: 10_000 })
      .toBe(false)
    expect(await timeout.inputValue()).toBe(composedTimeout)
    expect(await panel.getByText('Переопределено').count()).toBe(0)
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('shows a configured legacy key without exposing its stored value', async () => {
    const sample = 'p05-fixture-secret-do-not-render'
    await scaffold.ctx.credentialsController.set(UNUSED_KEY_ENV, sample)
    const panel = await openPlugins()
    await openPage(panel, 'Веб-поиск и загрузка')
    await panel.locator('#plugin-config-web-search-provider').click()
    await page.getByRole('menuitem', { name: 'DeepSeek (прежняя версия)', exact: true }).click()
    const key = panel.getByLabel('Ключ API', { exact: true })
    await panel.getByText('Ключ настроен.', { exact: true }).waitFor()
    expect(await key.getAttribute('type')).toBe('password')
    expect(await key.inputValue()).toBe('')
    expect(await panel.textContent()).not.toContain(sample)
    expect(await settingsDocument()).not.toContain(sample)
  })

  it('presents the Shell form read-only when the deployment reports that setting writes are disabled', async () => {
    const describeURL = '**/api/settings/describe'
    await page.route(describeURL, async (route) => {
      const response = await route.fetch()
      const envelope = await response.json() as { result: { ok: true; value: { writable: boolean } } }
      envelope.result.value.writable = false
      await route.fulfill({ response, json: envelope })
    })
    try {
      await page.reload({ waitUntil: 'load' })
      const panel = await openPlugins()
      await openShell(panel)
      expect(await panel.getByLabel('Таймаут команды (мс)', { exact: true }).isDisabled()).toBe(true)
      expect(await panel.getByRole('button', { name: 'Сохранить', exact: true }).isDisabled()).toBe(true)
      expect(await panel.getByText('В этом развертывании параметры сохраняются только для чтения.', { exact: true }).isVisible()).toBe(true)
    } finally {
      await page.unroute(describeURL)
      await page.reload({ waitUntil: 'load' })
    }
  })

  it('renders a community bundle\'s row configuration, registered by its browser half, on the row\'s page', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-row'))
    const panel = await openPlugins()

    // Off, the bundle's browser half is not loaded and the row has no configuration to open.
    await panel.getByRole('button', { name: 'Посмотреть @fixture/live-client', exact: true }).click()
    const row = panel.locator('[data-plugin-row]', { hasText: 'fixture-live-client' })
    await row.waitFor({ timeout: 10_000 })
    expect(await panel.getByRole('button', { name: 'Настроить @fixture/live-client' }).count()).toBe(0)

    // Off, the bundle's page carries no contribution either: the browser half
    // that would make them is not loaded.
    const bundlePage = panel.locator('[data-plugin-detail="@fixture/live-client"]')
    expect(await bundlePage.locator('[data-live-action]').count()).toBe(0)

    // Switched on, the Host recomposes and the browser half mounts without a
    // reload; its registration puts the configure control on the row, and
    // its detail contributions on the bundle's page: the action before the
    // page's own switch, the badge beside the title, the section after the rows.
    await panel.getByRole('switch', { name: 'Включить @fixture/live-client' }).click()
    const configure = panel.getByRole('button', { name: 'Настроить @fixture/live-client' })
    await configure.waitFor({ timeout: 30_000 })
    await bundlePage.locator('[data-live-section="bundle"]').waitFor({ timeout: 10_000 })
    // The page's own view of the row follows the Host's change event, which
    // can land after the browser half mounted; the golden holds the settled page.
    await row.getByText('Бег', { exact: true }).waitFor({ timeout: 10_000 })
    expect(await bundlePage.getByRole('button', { name: 'Действие тестового плагина' }).count()).toBe(1)
    expect(await bundlePage.locator('[data-live-badge="bundle"]').textContent()).toBe('Метка тестового плагина')
    expect(await bundlePage.getByRole('region', { name: 'Раздел тестового плагина' }).getByText('Содержимое раздела тестового плагина').count()).toBe(1)
    const bundleSnapshot = await captureStableAria(page, '[data-plugin-panel]', scaffold.workspaceCwd, {
      replacements: [[join(FIXTURE_PLUGINS, 'fixture-live-client'), '{{fixtures}}/fixture-live-client']],
    })
    await compareOrRefreshGolden(BUNDLE_EXPECTED, bundleSnapshot, MODE)
    await configure.click()

    const rowPage = panel.locator('[data-plugin-row-detail="@fixture/live-client#fixture-live-client"]')
    await rowPage.waitFor({ timeout: 10_000 })
    expect(await rowPage.getByRole('heading', { level: 1 }).textContent()).toBe('@fixture/live-client')
    expect(await rowPage.getByText('Пример настройки', { exact: true }).count()).toBe(1)
    // The same entries render for the row's page, told it is about the row.
    expect(await rowPage.locator('[data-live-action="row"]').count()).toBe(1)
    expect(await rowPage.locator('[data-live-badge="row"]').count()).toBe(1)
    expect(await rowPage.locator('[data-live-section="row"]').count()).toBe(1)
    const form = rowPage.getByRole('form', { name: 'Настройки тестового плагина' })
    await form.getByLabel('Приветствие').fill('Привет')
    await form.getByRole('button', { name: 'Сохранить' }).click()
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.liveSaves), { timeout: 5_000 }).toBe('1')

    const snapshot = await captureStableAria(page, '[data-plugin-panel]', scaffold.workspaceCwd)
    await compareOrRefreshGolden(ROW_EXPECTED, snapshot, MODE)
    await rowPage.getByRole('button', { name: 'Вернуться к @fixture/live-client' }).click()
    await bundlePage.waitFor({ timeout: 10_000 })

    // An official plugin's page is another subject; the fixture's entries render nothing for it.
    await panel.getByRole('button', { name: 'Вернуться к плагинам' }).click()
    await openShell(panel)
    const itemPage = panel.locator('[data-plugin-item-detail]')
    expect(await itemPage.locator('[data-live-action], [data-live-badge], [data-live-section]').count()).toBe(0)
    expect(tripwire.pageErrors).toEqual([])
  }, 90_000)

  it.skipIf(MODE === 'record')('keeps the fixture inventory closed', async () => {
    expect(tripwire.warnings).toEqual([])
    await assertFixtureInventory(SNAPSHOT_DIR, ['bundle.expected.md', 'official.expected.md', 'row.expected.md', 'subagent.expected.md', 'web-search.expected.md'])
  })


})
