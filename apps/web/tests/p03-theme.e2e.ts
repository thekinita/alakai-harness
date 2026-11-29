/** Built Web theme, font, and viewport review scenes. */
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold } from './scaffold.ts'
import { connectFreshWorkspace, connectFreshWorkspaceRu, openSettings, RU_BROWSER_LOCALE } from './support.ts'

const labels = {
  en: { dialog: 'Settings', light: 'Light', dark: 'Dark', system: 'System', more: 'More font settings',
    font: 'Text font', increase: 'Increase font size', collapse: 'Collapse sidebar', back: 'Back to chat' },
  ru: { dialog: 'Настройки', light: 'Светлая', dark: 'Тёмная', system: 'Система', more: 'Дополнительные настройки шрифта',
    font: 'Текстовый шрифт', increase: 'Увеличить размер шрифта', collapse: 'Свернуть боковую панель', back: 'Вернуться в чат' },
} as const
const picker = fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url))

it('renders Web theme and font settings in both languages and viewport sizes', async () => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const captureDir = process.env.ALAKAI_P03_CAPTURE_DIR
  if (captureDir !== undefined && captureDir !== '') await mkdir(captureDir, { recursive: true })

  for (const locale of ['en', 'ru'] as const) {
    const scaffold = await launchWebScaffold({ developerTools: false, extraOverlayPath: picker })
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 },
        locale: locale === 'ru' ? RU_BROWSER_LOCALE : 'en-US', colorScheme: 'light' })
      try {
        const page = await context.newPage()
        await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
        await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
        if (locale === 'en') await connectFreshWorkspace(page, scaffold.workspaceCwd)
        else await connectFreshWorkspaceRu(page, scaffold.workspaceCwd)
        const fonts = await page.evaluate(async () => {
          const sans = await document.fonts.load('14px "GitLab Sans"', 'Alakaʻi Привет')
          const mono = await document.fonts.load('14px "GitLab Mono"', 'Alakaʻi Привет')
          await document.fonts.ready
          return { sans: sans.length > 0 && sans.every(face => face.status === 'loaded'),
            mono: mono.length > 0 && mono.every(face => face.status === 'loaded') }
        })
        expect(fonts).toEqual({ sans: true, mono: true })
        await openSettings(page, locale)
        const dialog = page.getByRole('region', { name: labels[locale].dialog, exact: true })
        const back = dialog.getByRole('button', { name: labels[locale].back, exact: true })
        await dialog.waitFor()
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 900 })
          for (const theme of ['light', 'dark'] as const) {
            const button = dialog.getByRole('button', { name: labels[locale][theme], exact: true })
            await button.focus()
            await page.keyboard.press('Enter')
            await expect.poll(() => button.getAttribute('aria-pressed')).toBe('true')
            await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(theme === 'dark')
            const bounds = await page.evaluate(() => {
              const frame = document.querySelector('[data-shell-bottom]')?.parentElement
              if (frame === null || frame === undefined) throw new Error('Web frame is missing')
              const rect = frame.getBoundingClientRect()
              return { right: rect.right, bottom: rect.bottom, width: innerWidth, height: innerHeight,
                documentWidth: document.documentElement.scrollWidth }
            })
            expect(Math.abs(bounds.right - bounds.width)).toBeLessThanOrEqual(1)
            expect(Math.abs(bounds.bottom - bounds.height)).toBeLessThanOrEqual(1)
            expect(bounds.documentWidth).toBeLessThanOrEqual(width)
            if (width === 390) {
              const navigation = dialog.getByRole('navigation', { name: labels[locale].dialog }).locator(':scope > div')
              const scrollbar = await navigation.evaluate((node) => {
                const tone = document.createElement('canvas').getContext('2d')!
                tone.fillStyle = getComputedStyle(node).getPropertyValue('--dsw-alias-scrollbar-bg-l2')
                const elevated = tone.fillStyle
                tone.fillStyle = 'transparent'
                tone.fillStyle = getComputedStyle(node, '::-webkit-scrollbar-thumb').backgroundColor
                return {
                  elevated, thumb: tone.fillStyle, overflows: node.scrollWidth > node.clientWidth,
                  height: getComputedStyle(node, '::-webkit-scrollbar').height,
                  standardWidth: getComputedStyle(node).scrollbarWidth,
                }
              })
              expect(scrollbar).toMatchObject({
                thumb: scrollbar.elevated, overflows: true, height: '5px', standardWidth: 'auto',
              })
              expect(scrollbar.thumb).not.toBe('rgba(0, 0, 0, 0)')
            }
            if (captureDir !== undefined && captureDir !== '') {
              await page.screenshot({ path: join(captureDir, `p03-${locale}-${width}-${theme}.png`), animations: 'disabled' })
              await back.click()
              await dialog.waitFor({ state: 'hidden' })
              if (width === 390) {
                const collapse = page.getByRole('button', { name: labels[locale].collapse, exact: true })
                if (await collapse.isVisible()) await collapse.click()
                await page.locator('[data-sidebar-drawer][data-sidebar-collapsed]').waitFor()
              }
              await page.screenshot({ path: join(captureDir, `p03-shell-${locale}-${width}-${theme}.png`), animations: 'disabled' })
              await openSettings(page, locale)
            }
          }
        }
        const system = dialog.getByRole('button', { name: labels[locale].system, exact: true })
        await system.focus()
        await page.keyboard.press('Enter')
        await expect.poll(() => system.getAttribute('aria-pressed')).toBe('true')
        await page.keyboard.press('Tab')
        expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
        await page.emulateMedia({ colorScheme: 'dark' })
        await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(true)
        if (captureDir) await page.screenshot({ path: join(captureDir, `p03-${locale}-390-system-dark.png`), animations: 'disabled' })
        await page.emulateMedia({ colorScheme: 'light' })
        await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(false)
        if (captureDir) await page.screenshot({ path: join(captureDir, `p03-${locale}-390-system-light.png`), animations: 'disabled' })

        await dialog.getByRole('button', { name: labels[locale].more, exact: true }).click()
        const font = dialog.getByRole('textbox', { name: labels[locale].font, exact: true })
        await font.fill('Georgia')
        await font.press('Enter')
        const patchFile = join(scaffold.harnessHome, 'profiles', 'scaffold', 'cordis.patch.yml')
        await expect.poll(() => readFile(patchFile, 'utf8'), { timeout: 10_000 }).toContain('Georgia')
        const increase = dialog.getByRole('button', { name: labels[locale].increase, exact: true })
        await increase.focus()
        await page.keyboard.press('Enter')
        await expect.poll(() => readFile(patchFile, 'utf8'), { timeout: 10_000 }).toContain('fontSize: 15')
        await back.click()
        await dialog.waitFor({ state: 'hidden' })
        await page.reload({ waitUntil: 'load' })
        await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
        await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Georgia')
        await expect.poll(() => page.evaluate(() => document.body.style.getPropertyValue('--alakai-content-font-size'))).toBe('15px')
        await openSettings(page, locale)
        await dialog.getByRole('button', { name: labels[locale].more, exact: true }).click()
        expect(await font.inputValue()).toBe('"Georgia"')
      } finally {
        await context.close()
      }
    } finally {
      await scaffold.close()
    }
  }
}, 180_000)
