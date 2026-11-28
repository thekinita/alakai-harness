// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createSnapshotStore } from '@alakai-harness/alakai-client-store'
import { bindSnapshotSelector, makeTranslate } from '@alakai-harness/alakai-client-test-runtime'
import type {
  PermissionCatalog, PermissionSelection,
} from '@alakai-harness/alakai-permission-presets/client'
import { PermissionSelect, type PermissionSelectProps } from '../src/client/PermissionSelect.tsx'
import type { PermissionCatalogState } from '../src/client/catalog.ts'
import { accessEn, accessRu } from '../src/client/locales.ts'

afterEach(cleanup)

const CATALOG: PermissionCatalog = {
  defaultPreset: 'read-only',
  defaultOptions: ['read-only', 'workspace-write', 'danger-full-access'].map(value => ({ value, name: value })),
  options: [
    { value: 'read-only', name: 'read-only' },
    { value: 'workspace-write', name: 'workspace-write' },
    { value: 'danger-full-access', name: 'danger-full-access' },
    { value: 'auto', name: 'Auto review', description: 'Host English Auto description' },
  ],
}

function setup(options: {
  selection?: PermissionSelection | undefined
  catalog?: PermissionCatalog | null
  status?: PermissionCatalogState['status']
  locked?: boolean
  select?: (preset: string) => Promise<boolean>
  language?: 'en' | 'ru'
} = {}) {
  const selection = createSnapshotStore<{ value: PermissionSelection | undefined }>({
    value: 'selection' in options ? options.selection : { currentValue: 'workspace-write' },
  })
  const catalog = createSnapshotStore<PermissionCatalogState>({
    value: options.catalog === undefined ? CATALOG : options.catalog,
    status: options.status ?? (options.catalog === null ? 'loading' : 'ready'),
  })
  const useProjection = (_key: string, selector?: (value: unknown) => unknown) =>
    bindSnapshotSelector(selection)(state => (selector ?? (value => value))(state.value))
  const select = vi.fn(options.select ?? (() => Promise.resolve(true)))
  const reload = vi.fn()
  const props = {
    locked: options.locked ?? false,
    useProjection,
    usePermissionCatalog: bindSnapshotSelector(catalog),
    select,
    reload,
    t: makeTranslate(options.language === 'en' ? accessEn : accessRu),
  } as PermissionSelectProps
  const view = render(<PermissionSelect {...props} />)
  return { catalog, props, reload, select, selection, view }
}

function trigger(): HTMLButtonElement {
  return screen.getByRole('button', { name: /^(Режим доступа, текущий:|Access mode, current:)/ })
}

function choose(name: RegExp): void {
  fireEvent.click(trigger())
  fireEvent.click(screen.getByRole('menuitem', { name }))
}

describe('PermissionSelect', () => {
  it('shows an honest empty catalog without inventing selectable modes', () => {
    setup({ catalog: { ...CATALOG, options: [] } })
    expect(trigger().disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe(accessRu.empty)
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('hides absent capability while exposing loading and retryable catalog failure', () => {
    const absent = setup({ selection: undefined })
    expect(absent.view.container.innerHTML).toBe('')
    cleanup()
    const { catalog, reload } = setup({ catalog: null })
    expect(trigger().disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe(accessRu.loading)
    act(() => { catalog.set({ value: null, status: 'error' }) })
    expect(screen.getByRole('alert').textContent).toContain(accessRu.catalogFailed)
    fireEvent.click(screen.getByRole('button', { name: accessRu.retry }))
    expect(reload).toHaveBeenCalledOnce()
    act(() => { catalog.set({ value: CATALOG, status: 'ready' }) })
    expect(trigger().disabled).toBe(false)
  })

  it('shows localized descriptions, icons and the confirmed mode throughout a pending write', async () => {
    const submitted = Promise.withResolvers<boolean>()
    const { select, selection } = setup({
      selection: { currentValue: 'read-only' },
      select: () => submitted.promise,
    })
    expect(trigger().textContent).toBe('Только чтение')
    fireEvent.click(trigger())
    const choices = screen.getAllByRole('menuitem')
    expect(choices).toHaveLength(4)
    expect(choices.every(item => item.querySelector('svg') !== null)).toBe(true)
    expect(screen.getByText(accessRu['preset.workspaceWrite.description'])).not.toBeNull()
    expect(screen.getByText(accessRu['auto.description'])).not.toBeNull()
    expect(screen.getByText(accessRu.scope)).not.toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: /^Запись в рабочей области/ }))
    expect(select).toHaveBeenCalledExactlyOnceWith('workspace-write')
    expect(trigger().textContent).toBe('Только чтение')
    expect(trigger().getAttribute('aria-busy')).toBe('true')
    expect(trigger().disabled).toBe(true)
    act(() => { selection.set({ value: { currentValue: 'workspace-write' } }) })
    submitted.resolve(true)
    await act(async () => { await submitted.promise })
    expect(trigger().textContent).toBe('Запись в рабочей области')
    expect(trigger().disabled).toBe(false)
  })

  it('preserves custom Host presentation and never invents Auto without integration', () => {
    const catalog: PermissionCatalog = {
      ...CATALOG,
      options: [
        { value: 'workspace-write', name: 'Project files', description: 'Project policy supplied by Host' },
        { value: 'custom-mode', name: 'custom-mode', description: 'Deployment-specific policy' },
      ],
    }
    const { select } = setup({ catalog })
    expect(trigger().textContent).toBe('Project files')
    fireEvent.click(trigger())
    expect(screen.getAllByRole('menuitem')).toHaveLength(2)
    expect(screen.getByText('Deployment-specific policy')).not.toBeNull()
    expect(screen.getByText('Project policy supplied by Host')).not.toBeNull()
    expect(screen.queryByText(accessRu['preset.workspaceWrite.description'])).toBeNull()
    expect(screen.queryByText('EXP')).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: /^Project files/ }))
    expect(select).not.toHaveBeenCalled()
  })

  it('supports keyboard walking, Escape focus return and outside-pointer dismissal', () => {
    setup()
    trigger().focus()
    fireEvent.click(trigger())
    const rows = screen.getAllByRole('menuitem')
    expect(document.activeElement).toBe(rows[0])
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(document.activeElement).toBe(rows.at(-1))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger())
    fireEvent.click(trigger())
    fireEvent.pointerDown(document.body, { pointerType: 'touch' })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('requires fresh acknowledgement after cancelling Full access and restores trigger focus', async () => {
    const { select } = setup()
    choose(/^Полный доступ/)
    const enable = screen.getByRole<HTMLButtonElement>('button', { name: accessRu['confirm.enable'] })
    expect(enable.disabled).toBe(true)
    expect(document.activeElement).toBe(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: accessRu['confirm.cancel'] }))
    expect(select).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(trigger())
    choose(/^Полный доступ/)
    expect(screen.getByRole<HTMLInputElement>('checkbox').checked).toBe(false)
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: accessRu['confirm.enable'] }))
    expect(select).toHaveBeenCalledExactlyOnceWith('danger-full-access')
    await act(async () => {})
    expect(document.activeElement).toBe(trigger())
  })

  it('discloses experimental Auto risks and retains fixed-scope copy in both locales', async () => {
    const { select } = setup()
    choose(/^Автопроверка/)
    const dialog = screen.getByRole('dialog', { name: accessRu['auto.confirm.title'] })
    expect(dialog.textContent).toContain('работает без песочницы')
    expect(dialog.textContent).toContain('может ошибочно разрешать или запрещать действия')
    expect(dialog.textContent).toContain('пределы рабочей области или проекта сохраняются')
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: accessRu['auto.confirm.enable'] }))
    expect(select).toHaveBeenCalledExactlyOnceWith('auto')
    await act(async () => {})
    cleanup()
    setup({ language: 'en' })
    choose(/^Full access/)
    expect(screen.getByRole('dialog').textContent).toContain('does not expand the fixed workspace or project scope')
  })

  it('withdraws confirmation on lock, catalog invalidation or removed Auto', () => {
    const { catalog, props, select, view } = setup()
    choose(/^Автопроверка/)
    fireEvent.click(screen.getByRole('checkbox'))
    act(() => {
      catalog.set({ value: { ...CATALOG, options: CATALOG.options.filter(option => option.value !== 'auto') }, status: 'ready' })
    })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(select).not.toHaveBeenCalled()
    choose(/^Полный доступ/)
    view.rerender(<PermissionSelect {...props} locked />)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger().disabled).toBe(true)
    view.rerender(<PermissionSelect {...props} />)
    choose(/^Полный доступ/)
    act(() => { catalog.set({ value: null, status: 'loading' }) })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each(['denied', 'rejected'] as const)('retains confirmed value and shows a localized %s write failure', async (failure) => {
    const select = vi.fn(() => failure === 'denied' ? Promise.resolve(false) : Promise.reject(new Error('internal detail')))
    setup({ selection: { currentValue: 'custom' }, select })
    expect(trigger().textContent).toBe('Custom')
    choose(/^Запись в рабочей области/)
    expect(trigger().textContent).toBe('Custom')
    await act(async () => {})
    expect(screen.getByRole('alert').textContent).toBe(accessRu.failed)
    expect(screen.queryByText('internal detail')).toBeNull()
    expect(trigger().disabled).toBe(false)
    fireEvent.click(trigger())
    expect(screen.getByRole('menu')).not.toBeNull()
  })
})
