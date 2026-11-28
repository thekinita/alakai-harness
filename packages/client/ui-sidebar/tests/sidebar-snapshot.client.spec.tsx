// @vitest-environment jsdom
import { createSnapshotStore } from '@alakai-harness/alakai-client-store'
import type { Context } from '@deepseek-ai/cordis'
/**
 * Local DOM snapshots of the sidebar shell through the real assembly path:
 * SlotTestRuntime mounts the package apply on its own fiber, the auto frame
 * supplies the layout's owner share at the render site, and the snapshot
 * captures exactly the 'sidebar' slot's output (CSS-module class names
 * folded to their semantic locals by the runtime's serializer). The child
 * holes (sidebar.workspaces / sidebar.settings) have no registrant here, so
 * the snapshots pin the shell chrome itself.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../ui-primitives/src/brand-artwork.ts', () => ({ ALAKAI_LOGO_URL: 'alakai-logo.png' }))
import { act, cleanup, waitFor } from '@testing-library/react'
import { SlotTestRuntime, usePinnedBrowserLanguages } from '@alakai-harness/alakai-client-test-runtime'
import { LocaleRuntime } from '@alakai-harness/alakai-client-locale/client'
import { en as commonEn } from '@alakai-harness/alakai-client-locale/src/locales/en.ts'
import { ru as commonRu } from '@alakai-harness/alakai-client-locale/src/locales/ru.ts'
import { apply, inject } from '@alakai-harness/alakai-client-ui-sidebar/client'

// The service reads its initial locale from the browser; these specs assert
// the shipped Russian copy, so they state the browser they assume.
usePinnedBrowserLanguages('ru-RU')

afterEach(() => {
  cleanup()
})

/**
 * Boot the package with the pinned browser locale or an explicit English locale.
 */
async function bench(options: { locale?: 'en' } = {}) {
  const runtime = await SlotTestRuntime.create()
  runtime.ctx.provide('shortcuts', { catalog: createSnapshotStore([]) } as never)
  runtime.ctx.provide('layout', { toggleSidebar: vi.fn() })
  runtime.ctx.provide('uiWorkspace', { startSession: vi.fn() } as never)
  const locale = new LocaleRuntime(runtime.ctx)
  locale.register('common', { ru: commonRu, en: commonEn })
  if (options.locale === 'en') locale.setLocale('en')
  runtime.ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  await runtime.declare({ 'sidebar': { kind: 'single', scope: 'root' } })
  await runtime.mount({ inject: [...inject], apply })
  return { runtime, locale }
}

describe('sidebar shell snapshots', () => {
  it('renders the expanded column in the default locale (ru, no setLocale)', async () => {
    const { runtime } = await bench()
    const slot = runtime.renderSlot('sidebar', { collapsed: false, width: 300, drawer: false })
    expect(slot.view.getByRole('button', { name: 'Новая сессия' })).toBeTruthy()
    expect(slot.container).toMatchSnapshot()
    await runtime.dispose()
  })

  it('renders the expanded column (wordmark, capsule, empty holes)', async () => {
    const { runtime } = await bench({ locale: 'en' })
    const slot = runtime.renderSlot('sidebar', { collapsed: false, width: 300, drawer: false })
    expect(slot.view.getByRole('button', { name: 'New session' })).toBeTruthy()
    expect(slot.container).toMatchSnapshot()
    await runtime.dispose()
  })

  it('renders the collapsed rail after the crossfade settles, in place', async () => {
    const { runtime } = await bench({ locale: 'en' })
    const slot = runtime.renderSlot('sidebar', { collapsed: false, width: 300, drawer: false })
    const shell = slot.container.firstElementChild
    slot.update({ collapsed: true, width: 56, drawer: false })
    await waitFor(() => {
      expect(slot.container.querySelector('[data-sidebar-scrollport]')).toBeNull()
    })
    expect(slot.container).toMatchSnapshot()
    // Same tree position: the owner flip re-rendered the shell in place.
    expect(slot.container.firstElementChild).toBe(shell)
    await runtime.dispose()
  })

  it('a locale switch refreshes mounted copy without re-registration', async () => {
    const { runtime, locale } = await bench()
    const slot = runtime.renderSlot('sidebar', { collapsed: false, width: 300, drawer: false })
    expect(slot.view.getByRole('button', { name: 'Новая сессия' })).toBeTruthy()
    // Same fiber, same registration: setLocale alone re-renders the outlet.
    act(() => { locale.setLocale('en') })
    expect(slot.view.getByRole('button', { name: 'New session' })).toBeTruthy()
    expect(slot.view.queryByRole('button', { name: 'Новая сессия' })).toBeNull()
    await runtime.dispose()
  })

  it('places a late workspace selector first and clears its outlet when the occupant unloads', async () => {
    const { runtime } = await bench({ locale: 'en' })
    try {
      const slot = runtime.renderSlot('sidebar', { collapsed: false, width: 300, drawer: false })
      const outlet = slot.container.querySelector('[data-slot="sidebar.workspace.selector"]')!
      expect(outlet.childNodes).toHaveLength(0)
      const contribution = await runtime.mount({
        inject: ['slots'],
        apply(ctx: Context) {
          ctx.slots.inject('sidebar.workspace.selector', () => ctx.slots.register(
            { name: 'sidebar.workspace.selector' },
            () => <button type="button">Fixture workspace</button>,
          ))
        },
      })
      const selector = await slot.view.findByRole('button', { name: 'Fixture workspace' })
      const brand = slot.view.getByText('Alakaʻi Harness')
      const newSession = slot.view.getByRole('button', { name: 'New session' })
      expect(brand.compareDocumentPosition(selector) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(selector.compareDocumentPosition(newSession) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(selector.closest('[data-sidebar-scrollport]')).toBeNull()

      slot.update({ collapsed: true, width: 56, drawer: false })
      await waitFor(() => { expect(slot.view.queryByRole('button', { name: 'Fixture workspace' })).toBeNull() })
      slot.update({ collapsed: false, width: 300, drawer: false })
      expect(await slot.view.findByRole('button', { name: 'Fixture workspace' })).toBeTruthy()
      await contribution.dispose()
      await waitFor(() => {
        expect(slot.container.querySelector('[data-slot="sidebar.workspace.selector"]')?.childNodes).toHaveLength(0)
      })
    } finally {
      await runtime.dispose()
    }
  })

  it('renders Windows caption controls in expanded and collapsed states', async () => {
    document.documentElement.setAttribute('data-windows-titlebar', '')
    const { runtime } = await bench({ locale: 'en' })
    try {
      const slot = runtime.renderSlot('sidebar', { collapsed: false, width: 300, drawer: false })
      expect(slot.container).toMatchSnapshot('windows expanded')
      slot.update({ collapsed: true, width: 0, drawer: false })
      expect(slot.view.getAllByRole('button', { name: 'New session' })).toHaveLength(1)
      expect(slot.container).toMatchSnapshot('windows collapsed')
    } finally {
      await runtime.dispose()
      document.documentElement.removeAttribute('data-windows-titlebar')
    }
  })
})
