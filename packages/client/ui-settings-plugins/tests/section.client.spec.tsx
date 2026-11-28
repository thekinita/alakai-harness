// @vitest-environment jsdom
/** The Built-in plugins section: its heading, its tab row, and which tab is mounted. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Modal } from '@alakai-harness/alakai-client-ui-primitives'
import { afterEach, describe, expect, it } from 'vitest'
import { PluginsSettingsSection } from '../src/client/PluginsSettingsSection.tsx'
import type { PluginsSettingsSectionProps, PluginsSettingsTabEntry } from '../src/client/PluginsSettingsSection.tsx'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en) => en[key]

const config = { id: 'configurable', order: 0, label: 'Configurable' }
const inventory = { id: 'all', order: 10, label: 'Plugin list' }
const diagnostics = { id: 'diagnostics', order: 20, label: 'Diagnostics' }

function section(rows: readonly PluginsSettingsTabEntry[], renderSlot = (_name: string, _owner: unknown, options: { only?: string }) => (
  <span>{options.only}</span>
)) {
  const props = {
    t,
    useTabs: (selector: (value: readonly PluginsSettingsTabEntry[]) => unknown) => selector(rows),
    renderSlot,
  } as PluginsSettingsSectionProps
  return <PluginsSettingsSection {...props} />
}

describe('PluginsSettingsSection', () => {
  it('says so when no plugin contributed a tab', () => {
    render(section([]))

    expect(screen.getByText(en.empty)).toBeTruthy()
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('defaults to the first ordered tab and mounts another only after selection', () => {
    render(section([config, inventory]))

    expect(screen.getByRole('tablist', { name: en.tabs })).toBeTruthy()
    const configurable = screen.getByRole('tab', { name: 'Configurable' })
    const all = screen.getByRole('tab', { name: 'Plugin list' })
    const panel = document.getElementById(all.getAttribute('aria-controls') ?? '')
    expect(configurable.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText('configurable')).toBeTruthy()
    expect(screen.queryByText('all')).toBeNull()
    expect(panel).toHaveProperty('hidden', true)
    expect(panel?.getAttribute('aria-labelledby')).toBe(all.id)

    fireEvent.click(all)
    expect(all.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText('all')).toBeTruthy()
    expect(screen.getByRole('tabpanel', { name: 'Plugin list' })).toBe(panel)
    expect(panel).toHaveProperty('tabIndex', 0)
    expect(screen.getByText('configurable').closest('[role="tabpanel"]')).toHaveProperty('hidden', true)

    fireEvent.click(configurable)
    expect(configurable.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText('all').closest('[role="tabpanel"]')).toHaveProperty('hidden', true)
  })

  it('leads with its own heading and intro', () => {
    render(section([inventory]))

    expect(screen.getByRole('heading', { name: en.title })).toBeTruthy()
    expect(screen.getByText(en.intro)).toBeTruthy()
    expect(screen.getByText('all')).toBeTruthy()
    expect(screen.queryByRole('tablist')).toBeNull()
  })

  it('moves focus and selection with standard horizontal tab keys', () => {
    render(section([config, inventory, diagnostics]))

    const configurable = screen.getByRole('tab', { name: 'Configurable' })
    const all = screen.getByRole('tab', { name: 'Plugin list' })
    const diagnosticsTab = screen.getByRole('tab', { name: 'Diagnostics' })
    expect(configurable.getAttribute('tabindex')).toBe('0')
    expect(all.getAttribute('tabindex')).toBe('-1')

    configurable.focus()
    fireEvent.keyDown(configurable, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(all)
    expect(all.getAttribute('aria-selected')).toBe('true')

    fireEvent.keyDown(all, { key: 'End' })
    expect(document.activeElement).toBe(diagnosticsTab)
    fireEvent.keyDown(diagnosticsTab, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(configurable)
    fireEvent.keyDown(configurable, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(diagnosticsTab)
    fireEvent.keyDown(diagnosticsTab, { key: 'Home' })
    expect(document.activeElement).toBe(configurable)

    fireEvent.keyDown(configurable, { key: 'Escape' })
    expect(document.activeElement).toBe(configurable)
    expect(configurable.getAttribute('aria-selected')).toBe('true')
  })

  it('retains the selected inventory and its draft as the tab strip appears, reorders and disappears', () => {
    const editor = (_name: string, _owner: unknown, options: { only?: string }) => <input aria-label={options.only} />
    const { rerender } = render(section([inventory], editor))
    const field = screen.getByRole('textbox', { name: 'all' })
    fireEvent.change(field, { target: { value: 'draft' } })
    field.focus()

    rerender(section([config, inventory, diagnostics], editor))
    expect(screen.getByRole('tab', { name: 'Plugin list', selected: true })).toBeTruthy()
    expect(document.activeElement).toBe(field)

    rerender(section([inventory, config, diagnostics], editor))
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Plugin list', 'Configurable', 'Diagnostics'])
    expect(document.activeElement).toBe(field)

    rerender(section([inventory], editor))
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.getByRole('textbox', { name: 'all' })).toBe(field)
    expect(field).toHaveProperty('value', 'draft')
    expect(document.activeElement).toBe(field)
  })

  it('moves focus to the surviving selection and forgets removed tab visits', () => {
    const { rerender } = render(section([config, inventory, diagnostics]))
    const all = screen.getByRole('tab', { name: 'Plugin list' })
    fireEvent.click(all)
    all.focus()

    rerender(section([config, diagnostics]))
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Configurable', selected: true }))

    rerender(section([config, inventory, diagnostics]))
    expect(screen.queryByText('all')).toBeNull()
    expect(screen.getByRole('tab', { name: 'Configurable', selected: true })).toBe(document.activeElement)

    rerender(section([inventory]))
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: en.title }))
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.getByText('all')).toBeTruthy()
  })

  it('returns focus from an unloaded panel but preserves focus outside the section', () => {
    const editor = (_name: string, _owner: unknown, options: { only?: string }) => <input aria-label={options.only} />
    const page = (rows: readonly PluginsSettingsTabEntry[]) => <><button>Outside</button>{section(rows, editor)}</>
    const { rerender } = render(page([config, inventory, diagnostics]))
    screen.getByRole('textbox', { name: 'configurable' }).focus()

    rerender(page([inventory, diagnostics]))
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Plugin list', selected: true }))

    const outside = screen.getByRole('button', { name: 'Outside' })
    outside.focus()
    rerender(page([]))
    expect(document.activeElement).toBe(outside)
  })

  it('hides a visited panel’s modal portal when its tab is inactive', () => {
    let opened = false
    const view = (_name: string, _owner: unknown, options: { only?: string }) => options.only === 'configurable' ? (
      <Modal open={opened} onClose={() => {}} title="Configuration" closeLabel="Close" />
    ) : <span>{options.only}</span>
    const rows = [config, inventory]
    const { rerender } = render(section(rows, view))
    fireEvent.click(screen.getByRole('tab', { name: 'Plugin list' }))

    opened = true
    rerender(section(rows, view))
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Configurable' }))
    expect(screen.getByRole('dialog', { name: 'Configuration' })).toBeTruthy()
  })
})
