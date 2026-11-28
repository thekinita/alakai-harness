// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BootPage } from '../src/boot-page.ts'

const pages: BootPage[] = []
afterEach(() => {
  for (const page of pages.splice(0)) page.dispose()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

function mount() {
  const el = document.createElement('div')
  document.body.append(el)
  const page = new BootPage(el)
  pages.push(page)
  return { el, page }
}

describe('BootPage', () => {
  it('draws the loading skeleton before any plugin state arrives', () => {
    const { el } = mount()
    expect(el.firstElementChild?.getAttribute('data-alakai-boot')).toBe('')
    expect(el.textContent).toContain('Alakaʻi Harness')
    expect(el.querySelector('[role="status"]')?.textContent).toBe('Loading plugins…')
  })

  it('keeps loading while entries are active or loading', () => {
    const { el, page } = mount()
    page.setTotal(2)
    const spinner = el.querySelector<HTMLElement>('[data-alakai-boot-spinner]')
    expect(spinner?.style.getPropertyValue('--alakai-boot-arc')).toBe('72deg')
    page.setState('a', 'active')
    expect(spinner?.style.getPropertyValue('--alakai-boot-arc')).toBe('180deg')
    page.setState('b', 'loading')
    expect(el.querySelector('[data-alakai-boot-spinner]')).toBe(spinner)
    page.setState('b', 'active')
    expect(spinner?.style.getPropertyValue('--alakai-boot-arc')).toBe('288deg')
    expect(el.textContent).toContain('Loading plugins…')
    expect(el.querySelector('[role="alert"]')).toBeNull()
  })

  it('lists failed entries', () => {
    const { el, page } = mount()
    page.setState('@alakai-harness/alakai-client-ui-layout', 'failed')
    page.setState('ok', 'active')
    page.setState('@alakai-harness/alakai-client-ui-tool', 'failed')
    expect(el.textContent).toContain('@alakai-harness/alakai-client-ui-layout')
    expect(el.textContent).toContain('@alakai-harness/alakai-client-ui-tool')
    expect(el.textContent).not.toContain('ok')
    expect(el.textContent).not.toContain('Loading plugins…')
  })

  it('shows the complete sweep report', () => {
    const { el, page } = mount()
    const report = 'web boot: 1 entry did not activate\nx: pending (waiting for service: y)'
    page.fail(report)
    page.setState('a', 'active')
    expect(el.textContent).toContain(report)
    expect(el.textContent).not.toContain('Loading plugins…')
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Reload the page to try again.')
    expect(el.querySelector('details:not([open]) summary')?.textContent).toBe('Technical details')
  })

  it('shows Russian status and recovery before the locale plugin loads', () => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['fr-CA', 'ru-RU', 'en-US'])
    const { el, page } = mount()
    expect(el.querySelector('[data-alakai-boot]')?.getAttribute('lang')).toBe('ru')
    expect(el.querySelector('[role="status"]')?.textContent).toBe('Загрузка плагинов…')
    page.fail('unavailable')
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Не удалось запустить Alakaʻi Harness')
  })

  it('detaches on disposal', () => {
    const { el, page } = mount()
    page.dispose()
    expect(el.childNodes).toHaveLength(0)
  })
})
