// @vitest-environment jsdom
import * as uiPrimitives from '@alakai-harness/alakai-client-ui-primitives'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { RemoteError, SlotTestRuntime } from '@alakai-harness/alakai-client-test-runtime'
import { SessionId } from '@alakai-harness/alakai-session/types'
import type { ModelSelection } from '@alakai-harness/alakai-api-remotes/client'
import { createSnapshotStore } from '@alakai-harness/alakai-client-store'
import type { ComponentProps } from 'react'
import type { OwnerOf } from '@alakai-harness/alakai-client-ui-slots'
import type { ModelDirectoryState } from '../src/client/directory.ts'
import { ModelSelect } from '../src/client/ModelSelect.tsx'
import { en, ru } from '../src/client/locales.ts'
import { ru as commonRu } from '@alakai-harness/alakai-client-locale/src/locales/ru.ts'

// The seat's key domain is model ∪ common; the stub mirrors the real lookup
// chain: package dictionary, then common vocabulary, then the key.
const t: ComponentProps<typeof ModelSelect>['t'] = (key, params) => {
  const template = (ru as Record<string, string>)[key]
    ?? (commonRu as Record<string, string>)[key]
    ?? key
  return params === undefined
    ? template
    : template.replace(/\{(\w+)\}/g, (match, name: string) => name in params ? String(params[name]) : match)
}

const renderLabel: ComponentProps<typeof ModelSelect>['renderSlot'] = (_name, _owner, options) => options?.fallback ?? null

const resolveText: ComponentProps<typeof ModelSelect>['resolveText'] = text => typeof text === 'string' ? text : text.en

const reasoning = {
  efforts: [
    { id: 'off', name: 'Off' },
    { id: 'high', name: 'High' },
    { id: 'max', name: 'Max', description: 'Largest budget' },
  ],
  defaultEffort: 'high',
}

function state(overrides: Partial<ModelDirectoryState> = {}): ModelDirectoryState {
  return {
    current: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
    routable: true,
    groups: [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [{
        id: 'deepseek-v4-flash',
        name: 'DeepSeek-V4-Flash',
        description: 'Fast catalog description',
        reasoning,
      }],
    }],
    failures: [],
    status: 'ready',
    pending: null,
    error: null,
    ...overrides,
  }
}

function modelGroups(count: number): ModelDirectoryState['groups'] {
  const group = state().groups[0]!
  return [{ ...group, models: [
    ...group.models,
    ...Array.from({ length: Math.max(0, count - 1) }, (_, index) => ({
      id: `model-${index + 2}`, name: `Model ${index + 2}`,
    })),
  ].slice(0, count) }]
}

const scrollIntoView = vi.fn()
beforeEach(() => {
  scrollIntoView.mockClear()
  const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, writable: true, value: scrollIntoView })
  onTestFinished(() => {
    if (descriptor === undefined) Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    else Object.defineProperty(Element.prototype, 'scrollIntoView', descriptor)
  })
})

afterEach(cleanup)

describe('ModelSelect label slot', () => {
  it('distinguishes identical model names and ids by provider across all placements and restores labels on unload', async () => {
    const runtime = await SlotTestRuntime.create()
    onTestFinished(() => runtime.dispose())
    const sessionId = SessionId('model-label')
    await runtime.sessions.add({ id: sessionId })
    const session = runtime.sessions.retainFor(runtime.ctx, sessionId)
    const groups = ['trusted', 'external'].map(id => ({
      id, name: `${id} gateway`, models: [{ id: 'same-model', name: 'Same model' }],
    }))
    const directory = createSnapshotStore(state({ groups, current: { provider: 'trusted', model: 'same-model' } }))
    const select = vi.fn(async (selection: ModelSelection) => {
      directory.update((snapshot) => { snapshot.current = selection })
      return { ok: true as const, value: undefined }
    })
    await runtime.root.declare({
      'conversation.input.model.label': { kind: 'single', scope: 'session', inline: true },
      'conversation.input.model.options': { kind: 'list', scope: 'session' },
    }, ({ renderSlot, SessionProvider }) => <SessionProvider session={session}>
      <ModelSelect locked={false} available directory={directory} load={vi.fn()}
        resolveText={resolveText} select={select} t={t} renderSlot={renderSlot} />
    </SessionProvider>)
    runtime.renderRoot()
    const trigger = screen.getByRole('button', { name: 'Выберите модель, текущую Same model' })
    expect(trigger.textContent).toBe('Same model')
    const plugin = await runtime.mount({ inject: ['slots'], apply(ctx) {
      ctx.slots.inject('conversation.input.model.label', () => ctx.slots.register({
        name: 'conversation.input.model.label',
      }, ({ provider, model, placement, selected }) => <span
        data-testid={`${placement}-${provider.id}`}
        data-selected={selected}
        title={provider.name}
      >{provider.id}: {model.name}</span>))
    } })
    expect(screen.getByTestId('trigger-trusted').textContent).toBe('trusted: Same model')
    expect(screen.getByTestId('trigger-trusted').title).toBe('trusted gateway')
    expect(trigger.querySelector('div')).toBeNull()
    fireEvent.click(trigger)
    expect(screen.getByTestId('menu-trusted').textContent).toBe('trusted: Same model')
    fireEvent.click(screen.getByRole('menuitem', { name: /^Модель/ }))
    expect(screen.getByTestId('option-trusted').getAttribute('data-selected')).toBe('true')
    expect(screen.getByTestId('option-external').getAttribute('data-selected')).toBe('false')
    const external = screen.getByRole('menuitemradio', { name: 'external: Same model' })
    expect(external.querySelector('[data-provider-id="external"][data-model-id="same-model"]')).toBeTruthy()
    expect(external.querySelector('div')).toBeNull()
    fireEvent.keyDown(screen.getByRole('menuitemradio', { name: 'trusted: Same model' }), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(external)
    fireEvent.keyDown(external, { key: 'Tab' })
    await waitFor(() => { expect(screen.getByTestId('trigger-external')).toBeTruthy() })
    expect(select).toHaveBeenCalledWith({ provider: 'external', model: 'same-model' })
    await waitFor(() => { expect(document.activeElement).toBe(trigger) })
    await act(async () => { await plugin.dispose() })
    expect(runtime.slots.entries('conversation.input.model.label')).toHaveLength(0)
    expect(trigger.textContent).toBe('Same model')
    expect(trigger.querySelector('[data-provider-id="external"][data-model-id="same-model"]')).toBeTruthy()
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: /^Модель/ }))
    expect(screen.getAllByRole('menuitemradio').map(row => row.textContent)).toEqual(['Same model', 'Same model'])
  })

  it('does not decorate loading or missing selections with a stale provider', () => {
    const directory = createSnapshotStore(state({ groups: [], status: 'loading' }))
    const renderSlot = vi.fn(() => null)
    render(<ModelSelect locked={false} available directory={directory} load={vi.fn()}
      resolveText={resolveText} select={vi.fn()} t={t} renderSlot={renderSlot} />)
    expect(renderSlot).not.toHaveBeenCalled()
    expect(document.querySelector('[data-provider-id]')).toBeNull()
    act(() => { directory.set(state({ groups: [] })) })
    expect(screen.getByRole('button', { name: 'Выберите модель' })).toBeTruthy()
    expect(renderSlot).not.toHaveBeenCalled()
  })
})

describe('ModelSelect catalog badges', () => {
  const BADGE = { text: { en: 'New', ru: 'Новое' }, tone: 'info' } as const
  const badged = () => state({
    current: { provider: 'deepseek-official', model: 'deepseek-flash' },
    groups: [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', badge: BADGE },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
    }],
  })
  const russian: ComponentProps<typeof ModelSelect>['resolveText'] = text => typeof text === 'string' ? text : text.ru ?? text.en

  it('places the badge before the trigger name and after names in the menus', () => {
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={createSnapshotStore(badged())}
      load={vi.fn()} resolveText={russian} select={vi.fn()} t={t} />)
    const trigger = screen.getByRole('button', { name: 'Выберите модель, текущую DeepSeek-V4.1-Flash' })
    expect(trigger.textContent).toBe('Новое DeepSeek-V4.1-Flash')
    expect(screen.getByText('Новое').getAttribute('data-tone')).toBe('info')
    fireEvent.click(trigger)
    const current = screen.getByRole('menuitem', { name: /^Модель/ })
    expect(current.textContent).toContain('DeepSeek-V4.1-Flash Новое')
    fireEvent.click(current)
    expect(screen.getAllByRole('menuitemradio').map(row => row.textContent)).toEqual(['DeepSeek-V4.1-Flash Новое', 'DeepSeek-V4-Pro'])
  })

  it('hands the badge to a label contribution, which replaces the default rendering', async () => {
    const runtime = await SlotTestRuntime.create()
    onTestFinished(() => runtime.dispose())
    const sessionId = SessionId('model-badge')
    await runtime.sessions.add({ id: sessionId })
    const session = runtime.sessions.retainFor(runtime.ctx, sessionId)
    await runtime.root.declare({
      'conversation.input.model.label': { kind: 'single', scope: 'session', inline: true },
    }, ({ renderSlot, SessionProvider }) => <SessionProvider session={session}>
      <ModelSelect locked={false} available directory={createSnapshotStore(badged())} load={vi.fn()} resolveText={russian}
        select={vi.fn()} t={t} renderSlot={renderSlot} />
    </SessionProvider>)
    runtime.renderRoot()
    await runtime.mount({ inject: ['slots'], apply(ctx) {
      ctx.slots.inject('conversation.input.model.label', () => ctx.slots.register({
        name: 'conversation.input.model.label',
      }, ({ model }) => <span>{model.name} [{model.badge?.tone ?? 'none'}]</span>))
    } })
    expect(screen.getByRole('button', { name: 'Выберите модель, текущую DeepSeek-V4.1-Flash' }).textContent).toBe('DeepSeek-V4.1-Flash [info]')
    expect(screen.queryByText('Новое')).toBeNull()
  })
})

describe('ModelSelect reasoning effort', () => {
  it('renders effort names without descriptions and submits the effort as part of the session selection', async () => {
    const directory = createSnapshotStore<ModelDirectoryState>(state())
    const select = vi.fn(async (selection: ModelSelection) => {
      directory.set(state({ current: selection }))
      return { ok: true as const, value: undefined }
    })
    render(<ModelSelect renderSlot={renderLabel}
      locked={false}
      available
      directory={directory}
      load={vi.fn()} resolveText={resolveText}
      select={select}
      t={t}
    />)

    const trigger = screen.getByRole('button', {
      name: 'Выберите модель, текущую версию DeepSeek-V4-Flash, аргументацию High',
    })
    fireEvent.click(trigger)
    expect(screen.getAllByRole('menuitemradio').map(item => item.textContent))
      .toEqual(['Off', 'High', 'Max'])
    expect(screen.queryByText('Largest budget')).toBeNull()

    fireEvent.click(screen.getByRole('menuitemradio', { name: /Max/ }))
    await waitFor(() => {
      expect(select).toHaveBeenCalledWith({
        provider: 'deepseek-official',
        model: 'deepseek-v4-flash',
        reasoningEffort: 'max',
      })
      expect(trigger.getAttribute('aria-label')).toBe('Выберите модель, текущую версию DeepSeek-V4-Flash, аргументацию Max')
      expect(document.activeElement).toBe(trigger)
    })
  })

  it('keeps an unadvertised provider default distinct from real discrete levels', () => {
    const directory = createSnapshotStore(state({
      groups: [{
        id: 'provider',
        name: 'Provider',
        models: [{
          id: 'model',
          name: 'Model',
          reasoning: { efforts: [{ id: 'standard', name: 'Standard' }] },
        }],
      }],
      current: { provider: 'provider', model: 'model' },
    }))
    render(<ModelSelect renderSlot={renderLabel}
      locked={false}
      available
      directory={directory}
      load={vi.fn()} resolveText={resolveText}
      select={vi.fn().mockResolvedValue({ ok: true, value: undefined })}
      t={t}
    />)

    fireEvent.click(screen.getByRole('button', {
      name: 'Выберите модель, текущую версию Model, аргументацию По умолчанию',
    }))
    expect(screen.getAllByRole('menuitemradio').map(item => item.textContent))
      .toEqual(['Standard'])
    expect(screen.getByText(ru['effort.defaultUnknown'])).toBeTruthy()
    expect(screen.getByRole('menuitemradio', { name: 'Standard' }).getAttribute('aria-checked')).toBe('false')
  })

  it('opens model choices without exposing a saved route absent from the catalog', () => {
    const directory = createSnapshotStore(state({
      current: { provider: 'deepseek-official', model: 'removed-model' },
    }))
    const select = vi.fn().mockResolvedValue({ ok: true, value: undefined })
    render(<ModelSelect renderSlot={renderLabel}
      locked={false}
      available
      directory={directory}
      load={vi.fn()} resolveText={resolveText}
      select={select}
      t={t}
    />)

    const trigger = screen.getByRole('button', { name: 'Выберите модель' })
    expect(trigger.textContent).toBe('Выберите модель')
    fireEvent.click(trigger)
    expect(screen.queryByRole('menuitem', { name: /Усилие/ })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: /Модель/ })).toBeNull()
    expect(screen.queryByRole('menuitemradio', { name: 'removed-model' })).toBeNull()
    expect(screen.getByRole('menuitemradio', { name: 'DeepSeek-V4-Flash' })).toBeTruthy()
    expect(screen.queryByText('Fast catalog description')).toBeNull()
    expect(select).not.toHaveBeenCalled()
    expect(directory.getSnapshot().current).toEqual({ provider: 'deepseek-official', model: 'removed-model' })
    fireEvent.keyDown(screen.getByRole('menuitemradio', { name: 'DeepSeek-V4-Flash' }), { key: 'Escape' })
    expect(screen.queryByRole('group', { name: 'Модель и рассуждения' })).toBeNull()
  })

  it.each(['model', 'provider'])('hides the saved id and effort when the selected %s disappears', (removed) => {
    const directory = createSnapshotStore(state({ retainedEffort: 'High' }))
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory} load={vi.fn()}
      resolveText={resolveText} select={vi.fn()} t={t} />)
    expect(screen.getByRole('button', { name: /Выберите модель, текущую/ }).textContent).toContain('DeepSeek-V4-Flash')
    act(() => { directory.update((snapshot) => {
      snapshot.groups = removed === 'provider' ? [] : snapshot.groups.map(group => ({ ...group, models: [] }))
      snapshot.routable = false
    }) })
    const trigger = screen.getByRole('button', { name: 'Выберите модель' })
    expect(trigger.textContent).toBe('Выберите модель')
    expect(directory.getSnapshot().current).toEqual(state().current)
    fireEvent.click(trigger)
    expect(screen.getByRole('status').textContent).toBe(ru['empty.models'])
    fireEvent.keyDown(trigger, { key: 'Tab', shiftKey: true })
    expect(screen.queryByRole('group', { name: 'Модель и рассуждения' })).toBeNull()
  })

  it.each([null, state().current])('shows loading until the catalog and Session projection are both ready (%j)', async (current) => {
    const directory = createSnapshotStore<ModelDirectoryState>(state({
      current,
      routable: null,
      groups: [],
      status: 'loading',
    }))
    render(<ModelSelect renderSlot={renderLabel}
      locked={false}
      available
      directory={directory}
      load={vi.fn()} resolveText={resolveText}
      select={vi.fn().mockResolvedValue({ ok: true, value: undefined })}
      t={t}
    />)

    expect(screen.getByRole('button', { name: 'Загрузка моделей…' }).textContent)
      .toContain('Загрузка моделей…')
    directory.set(state())
    await waitFor(() => {
      expect(screen.getByRole('button', {
        name: 'Выберите модель, текущую версию DeepSeek-V4-Flash, аргументацию High',
      })).toBeTruthy()
    })
  })

  it.each([false, true])('announces rejected selections with ownership guidance only for held writers (%s)', async (sessionInUse) => {
    const groups = [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', reasoning },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
    }]
    const directory = createSnapshotStore<ModelDirectoryState>(state({ groups }))
    const select = vi.fn(async () => {
      const error = sessionInUse
        ? new RemoteError('session/writer-held', 'writer held', { sessionId: SessionId('owned') })
        : new RemoteError('session/model-unavailable', 'session already contains images', { provider: 'deepseek-official', model: 'deepseek-v4-pro' })
      directory.set(state({ groups, status: 'error', error: 'unrelated catalog refresh' }))
      return { ok: false as const, error }
    })
    render(<ModelSelect renderSlot={renderLabel}
      locked={false}
      available
      directory={directory}
      load={vi.fn()} resolveText={resolveText}
      select={select}
      t={t}
    />)

    const trigger = screen.getByRole('button', { name: /Выберите модель|текущую/ })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: /Модель/ }))
    const rejected = screen.getByRole('menuitemradio', { name: /DeepSeek-V4-Pro/ })
    fireEvent.pointerMove(rejected, { pointerType: 'mouse' })
    fireEvent.click(rejected)
    const notice = await screen.findByRole('alert')
    expect(document.activeElement).toBe(trigger)
    expect(notice.querySelector('span')?.textContent).toBe(sessionInUse
      ? ru['error.sessionInUse']
      : ru['error.selection'])
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeTruthy()
    fireEvent.keyDown(trigger, { key: 'Tab' })
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'DeepSeek-V4-Flash' }))
  })

  it('spins on the trigger and the chosen model row until the selection settles, across pane changes', async () => {
    const groups = [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', reasoning },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
    }]
    const directory = createSnapshotStore<ModelDirectoryState>(state({ groups }))
    let settle!: () => void
    const select = vi.fn((selection: ModelSelection) => {
      directory.set(state({ groups, status: 'selecting', pending: selection }))
      return new Promise<{ ok: true; value: undefined }>((resolve) => {
        settle = () => {
          directory.set(state({ groups, current: selection }))
          resolve({ ok: true, value: undefined })
        }
      })
    })
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory} load={vi.fn()}
      resolveText={resolveText} select={select} t={t} />)
    const spinners = () => document.querySelectorAll('[data-state="ongoing"]')

    const trigger = screen.getByRole('button', { name: /Выберите модель|текущую/ })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: /Модель/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /DeepSeek-V4-Pro/ }))
    expect(spinners()).toHaveLength(2)
    expect(screen.getByRole('menuitemradio', { name: /DeepSeek-V4-Pro/ }).querySelector('[data-state="ongoing"]')).not.toBeNull()
    expect(trigger.querySelector('[data-state="ongoing"]')).not.toBeNull()
    expect(trigger.getAttribute('aria-busy')).toBe('true')

    // Leaving the pane unmounts the row; the trigger keeps the feedback.
    fireEvent.keyDown(trigger, { key: 'Escape' })
    expect(screen.queryByRole('menuitemradio', { name: 'DeepSeek-V4-Pro' })).toBeNull()
    expect(spinners()).toHaveLength(1)
    expect(trigger.querySelector('[data-state="ongoing"]')).not.toBeNull()

    await act(async () => { settle() })
    expect(spinners()).toHaveLength(0)
    expect(trigger.getAttribute('aria-busy')).toBe('false')
  })

  it('spins on the chosen effort row only', () => {
    const directory = createSnapshotStore<ModelDirectoryState>(state())
    const select = vi.fn((selection: ModelSelection) => {
      directory.set(state({ status: 'selecting', pending: selection }))
      return new Promise<undefined>(() => {})
    })
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory} load={vi.fn()}
      resolveText={resolveText} select={select} t={t} />)

    fireEvent.click(screen.getByRole('button', { name: /Выберите модель|текущую/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Max/ }))
    expect(screen.getAllByRole('menuitemradio')
      .filter(row => row.querySelector('[data-state="ongoing"]') !== null)
      .map(row => row.textContent)).toEqual(['Max'])
  })

  it('anchors the body portal with CSS and closes only on truly-outside mousedown', () => {
    const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    onTestFinished(() => { measure.mockRestore() })
    const { container } = render(<ModelSelect renderSlot={renderLabel}
      locked={false}
      available
      directory={createSnapshotStore(state())}
      load={vi.fn()} resolveText={resolveText}
      select={vi.fn().mockResolvedValue({ ok: true, value: undefined })}
      t={t}
    />)
    const trigger = screen.getByRole('button', { name: /Выберите модель/ })
    fireEvent.click(trigger)
    const menu = screen.getByRole('menu')
    // Outside the composer subtree — column overflow clips cannot crop it.
    expect(container.contains(menu)).toBe(false)
    expect(menu.parentElement).toBe(document.body)
    const anchor = trigger.style.getPropertyValue('--alakai-model-anchor')
    expect(anchor).toMatch(/^--alakai-model-/)
    expect(menu.style.getPropertyValue('--alakai-model-anchor')).toBe(anchor)
    expect(menu.style.left).toBe('')
    expect(menu.style.top).toBe('')
    expect(measure).not.toHaveBeenCalled()
    // Interactions inside the trigger subtree or the portaled card stay open.
    expect(fireEvent.mouseDown(menu)).toBe(true)
    expect(fireEvent.mouseDown(trigger)).toBe(false)
    fireEvent.blur(trigger, { relatedTarget: menu })
    expect(screen.getByRole('menu')).toBeTruthy()
    fireEvent.pointerDown(document.body, { pointerType: 'touch' })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('renders no Agent-bound control for an addressed subagent session', () => {
    const load = vi.fn()
    render(<ModelSelect renderSlot={renderLabel}
      locked={false}
      available={false}
      directory={createSnapshotStore(state())}
      load={load} resolveText={resolveText}
      select={vi.fn().mockResolvedValue(undefined)}
      t={t}
    />)

    expect(screen.queryByRole('button')).toBeNull()
    expect(load).not.toHaveBeenCalled()
  })
})

describe('ModelSelect compact effort keyboard and touch', () => {
  function mountOpen() {
    const select = vi.fn().mockResolvedValue({ ok: true, value: undefined })
    render(<ModelSelect renderSlot={renderLabel} locked={false} available
      directory={createSnapshotStore(state())} load={vi.fn()} resolveText={resolveText} select={select} t={t} />)
    const trigger = screen.getByRole('button', { name: /Выберите модель/ })
    fireEvent.click(trigger)
    return { select, trigger }
  }

  it('opens effort directly with one surface and returns from model choices using Back', async () => {
    const { trigger, select } = mountOpen()
    const surface = screen.getByRole('menu', { name: ru['menu.aria'] })
    expect(screen.getAllByRole('menuitemradio').map(item => item.textContent)).toEqual(['Off', 'High', 'Max'])
    expect(screen.getByRole('group', { name: ru['menu.effort'] }).getAttribute('aria-describedby')).toBeTruthy()
    expect(screen.getByRole('menuitemradio', { name: 'High' }).getAttribute('aria-checked')).toBe('true')
    await expect(`${JSON.stringify({
      trigger: trigger.getAttribute('aria-label'),
      surface: surface.getAttribute('aria-label'),
      levels: screen.getAllByRole('menuitemradio').map(item => ({ name: item.textContent, checked: item.getAttribute('aria-checked') })),
      reset: screen.getByRole('menuitem', { name: ru['effort.reset'] }).getAttribute('aria-label'),
      content: surface.textContent,
    }, null, 2)}\n`).toMatchFileSnapshot('./expected/compact-effort.txt')
    expect(document.activeElement).toBe(trigger)
    expect(trigger.querySelectorAll('svg')).toHaveLength(2)
    fireEvent.click(screen.getByRole('menuitem', { name: /^Модель/ }))
    expect(screen.getByRole('group', { name: ru['menu.aria'] })).toBe(surface)
    expect(screen.queryByRole('group', { name: ru['menu.effort'] })).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: ru['menu.back'] }))
    const model = screen.getByRole('menuitem', { name: /^Модель/ })
    expect(document.activeElement).toBe(model)
    expect(screen.getByRole('menu', { name: ru['menu.aria'] })).toBe(surface)
    expect(select).not.toHaveBeenCalled()
  })

  it('moves through actual effort levels with left/right and Home/End without writing until activation', async () => {
    const { select } = mountOpen()
    const [off, high, max] = screen.getAllByRole('menuitemradio')
    act(() => { high!.focus() })
    fireEvent.keyDown(high!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(max)
    fireEvent.keyDown(max!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(off)
    fireEvent.keyDown(off!, { key: 'End' })
    expect(document.activeElement).toBe(max)
    fireEvent.keyDown(max!, { key: 'Home' })
    expect(document.activeElement).toBe(off)
    fireEvent.keyDown(off!, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(max)
    expect(select).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(max!, { key: 'Tab' })).toBe(false)
    expect(select).toHaveBeenCalledWith({ provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'max' })
    await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull() })
  })

  it.each(['Escape', 'Tab'])('closes effort with %s and restores trigger focus', async (key) => {
    const { trigger, select } = mountOpen()
    const high = screen.getByRole('menuitemradio', { name: 'High' })
    fireEvent.keyDown(high, { key, shiftKey: key === 'Tab' })
    expect(screen.queryByRole('menu')).toBeNull()
    await waitFor(() => { expect(document.activeElement).toBe(trigger) })
    expect(select).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(trigger, { key: 'Tab' })).toBe(true)
  })

  it('Tab enters the compact panel on its confirmed effort', () => {
    const { trigger } = mountOpen()
    fireEvent.keyDown(trigger, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'High' }))
  })

  it('keeps mousedown cancellable and chooses an effort only on the completed touch click', async () => {
    const { select, trigger } = mountOpen()
    const max = screen.getByRole('menuitemradio', { name: 'Max' })
    expect(fireEvent.mouseDown(max.firstElementChild!)).toBe(false)
    fireEvent.pointerDown(max, { pointerType: 'touch' })
    fireEvent.pointerCancel(max, { pointerType: 'touch' })
    expect(select).not.toHaveBeenCalled()
    fireEvent.pointerDown(max, { pointerType: 'touch' })
    fireEvent.pointerUp(max, { pointerType: 'touch' })
    fireEvent.click(max)
    await waitFor(() => { expect(document.activeElement).toBe(trigger) })
    expect(select).toHaveBeenCalledTimes(1)
  })

  it.each([1, 5])('opens %i-model choices without invoking a mobile keyboard and returns focus with Back', (count) => {
    const mobile = vi.spyOn(uiPrimitives, 'isMobileDevice').mockReturnValue(true)
    onTestFinished(() => { mobile.mockRestore() })
    render(<ModelSelect renderSlot={renderLabel} locked={false} available
      directory={createSnapshotStore(state({ groups: modelGroups(count) }))}
      load={vi.fn()} resolveText={resolveText} select={vi.fn()} t={t} />)
    const trigger = screen.getByRole('button', { name: /Выберите модель/ })
    fireEvent.click(trigger)
    expect(document.activeElement).toBe(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: /^Модель/ }))
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'DeepSeek-V4-Flash' }))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /^Модель/ }))
  })

  it('keeps a failed empty catalog navigable and retries its load', () => {
    const load = vi.fn()
    render(<ModelSelect renderSlot={renderLabel} locked={false} available
      directory={createSnapshotStore(state({ groups: [], status: 'error', error: 'catalog down' }))}
      load={load} resolveText={resolveText} select={vi.fn()} t={t} />)
    const trigger = screen.getByRole('button', { name: /Выберите модель/ })
    fireEvent.click(trigger)
    const retry = screen.getByRole('button', { name: 'Повторить' })
    expect(fireEvent.mouseDown(retry)).toBe(false)
    fireEvent.click(retry)
    expect(load).toHaveBeenCalledTimes(2)
    act(() => { retry.focus() })
    expect(fireEvent.keyDown(retry, { key: 'Tab' })).toBe(true)
    fireEvent.keyDown(retry, { key: 'Escape' })
    expect(screen.queryByRole('group', { name: ru['menu.aria'] })).toBeNull()
  })
})

describe('ModelSelect explicit effort reset', () => {
  type SelectionResult = Awaited<ReturnType<ComponentProps<typeof ModelSelect>['select']>>
  const resetName = ru['effort.reset']

  it.each(['high', 'max'])('clears the persisted %s override, rereads it and reopens on the actual model default', async (effort) => {
    let persisted: ModelSelection = { ...state().current!, reasoningEffort: effort }
    const directory = createSnapshotStore(state({ current: persisted }))
    const select = vi.fn(async (selection: ModelSelection) => {
      persisted = { ...selection }
      directory.set(state({ current: persisted }))
      return { ok: true as const, value: undefined }
    })
    const props = { renderSlot: renderLabel, locked: false, available: true, load: vi.fn(), resolveText, select, t }
    const view = render(<><textarea aria-label="Draft" defaultValue="Keep this draft" />
      <ModelSelect {...props} directory={directory} /></>)
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    const reset = screen.getByRole('menuitem', { name: resetName })
    expect(reset.hasAttribute('disabled')).toBe(false)
    act(() => { reset.focus() })
    fireEvent.keyDown(reset, { key: 'Tab' })
    await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull() })
    expect(select).toHaveBeenCalledExactlyOnceWith({ provider: 'deepseek-official', model: 'deepseek-v4-flash' })
    expect(persisted).not.toHaveProperty('reasoningEffort')
    expect((screen.getByRole('textbox', { name: 'Draft' }) as HTMLTextAreaElement).value).toBe('Keep this draft')
    view.unmount()

    const reread = createSnapshotStore(state({ current: { ...persisted } }))
    render(<ModelSelect {...props} directory={reread} />)
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    expect(screen.getByRole('menuitemradio', { name: 'High' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('menuitem', { name: resetName }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByText('По умолчанию: High')).toBeTruthy()
  })

  it('clears an override without inventing a provider default level', async () => {
    const groups = [{ id: 'provider', name: 'Provider', models: [{ id: 'model', name: 'Model',
      reasoning: { efforts: [{ id: 'standard', name: 'Standard' }] } }] }]
    const directory = createSnapshotStore(state({ groups,
      current: { provider: 'provider', model: 'model', reasoningEffort: 'standard' } }))
    const select = vi.fn(async (selection: ModelSelection) => {
      directory.set(state({ groups, current: selection }))
      return { ok: true as const, value: undefined }
    })
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory}
      load={vi.fn()} resolveText={resolveText} select={select} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: resetName }))
    await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull() })
    expect(directory.getSnapshot().current).toEqual({ provider: 'provider', model: 'model' })
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(1)
    expect(screen.getByRole('menuitemradio', { name: 'Standard' }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText(ru['effort.defaultUnknown'])).toBeTruthy()
  })

  it('locks all writes while reset is pending, preserves confirmation on failure, and retries the same reset', async () => {
    const previous = { ...state().current!, reasoningEffort: 'high' }
    const directory = createSnapshotStore(state({ current: previous }))
    const reset = Promise.withResolvers<SelectionResult>()
    const select = vi.fn<(selection: ModelSelection) => Promise<SelectionResult>>()
      .mockReturnValueOnce(reset.promise)
      .mockImplementationOnce(async selection => {
        directory.set(state({ current: selection }))
        return { ok: true, value: undefined }
      })
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory}
      load={vi.fn()} resolveText={resolveText} select={select} t={t} />)
    const trigger = screen.getByRole('button', { name: /Выберите модель/ })
    fireEvent.click(trigger)
    const action = screen.getByRole('menuitem', { name: resetName })
    fireEvent.pointerDown(action, { pointerType: 'touch' })
    fireEvent.pointerUp(action, { pointerType: 'touch' })
    fireEvent.click(action)
    fireEvent.click(action)
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Max' }))
    expect(select).toHaveBeenCalledTimes(1)
    expect(action.hasAttribute('disabled')).toBe(true)
    expect(trigger.getAttribute('aria-busy')).toBe('true')
    expect(directory.getSnapshot().current).toEqual(previous)
    expect(screen.getByRole('menuitemradio', { name: 'High' }).getAttribute('aria-checked')).toBe('true')
    await act(async () => { reset.resolve({ ok: false,
      error: new RemoteError('session/model-unavailable', 'Model unavailable', { provider: previous.provider, model: previous.model }) }) })
    expect(screen.getByRole('alert').textContent).toContain(ru['error.selection'])
    expect(directory.getSnapshot().current).toEqual(previous)
    fireEvent.click(trigger)
    fireEvent.click(trigger)
    expect(screen.getByRole('alert')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull() })
    expect(select).toHaveBeenCalledTimes(2)
    expect(select.mock.calls[1]?.[0]).toEqual({ provider: previous.provider, model: previous.model })
    expect(directory.getSnapshot().current).not.toHaveProperty('reasoningEffort')
  })

  it.each(['model', 'session'])('discards a late reset failure after changing the %s', async (change) => {
    const previous = { ...state().current!, reasoningEffort: 'max' }
    const directory = createSnapshotStore(state({ current: previous, groups: modelGroups(2) }))
    const deferred = Promise.withResolvers<SelectionResult>()
    const select = vi.fn().mockReturnValue(deferred.promise)
    const props = { renderSlot: renderLabel, locked: false, available: true, load: vi.fn(), resolveText, select, t }
    const view = render(<ModelSelect {...props} directory={directory} />)
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: resetName }))
    const next = state({ current: { provider: 'deepseek-official', model: 'model-2' }, groups: modelGroups(2) })
    if (change === 'model') act(() => { directory.set(next) })
    else view.rerender(<ModelSelect {...props} directory={createSnapshotStore(next)} />)
    await act(async () => { deferred.resolve({ ok: false,
      error: new RemoteError('session/model-unavailable', 'Stale failure', { provider: previous.provider, model: previous.model }) }) })
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Повторить' })).toBeNull()
    expect(screen.getByRole('button', { name: /Выберите модель/ }).textContent).toBe('Model 2')
    expect(select).toHaveBeenCalledTimes(1)
  })

  it('keeps a late successful reset from closing or focusing a replacement Session panel', async () => {
    const deferred = Promise.withResolvers<SelectionResult>()
    const select = vi.fn().mockReturnValue(deferred.promise)
    const props = { renderSlot: renderLabel, locked: false, available: true, load: vi.fn(), resolveText, select, t }
    const view = render(<ModelSelect {...props} directory={createSnapshotStore(state({ current: { ...state().current!, reasoningEffort: 'max' } }))} />)
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: resetName }))
    view.rerender(<ModelSelect {...props} directory={createSnapshotStore(state())} />)
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    const max = screen.getByRole('menuitemradio', { name: 'Max' })
    act(() => { max.focus() })
    await act(async () => { deferred.resolve({ ok: true, value: undefined }) })
    expect(screen.getByRole('menu', { name: ru['menu.aria'] })).toBeTruthy()
    expect(document.activeElement).toBe(max)
  })

  it('contains transport rejection and exposes an unconfirmed-write report', async () => {
    const directory = createSnapshotStore(state({ current: { ...state().current!, reasoningEffort: 'max' } }))
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory}
      load={vi.fn()} resolveText={resolveText} select={vi.fn().mockRejectedValue(new Error('Disconnected'))} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: resetName }))
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain(ru['error.selectionUnknown']) })
    expect(directory.getSnapshot().current?.reasoningEffort).toBe('max')
  })
})

describe('ModelSelect catalog size', () => {
  it.each([0, 1, 4, 5])('shows search only above four models (%i models)', (count) => {
    const groups = modelGroups(count)
    const current = { provider: 'deepseek-official', model: count > 1 ? 'model-2' : 'deepseek-v4-flash' }
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={createSnapshotStore(state({ groups, current }))}
      load={vi.fn()} resolveText={resolveText} select={vi.fn()} t={t} />)
    const trigger = screen.getByRole('button', { name: /Выберите модель/ })
    fireEvent.click(trigger)
    if (count > 0) fireEvent.click(screen.getByRole('menuitem', { name: /^Модель/ }))
    const rows = screen.queryAllByRole('menuitemradio')
    expect(rows).toHaveLength(count)
    if (count > 4) {
      const search = screen.getByRole('searchbox')
      expect(search).toBeInstanceOf(HTMLInputElement)
      expect(document.activeElement).toBe(search)
      expect(search.getAttribute('aria-activedescendant')).toBe(rows[1]!.id)
      expect(rows.every(row => row.tabIndex === -1)).toBe(true)
    } else {
      expect(screen.queryByRole('searchbox')).toBeNull()
      expect(document.activeElement).toBe(count === 0 ? trigger : rows[count > 1 ? 1 : 0])
      expect(rows.every(row => row.tabIndex === 0)).toBe(true)
    }
    if (count === 0) expect(screen.getByRole('status').textContent).toBe(ru['empty.models'])
  })

  it.each([0, 1, 4, 5])('opens an unselected %i-model catalog on search or its first row', (count) => {
    render(<ModelSelect renderSlot={renderLabel} locked={false} available
      directory={createSnapshotStore(state({ groups: modelGroups(count), current: null }))}
      load={vi.fn()} resolveText={resolveText} select={vi.fn()} t={t} />)
    const trigger = screen.getByRole('button', { name: 'Выберите модель' })
    fireEvent.click(trigger)
    const rows = screen.queryAllByRole('menuitemradio')
    expect(rows).toHaveLength(count)
    expect(rows.every(row => row.getAttribute('aria-checked') === 'false')).toBe(true)
    expect(document.activeElement).toBe(count > 4 ? screen.getByRole('searchbox') : rows[0] ?? trigger)
    if (count <= 4) expect(screen.queryByRole('searchbox')).toBeNull()
  })

  it.each([true, false])('clears search and restores focus across 5 → 4 → 5 models (checked: %s)', (checked) => {
    const current = { provider: 'deepseek-official', model: checked ? 'model-3' : 'removed' }
    const directory = createSnapshotStore(state({ groups: modelGroups(5), current }))
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory} load={vi.fn()}
      resolveText={resolveText} select={vi.fn()} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    if (checked) fireEvent.click(screen.getByRole('menuitem', { name: /^Модель/ }))
    const search = screen.getByRole('searchbox')
    fireEvent.change(search, { target: { value: 'Model 5' } })
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(1)
    expect(screen.getByRole('searchbox')).toBe(search)
    expect(document.activeElement).toBe(search)

    act(() => { directory.set(state({ groups: modelGroups(4), current })) })
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Очистить поиск' })).toBeNull()
    const rows = screen.getAllByRole('menuitemradio')
    expect(rows).toHaveLength(4)
    expect(document.activeElement).toBe(rows[checked ? 2 : 0])

    act(() => { directory.set(state({ groups: modelGroups(5), current })) })
    const restored = screen.getByRole('searchbox')
    expect(restored.getAttribute('value')).toBe('')
    expect(document.activeElement).toBe(restored)
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(5)
    expect(restored.getAttribute('aria-activedescendant'))
      .toBe(screen.getAllByRole('menuitemradio')[checked ? 2 : 0]!.id)
  })

  it('moves actual row focus with arrows, leaves Enter native, and selects with Tab in a small catalog', async () => {
    const select = vi.fn().mockResolvedValue({ ok: true, value: undefined })
    render(<ModelSelect renderSlot={renderLabel} locked={false} available
      directory={createSnapshotStore(state({ groups: modelGroups(4), current: { provider: 'deepseek-official', model: 'model-2' } }))}
      load={vi.fn()} resolveText={resolveText} select={select} t={t} />)
    const trigger = screen.getByRole('button', { name: /Выберите модель/ })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: /^Модель/ }))
    const rows = screen.getAllByRole('menuitemradio')
    expect(document.activeElement).toBe(rows[1])
    expect(fireEvent.keyDown(rows[1]!, { key: 'ArrowDown' })).toBe(false)
    expect(document.activeElement).toBe(rows[2])
    fireEvent.keyDown(rows[2]!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rows[3])
    fireEvent.keyDown(rows[3]!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rows[0])
    fireEvent.keyDown(rows[0]!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(rows[3])
    fireEvent.keyDown(rows[3]!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(rows[2])
    expect(rows[2]!.hasAttribute('data-highlighted')).toBe(true)
    expect(fireEvent.keyDown(rows[2]!, { key: 'Enter' })).toBe(true)
    expect(fireEvent.keyDown(rows[2]!, { key: 'ArrowLeft' })).toBe(true)
    expect(document.activeElement).toBe(rows[2])
    expect(select).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(rows[2]!, { key: 'Tab' })).toBe(false)
    expect(select).toHaveBeenCalledWith({ provider: 'deepseek-official', model: 'model-3' })
    await waitFor(() => { expect(document.activeElement).toBe(trigger) })
    expect(screen.queryByRole('group', { name: 'Модель и рассуждения' })).toBeNull()
    expect(trigger.hasAttribute('data-selection-focus')).toBe(true)
  })

  it('keeps Tab selection available after hovering a small-catalog row', async () => {
    const select = vi.fn().mockResolvedValue({ ok: true, value: undefined })
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={createSnapshotStore(state({ groups: modelGroups(4) }))}
      load={vi.fn()} resolveText={resolveText} select={select} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /^Модель/ }))
    const row = screen.getByRole('menuitemradio', { name: 'Model 3' })
    fireEvent.pointerMove(row, { pointerType: 'mouse' })
    expect(document.activeElement).toBe(row)
    expect(row.hasAttribute('data-highlighted')).toBe(true)
    expect(fireEvent.keyDown(row, { key: 'Tab' })).toBe(false)
    expect(select).toHaveBeenCalledWith({ provider: 'deepseek-official', model: 'model-3' })
    await waitFor(() => { expect(screen.queryByRole('group', { name: 'Модель и рассуждения' })).toBeNull() })
  })

  it.each(['Escape', 'Tab'])('leaves a small model pane with %s and returns to its root cell', (key) => {
    const select = vi.fn()
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={createSnapshotStore(state({ groups: modelGroups(4) }))}
      load={vi.fn()} resolveText={resolveText} select={select} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /^Модель/ }))
    const row = screen.getAllByRole('menuitemradio')[0]!
    expect(fireEvent.keyDown(row, { key, shiftKey: key === 'Tab' })).toBe(false)
    const cell = screen.getByRole('menuitem', { name: /^Модель/ })
    expect(document.activeElement).toBe(cell)
    expect(select).not.toHaveBeenCalled()
    fireEvent.keyDown(cell, { key, shiftKey: key === 'Tab' })
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('ModelSelect search', () => {
  it('clears search when reopening an unselected large catalog', () => {
    render(<ModelSelect renderSlot={renderLabel} locked={false} available
      directory={createSnapshotStore(state({ groups: modelGroups(5), current: null }))}
      load={vi.fn()} resolveText={resolveText} select={vi.fn()} t={t} />)
    const trigger = screen.getByRole('button', { name: 'Выберите модель' })
    fireEvent.click(trigger)
    const search = screen.getByRole('searchbox')
    expect(document.activeElement).toBe(search)
    fireEvent.change(search, { target: { value: 'zzzz' } })
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(screen.queryByRole('group', { name: 'Модель и рассуждения' })).toBeNull()
    fireEvent.click(trigger)
    expect(screen.getByRole('searchbox').getAttribute('value')).toBe('')
    expect(document.activeElement).toBe(screen.getByRole('searchbox'))
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(5)
  })

  it('hides empty provider headings and announces an empty catalog', () => {
    const directory = createSnapshotStore(state({ groups: [
      ...state().groups, { id: 'empty', name: 'Empty Provider', models: [] },
    ] }))
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory} load={vi.fn()}
      resolveText={resolveText} select={vi.fn()} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Модель/ }))
    expect(screen.queryByRole('group', { name: 'Empty Provider' })).toBeNull()
    act(() => { directory.set(state({ groups: [] })) })
    expect(screen.getByRole('status').textContent).toBe(ru['empty.models'])
    expect(screen.getByRole('status').closest('[role="menu"]')).toBeNull()
  })

  it.each(['Enter', 'Tab'])('returns focus silently after %s accepts the current model, without suppressing later focus', async (key) => {
    const select = vi.fn()
    render(<>
      <button type="button">Outside</button>
      <ModelSelect renderSlot={renderLabel} locked={false} available directory={createSnapshotStore(state({ groups: modelGroups(5) }))}
        load={vi.fn()} resolveText={resolveText} select={select} t={t} />
    </>)
    const trigger = screen.getByRole('button', { name: /Выберите модель/ })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: /Модель/ }))
    fireEvent.keyDown(screen.getByRole('searchbox'), { key })
    await waitFor(() => { expect(document.activeElement).toBe(trigger) })
    expect(trigger.hasAttribute('data-selection-focus')).toBe(true)
    expect(select).not.toHaveBeenCalled()
    act(() => { screen.getByRole('button', { name: 'Outside' }).focus() })
    expect(trigger.hasAttribute('data-selection-focus')).toBe(false)
    act(() => { trigger.focus() })
    expect(trigger.hasAttribute('data-selection-focus')).toBe(false)
  })

  it.each(['Enter', 'Tab'])('keeps typing focus while arrows wrap across groups and %s accepts the highlight', async (key) => {
    const select = vi.fn().mockResolvedValue({ ok: true, value: undefined })
    const directory = createSnapshotStore(state({
      current: { provider: 'deepseek-official', model: 'beta' },
      groups: [
        { id: 'deepseek-official', name: 'DeepSeek', models: [{ id: 'alpha', name: 'Alpha' }, { id: 'beta', name: 'Beta' }] },
        { id: 'other', name: 'Other', models: [
          { id: 'delta', name: 'Delta' }, { id: 'epsilon', name: 'Epsilon' }, { id: 'gamma', name: 'Gamma' },
        ] },
      ],
    }))
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory} load={vi.fn()}
      resolveText={resolveText} select={select} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: /Выберите модель/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Модель/ }))
    const search = screen.getByRole('searchbox')
    expect(search).toBeInstanceOf(HTMLInputElement)
    const [alpha, beta, delta, epsilon, gamma] = screen.getAllByRole('menuitemradio')
    expect(search.getAttribute('aria-activedescendant')).toBe(beta!.id)
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    expect(search.getAttribute('aria-activedescendant')).toBe(delta!.id)
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    expect(search.getAttribute('aria-activedescendant')).toBe(epsilon!.id)
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    expect(search.getAttribute('aria-activedescendant')).toBe(gamma!.id)
    expect(document.activeElement).toBe(search)
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    expect(search.getAttribute('aria-activedescendant')).toBe(alpha!.id)
    fireEvent.keyDown(search, { key: 'ArrowUp' })
    expect(search.getAttribute('aria-activedescendant')).toBe(gamma!.id)
    expect(gamma!.hasAttribute('data-highlighted')).toBe(true)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(scrollIntoView.mock.instances.at(-1)).toBe(gamma)
    expect(fireEvent.keyDown(search, { key: 'ArrowLeft' })).toBe(true)
    expect(fireEvent.keyDown(search, { key: 'ArrowRight' })).toBe(true)
    fireEvent.keyDown(search, { key: 'ArrowDown', isComposing: true })
    expect(search.getAttribute('aria-activedescendant')).toBe(gamma!.id)
    fireEvent.change(search, { target: { value: 'alp' } })
    expect(search.getAttribute('aria-activedescendant')).toBe(screen.getByRole('menuitemradio', { name: 'Alpha' }).id)
    fireEvent.change(search, { target: { value: 'zzzz' } })
    expect(search.hasAttribute('aria-activedescendant')).toBe(false)
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(select).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(search, { key: 'Tab' })).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Очистить поиск' }))
    const restored = screen.getAllByRole('menuitemradio')
    expect(search.getAttribute('aria-activedescendant')).toBe(restored[0]!.id)
    fireEvent.pointerMove(restored[4]!, { pointerType: 'mouse' })
    expect(search.getAttribute('aria-activedescendant')).toBe(restored[4]!.id)
    expect(document.activeElement).toBe(search)
    fireEvent.keyDown(search, { key })
    expect(select).toHaveBeenCalledWith({ provider: 'other', model: 'gamma' })
    await waitFor(() => { expect(screen.queryByRole('group', { name: 'Модель и рассуждения' })).toBeNull() })
    const trigger = screen.getByRole('button', { name: /Выберите модель/ })
    await waitFor(() => { expect(document.activeElement).toBe(trigger) })
    expect(trigger.hasAttribute('data-selection-focus')).toBe(true)
  })

  it('filters model names fuzzily, hides empty groups, clears on reopening, and selects a result', async () => {
    const directory = createSnapshotStore(state({ groups: [
      ...modelGroups(4),
      { id: 'other', name: 'Other', models: [{ id: 'gemini', name: 'Gemini Flash' }] },
    ] }))
    const select = vi.fn().mockResolvedValue({ ok: true, value: undefined })
    render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory} load={vi.fn()}
      resolveText={resolveText} select={select} t={t} />)
    const trigger = screen.getByRole('button', { name: /Выберите модель/ })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: /Модель/ }))
    const search = screen.getByRole('searchbox')
    expect(document.activeElement).toBe(search)
    expect(search.closest('[role="menu"]')).toBeNull()
    expect(fireEvent.keyDown(search, { key: 'ArrowDown', isComposing: true })).toBe(true)
    expect(document.activeElement).toBe(search)
    fireEvent.change(search, { target: { value: '  GMFL  ' } })
    expect(screen.getAllByRole('menuitemradio').map(row => row.textContent)).toEqual(['Gemini Flash'])
    expect(screen.getByRole('searchbox')).toBe(search)
    expect(document.activeElement).toBe(search)
    expect(screen.queryByRole('group', { name: 'DeepSeek' })).toBeNull()
    expect(trigger.textContent).toContain('DeepSeek-V4-Flash')
    fireEvent.change(search, { target: { value: 'zzzz' } })
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('Нет подходящих моделей.')
    expect(status.closest('[role="menu"]')).toBeNull()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(fireEvent.keyDown(search, { key: 'ArrowDown' })).toBe(false)
    expect(document.activeElement).toBe(search)
    fireEvent.click(screen.getByRole('button', { name: 'Очистить поиск' }))
    expect(search.getAttribute('value')).toBe('')
    expect(document.activeElement).toBe(search)
    expect(screen.queryByRole('button', { name: 'Очистить поиск' })).toBeNull()
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(5)
    fireEvent.change(search, { target: { value: 'gmfl' } })
    fireEvent.keyDown(search, { key: 'Escape' })
    fireEvent.click(screen.getByRole('menuitem', { name: /Модель/ }))
    expect(screen.getByRole('searchbox').getAttribute('value')).toBe('')
    const reopened = screen.getByRole('searchbox')
    fireEvent.change(reopened, { target: { value: 'gmfl' } })
    const row = screen.getByRole('menuitemradio', { name: 'Gemini Flash' })
    expect(screen.getByRole('menu', { name: 'Модель' }).contains(row)).toBe(true)
    fireEvent.keyDown(reopened, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(reopened)
    expect(reopened.getAttribute('aria-activedescendant')).toBe(row.id)
    fireEvent.keyDown(reopened, { key: 'Tab' })
    await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull() })
    expect(select).toHaveBeenCalledWith({ provider: 'other', model: 'gemini' })
  })
})

it('hides the inherited effort until a listed model is selected', async () => {
  const directory = createSnapshotStore<ModelDirectoryState>(state({ current: null, routable: false, retainedEffort: 'High' }))
  render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory} load={vi.fn()}
    resolveText={resolveText} select={vi.fn()} t={t} />)
  const trigger = screen.getByRole('button', { name: 'Выберите модель' })
  expect(trigger.hasAttribute('disabled')).toBe(false)
  await expect(`${trigger.textContent}\n`).toMatchFileSnapshot('./expected/unselected-model.txt')
  expect(trigger.textContent).not.toContain('High')
  fireEvent.click(trigger)
  expect(screen.queryByRole('menuitem', { name: /Модель/ })).toBeNull()
  expect(screen.getByRole('menuitemradio', { name: 'DeepSeek-V4-Flash' })).toBeTruthy()
  expect(screen.queryByRole('searchbox')).toBeNull()
  const row = screen.getByRole('menuitemradio', { name: 'DeepSeek-V4-Flash' })
  expect(document.activeElement).toBe(row)
  fireEvent.keyDown(row, { key: 'Escape' })
  expect(screen.queryByRole('group', { name: 'Модель и рассуждения' })).toBeNull()
  fireEvent.click(trigger)
  expect(screen.queryByRole('searchbox')).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'DeepSeek-V4-Flash' }))
})


it('places account and official models before third-party models', async () => {
  const groups = ['custom', 'deepseek-official', 'deepseek-account', 'another'].map(id => ({
    id, name: id, models: [1, 2].map(index => ({ id: `${id}-${index}`, name: `${id}-${index}` })),
  }))
  const directory = createSnapshotStore<ModelDirectoryState>(state({ current: null, groups }))
  render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory} load={vi.fn()}
    resolveText={resolveText} select={vi.fn()} t={t} />)
  fireEvent.click(screen.getByRole('button', { name: 'Выберите модель' }))
  const names = screen.getAllByRole('menuitemradio').map(row => row.textContent)
  expect(names).toEqual([
    'deepseek-account-1', 'deepseek-account-2', 'deepseek-official-1', 'deepseek-official-2',
    'custom-1', 'custom-2', 'another-1', 'another-2',
  ])
  expect(groups.map(group => group.id)).toEqual(['custom', 'deepseek-official', 'deepseek-account', 'another'])
  await expect(`${names.join('\n')}\n`).toMatchFileSnapshot('./expected/account-first.txt')
})

it.each([en, ru])('localizes the account group while preserving external names', (copy) => {
  const groups = ['deepseek-account', 'custom'].map(id => ({
    id, name: id === 'deepseek-account' ? 'DeepSeek Account' : 'My Gateway',
    models: [{ id: 'model', name: 'Model' }],
  }))
  render(<ModelSelect renderSlot={renderLabel} locked={false} available
    directory={createSnapshotStore(state({ current: null, groups }))}
    load={vi.fn()} resolveText={resolveText} select={vi.fn()} t={key => key in copy ? copy[key as keyof typeof copy] : key} />)
  fireEvent.click(screen.getByRole('button', { name: copy['trigger.selectAria'] }))
  expect(screen.getByRole('group', { name: copy['provider.account'] })).toBeTruthy()
  expect(screen.getByRole('group', { name: 'My Gateway' })).toBeTruthy()
})

it('restores the account model name after login without changing the saved route', () => {
  const groups = [{ id: 'deepseek-account', name: 'DeepSeek Account', models: [
    { id: 'deepseek-flash', name: 'DeepSeek Flash', reasoning },
  ] }]
  const selected = { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' }
  const directory = createSnapshotStore(state({ current: selected, groups, retainedEffort: 'High' }))
  render(<ModelSelect renderSlot={renderLabel} locked={false} available directory={directory} load={vi.fn()}
    resolveText={resolveText} select={vi.fn()} t={t} />)
  expect(screen.getByRole('button', { name: /Выберите модель, текущую/ }).textContent).toBe('DeepSeek FlashHigh')
  act(() => { directory.update((snapshot) => { snapshot.groups = []; snapshot.routable = false }) })
  expect(screen.getByRole('button', { name: 'Выберите модель' }).textContent).toBe('Выберите модель')
  act(() => { directory.update((snapshot) => { snapshot.groups = groups; snapshot.routable = true }) })
  expect(screen.getByRole('button', { name: /Выберите модель, текущую/ }).textContent).toBe('DeepSeek FlashHigh')
  expect(directory.getSnapshot().current).toEqual(selected)
})


it('dismisses contributed options with focus on the trigger before opening another overlay', () => {
  const renderSlot = vi.fn((_name: string, _owner: object) => null)
  render(<ModelSelect locked={false} available directory={createSnapshotStore(state())}
    load={vi.fn()} resolveText={resolveText} select={vi.fn()} t={t} renderSlot={renderSlot} />)
  const trigger = screen.getByRole('button', { name: /^Выберите модель/ })
  fireEvent.click(trigger)
  const options = renderSlot.mock.calls.find(call => call[0] === 'conversation.input.model.options')
  if (options?.[0] !== 'conversation.input.model.options') throw new Error('Missing model options')
  act(() => {
    screen.getAllByRole('menuitem')[0]!.focus()
    ;(options[1] as OwnerOf<'conversation.input.model.options'>).dismiss()
    expect(document.activeElement).toBe(trigger)
  })
  expect(screen.queryByRole('menu')).toBeNull()
})
