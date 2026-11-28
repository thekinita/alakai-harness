/** Product settings controls and their sprite icons at desktop and touch widths. */
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { expect, it, onTestFailed, onTestFinished } from 'vitest'
import { launchWebScaffold } from './scaffold.ts'
import { openSettings, RU_BROWSER_LOCALE, saveFailureShot } from './support.ts'

const labels = {
  en: {
    dialog: 'Settings', general: 'General', toggle: 'Show coding view',
    light: 'Light', dark: 'Dark', models: 'Models', add: 'Add model provider',
    modes: 'How to add', catalog: 'Third-party model provider',
    custom: 'Custom model API', displayName: 'Display name', create: 'Create provider', back: 'Back to chat', cancel: 'Cancel',
  },
  ru: {
    dialog: 'Настройки', general: 'Общие', toggle: 'Показать представление кодирования',
    light: 'Светлая', dark: 'Тёмная', models: 'Модели', add: 'Добавить поставщика моделей',
    modes: 'Как добавить', catalog: 'Сторонний поставщик моделей',
    custom: 'Пользовательская модель API', displayName: 'Отображаемое имя', create: 'Создать поставщика', back: 'Вернуться в чат', cancel: 'Отмена',
  },
} as const

it.each(['en', 'ru'] as const)('keeps localized settings controls usable in both themes (%s)', async (locale) => {
  const scaffold = await launchWebScaffold({ developerTools: false })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const names = labels[locale]
  const captureDir = process.env.ALAKAI_P04_CAPTURE_DIR
  if (captureDir) await mkdir(captureDir, { recursive: true })

  for (const { width, hasTouch } of [{ width: 1440, hasTouch: false }, { width: 390, hasTouch: true }]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 }, hasTouch, locale: locale === 'ru' ? RU_BROWSER_LOCALE : 'en-US',
    })
    try {
      const page = await context.newPage()
      await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
      await openSettings(page, locale)
      const dialog = page.getByRole('region', { name: names.dialog, exact: true })
      const select = async (name: string) => {
        const button = dialog.getByRole('button', { name, exact: true })
        if (hasTouch) await button.tap()
        else await button.click()
      }
      for (const theme of ['light', 'dark'] as const) {
        await select(names.general)
        await select(names[theme])
        await expect.poll(() => page.locator('body').getAttribute('data-ds-dark-theme'))
          .toBe(theme === 'dark' ? '' : null)
        const toggle = dialog.getByRole('switch', { name: names.toggle })
        await expect.poll(() => toggle.getAttribute('aria-checked')).toBe('false')
        if (hasTouch) await toggle.tap()
        else await toggle.press('Space')
        await expect.poll(() => toggle.getAttribute('aria-checked')).toBe('true')
        if (captureDir) await page.screenshot({
          path: join(captureDir, `settings-${locale}-${width}-${theme}.png`), animations: 'disabled',
        })
        if (hasTouch) await toggle.tap()
        else await toggle.press('Space')
        await expect.poll(() => toggle.getAttribute('aria-checked')).toBe('false')

        await select(names.models)
        const add = dialog.getByRole('button', { name: names.add, exact: true })
        const icon = add.locator('svg[data-icon="dsw-icon-plus-outline-regular"]')
        await icon.waitFor()
        expect(await icon.evaluate((node: SVGSVGElement) => {
          const use = node.querySelector('use')
          const symbol = document.getElementById(node.dataset.icon ?? '')
          const geometry = use?.getBBox()
          return {
            width: node.getBoundingClientRect().width,
            height: node.getBoundingClientRect().height,
            paints: geometry !== undefined && geometry.width > 0 && geometry.height > 0,
            fill: symbol?.getAttribute('fill'),
            inherits: getComputedStyle(node).color === getComputedStyle(node.closest('button')!).color,
            hidden: node.getAttribute('aria-hidden'),
          }
        })).toEqual({ width: 14, height: 14, paints: true, fill: 'currentColor', inherits: true, hidden: 'true' })
        await select(names.add)
        const tabs = dialog.getByRole('tablist', { name: names.modes })
        const catalog = tabs.getByRole('tab', { name: names.catalog })
        const custom = tabs.getByRole('tab', { name: names.custom })
        await expect.poll(() => catalog.getAttribute('aria-selected')).toBe('true')
        if (hasTouch) await custom.tap()
        else await catalog.press('ArrowRight')
        await expect.poll(() => custom.getAttribute('aria-selected')).toBe('true')
        if (!hasTouch) expect(await custom.evaluate(node => node === document.activeElement && node.matches(':focus-visible'))).toBe(true)
        const field = dialog.getByRole('textbox', { name: names.displayName })
        await field.fill(locale === 'ru' ? 'Черновик имени собственного поставщика моделей' : 'Unsubmitted custom model provider name')
        const draft = await field.inputValue()
        expect(await dialog.getByRole('button', { name: names.create, exact: true }).isDisabled()).toBe(true)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        expect(await tabs.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
        expect(await field.evaluate((node) => {
          const fieldBounds = node.getBoundingClientRect()
          const dialogBounds = node.closest('section[aria-labelledby]:has(> h1)')?.getBoundingClientRect()
          return dialogBounds !== undefined && fieldBounds.left >= dialogBounds.left && fieldBounds.right <= dialogBounds.right
        })).toBe(true)
        if (captureDir) await page.screenshot({
          path: join(captureDir, `models-${locale}-${width}-${theme}.png`), animations: 'disabled',
        })
        await page.setViewportSize({ width: hasTouch ? 440 : 390, height: 900 })
        expect(await field.inputValue()).toBe(draft)
        expect(await field.evaluate(node => node === document.activeElement)).toBe(true)
        await page.setViewportSize({ width, height: 900 })
        await select(names.back)
        await dialog.waitFor({ state: 'hidden' })
        if (theme === 'light') {
          await openSettings(page, locale)
          expect(await field.inputValue()).toBe(draft)
          await select(names.cancel)
        }
      }
    } catch (error) {
      const page = context.pages()[0]
      if (page !== undefined) await saveFailureShot(page, `p04-settings-${locale}-${width}`)
      throw error
    } finally {
      await context.close()
    }
  }
})

it.each([
  { locale: 'en', colorScheme: 'light', width: 390, current: 'Workspace Write', full: 'Full access',
    title: 'Enable Full access?', acknowledge: 'I understand the risks and want to continue', enable: 'Enable Full access' },
  { locale: 'ru', colorScheme: 'dark', width: 1440, current: 'Запись в рабочей области', full: 'Полный доступ',
    title: 'Включить полный доступ?', acknowledge: 'Я понимаю риски и хочу продолжить', enable: 'Включить полный доступ' },
] as const)('requires acknowledgement and cancels without a write ($locale)', async (scene) => {
  const scaffold = await launchWebScaffold({ developerTools: false })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: scene.width, height: 900 }, locale: scene.locale === 'ru' ? RU_BROWSER_LOCALE : 'en-US',
    colorScheme: scene.colorScheme,
  })
  onTestFailed(() => saveFailureShot(page, `p04-permission-${scene.locale}`))
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  await openSettings(page, scene.locale)
  const names = labels[scene.locale]
  const settings = page.getByRole('region', { name: names.dialog, exact: true })
  await settings.getByRole('button', { name: names.general, exact: true }).click()
  const permission = settings.getByRole('button', { name: scene.current, exact: true })
  const settingsWrites: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (/\/api\/settings\/(mutate|update|replace)$/.test(pathname)) settingsWrites.push(pathname)
  })
  await permission.press('Enter')
  await page.getByRole('menuitem', { name: scene.full, exact: true }).click()
  const confirmation = page.getByRole('dialog', { name: scene.title, exact: true })
  const acknowledge = confirmation.getByRole('checkbox', { name: scene.acknowledge })
  const confirm = confirmation.getByRole('button', { name: scene.enable, exact: true })
  await expect.poll(() => acknowledge.evaluate(node => node === document.activeElement)).toBe(true)
  expect(await confirm.isDisabled()).toBe(true)
  await acknowledge.press('Space')
  expect(await acknowledge.isChecked()).toBe(true)
  expect(await confirm.isEnabled()).toBe(true)
  const captureDir = process.env.ALAKAI_P05_CAPTURE_DIR
  if (captureDir) {
    await mkdir(captureDir, { recursive: true })
    await page.screenshot({ path: join(captureDir, `full-access-${scene.locale}-${scene.width}-${scene.colorScheme}.png`), animations: 'disabled' })
  }
  await acknowledge.press('Escape')
  await confirmation.waitFor({ state: 'hidden' })
  expect(await permission.isVisible()).toBe(true)
  await expect.poll(() => permission.evaluate(node => node === document.activeElement)).toBe(true)
  expect(settingsWrites).toEqual([])
  if (captureDir) {
    await page.screenshot({ path: join(captureDir, `permission-focus-return-${scene.locale}-${scene.width}.png`), animations: 'disabled' })
  }
})
