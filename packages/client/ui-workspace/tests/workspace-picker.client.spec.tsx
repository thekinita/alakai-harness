// @vitest-environment jsdom
import { contextMenuHook } from '@alakai-harness/alakai-client-test-runtime'
import type { GlobalStandardProps } from '@alakai-harness/alakai-client-ui-slots'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { SessionListState } from '@alakai-harness/alakai-api-session-controller/client'
import type {
  WorkspaceId, WorkspaceSnapshot, WorkspaceView,
} from '@alakai-harness/alakai-api-workspace-controller/client'
import type {} from '@alakai-harness/alakai-client-locale/client'
import { allowAllAccess, bindSnapshotSelector, makeTranslate } from '@alakai-harness/alakai-client-test-runtime'
import { ru as commonRu } from '@alakai-harness/alakai-client-locale/src/locales/ru.ts'
import type { SessionStatusSnapshot } from '@alakai-harness/alakai-client-ui-session/client'
import type { DirectoryFlowOwnerProps, WorkspacePickerProps } from '../src/client/contract/slots.ts'
import { WorkspacePicker } from '../src/client/WorkspacePicker.tsx'
import { WorkspaceDialogs } from '../src/client/rows/WorkspaceDialogs.tsx'
import { ru } from '../src/client/locales.ts'

// Every fixture carries the resource hook the resources plugin merges into GlobalStandardProps.
const useResource = (() => ({ status: 'none' as const, value: undefined, failure: undefined, reload: () => {} })) as GlobalStandardProps['useResource']
const usePanelInfo: GlobalStandardProps['usePanelInfo'] = selector => selector({ activePanelId: null })

afterEach(() => {
  cleanup()
  for (const element of document.querySelectorAll('[data-picker-anchor]')) element.remove()
})

// The seat's key domain is workspace ∪ common; the stub mirrors the real
// lookup chain (namespace, then common vocabulary, then the key).
const t: WorkspacePickerProps['t'] = makeTranslate(ru, commonRu)

const wid = (id: string) => id as WorkspaceId
function workspace(id: string, title = id): WorkspaceView {
  return {
    workspaceId: wid(id), path: `/projects/${id}`, title, sessionIds: [],
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  }
}
function hook<T>(snapshot: T) {
  return function select<S>(selector: (state: T) => S): S { return selector(snapshot) }
}
const sessions: SessionListState = {
  ids: [], byId: {}, phase: 'ready', projectionsBySession: {},
}
const noPendingInteraction: SessionStatusSnapshot = new Map()
const workspaceState = (items: readonly WorkspaceView[]): WorkspaceSnapshot => ({
  items, archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null,
})
function anchor(): { current: HTMLElement } {
  const element = document.createElement('button')
  element.dataset.pickerAnchor = ''
  element.setAttribute('aria-label', 'Workspace selector')
  document.body.append(element)
  element.getBoundingClientRect = () => ({
    top: 10, left: 20, width: 30, height: 40, right: 50, bottom: 50,
    x: 20, y: 10, toJSON: () => ({}),
  })
  return { current: element }
}

/**
 * Probe occupant of the directory-flow hole: records the latest owner
 * conversation so tests drive onPicked/onCancel/onError like a composed flow
 * package would, and renders a marker element while the flow is open.
 */
function flowProbe() {
  const probe: { owner: DirectoryFlowOwnerProps | undefined } = { owner: undefined }
  const renderSlot = ((_name: string, owner: DirectoryFlowOwnerProps) => {
    probe.owner = owner
    return owner.open ? <div data-testid="directory-flow" data-busy={owner.busy} /> : null
  }) as never
  return { probe, renderSlot }
}

/** Manual occupancy source bound like the renderer would: flip() drives the hook like a real registration change. */
function occupancySource(initial = true) {
  let occupied = initial
  const listeners = new Set<() => void>()
  const useDirectoryFlow = bindSnapshotSelector({
    getSnapshot: () => occupied,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  })
  return {
    useDirectoryFlow,
    flip: (next: boolean) => {
      occupied = next
      for (const listener of [...listeners]) listener()
    },
  }
}

function mount(
  items: readonly WorkspaceView[] = [workspace('alpha', 'Alpha')],
  createWorkspace = vi.fn(),
  occupancy = occupancySource(),
  options: { state?: WorkspaceSnapshot; isSelectionPending?: boolean; retryWorkspaces?: () => void } = {},
) {
  const onPick = vi.fn()
  const onClose = vi.fn()
  const anchorRef = anchor()
  const { probe, renderSlot } = flowProbe()
  const renderPicker = (nextItems: readonly WorkspaceView[]) => (
    <WorkspacePicker
      open
      anchorRef={anchorRef}
      useSessions={hook(sessions)}
      useSessionStatus={hook(noPendingInteraction)}
      useSessionRetainInfo={() => undefined}
      usePanelInfo={usePanelInfo} useContextMenu={contextMenuHook()} useResource={useResource}
      useWorkspaces={hook(options.state ?? workspaceState(nextItems))}
      {...allowAllAccess}
      onPick={onPick}
      onClose={onClose}
      createWorkspace={createWorkspace}
      retryWorkspaces={options.retryWorkspaces}
      isSelectionPending={options.isSelectionPending}
      useDirectoryFlow={occupancy.useDirectoryFlow}
      renderSlot={renderSlot}
      t={t}
    />
  )
  const view = render(
    renderPicker(items),
  )
  return {
    view, onPick, onClose, createWorkspace, probe, occupancy, anchorRef,
    rerenderItems: (nextItems: readonly WorkspaceView[]) => { view.rerender(renderPicker(nextItems)) },
  }
}

function chooseAdd(): void {
  fireEvent.click(screen.getByRole('menuitem', { name: 'Добавить рабочее пространство…' }))
}

describe('WorkspacePicker', () => {
  it('labels same-title Workspaces with distinguishing path suffixes and forwards the selected id', () => {
    const b = mount([
      { ...workspace('alpha', 'Shared'), path: '/one/a/Shared' },
      { ...workspace('beta', 'Shared'), path: '/two/a/Shared' },
      workspace('gamma', 'Alone'),
    ])
    expect(screen.getAllByRole('menuitem').map(entry => entry.textContent))
      .toEqual(['Shared one/a/Shared', 'Shared two/a/Shared', 'Alone', 'Добавить рабочее пространство…'])
    // The full path stays reachable when a narrow menu truncates the row.
    expect(screen.getByText('two/a/Shared').parentElement?.title).toBe('/two/a/Shared')
    expect(screen.getByRole('menuitem', { name: 'Alone' }).querySelector('[title]')).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Shared two/a/Shared' }))
    expect(b.onPick).toHaveBeenCalledWith(wid('beta'))
  })

  it('opens the composed directory flow, adopts its picked path, and selects the returned Workspace', async () => {
    const created = { ...workspace('adopted'), path: '/tmp/project', title: 'project' }
    const createWorkspace = vi.fn(async () => created)
    const b = mount([workspace('alpha', 'Alpha')], createWorkspace)
    expect(screen.queryByTestId('directory-flow')).toBeNull()
    chooseAdd()
    expect(b.onClose).toHaveBeenCalled()
    expect(screen.getByTestId('directory-flow')).toBeTruthy()
    await act(async () => { b.probe.owner!.onPicked('/tmp/project') })
    expect(createWorkspace).toHaveBeenCalledWith({ path: '/tmp/project' })
    await waitFor(() => { expect(b.onPick).toHaveBeenCalledWith(created.workspaceId) })
    // Successful adoption withdraws the flow request.
    expect(screen.queryByTestId('directory-flow')).toBeNull()
  })

  it('raises the flow straight from the anchor gesture when adding is the only entry', () => {
    // Nothing to list and one action left: a one-row menu would offer no
    // choice, so the owner's open request lands in the flow itself.
    const b = mount([])
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Добавить рабочее пространство…' })).toBeNull()
    expect(b.onClose).toHaveBeenCalled()
    expect(screen.getByTestId('directory-flow')).toBeTruthy()
  })

  it('treats flow cancellation as a silent no-op', () => {
    const b = mount([workspace('alpha', 'Alpha')])
    chooseAdd()
    act(() => { b.probe.owner!.onCancel() })
    expect(screen.queryByTestId('directory-flow')).toBeNull()
    expect(b.createWorkspace).not.toHaveBeenCalled()
    expect(b.onPick).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(b.anchorRef.current)
  })

  it('consumes a one-entry open request once when the directory chooser is cancelled', () => {
    const b = mount([])
    act(() => { b.probe.owner!.onCancel() })
    expect(screen.queryByTestId('directory-flow')).toBeNull()
    expect(b.onClose).toHaveBeenCalledTimes(1)
    expect(b.createWorkspace).not.toHaveBeenCalled()
    expect(b.onPick).not.toHaveBeenCalled()
  })

  it('ignores a retired directory interaction after a new one opens', () => {
    const b = mount()
    chooseAdd()
    const retired = b.probe.owner!
    act(() => { retired.onCancel() })
    chooseAdd()
    act(() => { retired.onPicked('/retired'); retired.onError('retired error') })
    expect(b.createWorkspace).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByTestId('directory-flow')).toBeTruthy()
  })

  it('adopts only once and holds the interaction until its Host mutation settles', async () => {
    let resolve!: (workspace: WorkspaceView) => void
    const pending = new Promise<WorkspaceView>((settle) => { resolve = settle })
    const b = mount(undefined, vi.fn(() => pending))
    chooseAdd()
    const owner = b.probe.owner!
    act(() => {
      owner.onPicked('/chosen')
      owner.onPicked('/duplicate')
      owner.onCancel()
    })
    expect(b.createWorkspace).toHaveBeenCalledExactlyOnceWith({ path: '/chosen' })
    expect(b.probe.owner!.open).toBe(true)
    expect(b.probe.owner!.busy).toBe(true)
    await act(async () => { resolve(workspace('chosen')); await pending })
    expect(b.onPick).toHaveBeenCalledExactlyOnceWith(wid('chosen'))
  })

  it('does not select an adopted workspace after its picker owner unmounts', async () => {
    let resolve!: (workspace: WorkspaceView) => void
    const pending = new Promise<WorkspaceView>((settle) => { resolve = settle })
    const b = mount(undefined, vi.fn(() => pending))
    chooseAdd()
    act(() => { b.probe.owner!.onPicked('/chosen') })
    b.view.unmount()
    await act(async () => { resolve(workspace('chosen')); await pending })
    expect(b.onPick).not.toHaveBeenCalled()
  })

  it('reports a non-Error adoption failure in the folder-error surface', async () => {
    const b = mount([workspace('alpha', 'Alpha')], vi.fn(async () => { throw 'permission denied' }))
    chooseAdd()
    await act(async () => { b.probe.owner!.onPicked('/one/project') })
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Не удалось открыть папку' })).toBeTruthy()
    })
    expect(screen.getByRole('alert').textContent).toContain('permission denied')
    expect(b.probe.owner!.open).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать еще раз' }))
    expect(b.probe.owner!.open).toBe(true)
    expect(b.onPick).not.toHaveBeenCalled()
  })

  it('disables every menu action from flow open through adoption, and reports busy to the flow', async () => {
    let resolve!: (workspace: WorkspaceView) => void
    const pending = new Promise<WorkspaceView>((settle) => { resolve = settle })
    const created = workspace('adopted')
    const b = mount([workspace('alpha', 'Alpha')], vi.fn(() => pending))
    chooseAdd()
    // The flow is open but nothing is picked yet: a chooser pending on the
    // host display must already block concurrent workspace actions.
    expect(screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Alpha' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Добавить рабочее пространство…' }).disabled).toBe(true)
    act(() => { b.probe.owner!.onPicked('/tmp/project') })
    expect(b.probe.owner!.busy).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Alpha' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Добавить рабочее пространство…' }).disabled).toBe(true)
    await act(async () => { resolve(created); await pending })
    expect(b.probe.owner!.busy).toBe(false)
  })

  it('shows the flow-reported failure in the folder-error surface', () => {
    const b = mount([workspace('alpha', 'Alpha')])
    chooseAdd()
    act(() => { b.probe.owner!.onError('no chooser installed') })
    expect(screen.getByRole('alert').textContent).toContain('no chooser installed')
    expect(screen.queryByTestId('directory-flow')).toBeNull()
    expect(b.createWorkspace).not.toHaveBeenCalled()
  })

  it('closes the folder-error surface when the user cancels', () => {
    const b = mount([workspace('alpha', 'Alpha')])
    chooseAdd()
    act(() => { b.probe.owner!.onError('no chooser installed') })
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('waits to show its menu until an optional anchor is available', () => {
    const { renderSlot } = flowProbe()
    render(
      <WorkspacePicker
        open useSessions={hook(sessions)} useWorkspaces={hook(workspaceState([workspace('alpha', 'Alpha')]))}
        useSessionStatus={hook(noPendingInteraction)}
        useSessionRetainInfo={() => undefined}
        usePanelInfo={usePanelInfo} useContextMenu={contextMenuHook()} useResource={useResource}
        {...allowAllAccess}
        onPick={vi.fn()} onClose={vi.fn()} createWorkspace={vi.fn()}
        useDirectoryFlow={occupancySource().useDirectoryFlow} renderSlot={renderSlot} t={t}
      />,
    )
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('keeps the menu up while the list baseline is still in flight', () => {
    const state: WorkspaceSnapshot = {
      ...workspaceState([]), phase: 'pending', state: 'loading',
    }
    const { renderSlot } = flowProbe()
    render(
      <WorkspacePicker
        open anchorRef={anchor()} useSessions={hook(sessions)} useWorkspaces={hook(state)}
        useSessionStatus={hook(noPendingInteraction)}
        useSessionRetainInfo={() => undefined}
        usePanelInfo={usePanelInfo} useContextMenu={contextMenuHook()} useResource={useResource}
        {...allowAllAccess}
        onPick={vi.fn()} onClose={vi.fn()} createWorkspace={vi.fn()}
        useDirectoryFlow={occupancySource().useDirectoryFlow} renderSlot={renderSlot} t={t}
      />,
    )
    // An empty list is not final yet: jumping into the directory flow here
    // would pre-empt the workspaces about to arrive.
    expect(screen.getByRole('status').textContent).toBe('Загрузка рабочих областей…')
    expect(screen.getByRole('menu').contains(screen.getByRole('status'))).toBe(true)
    expect(screen.queryByTestId('directory-flow')).toBeNull()
    expect(screen.getByRole('menuitem', { name: 'Добавить рабочее пространство…' })).toBeTruthy()
  })

  it('keeps failed registry loading distinct from empty and offers retry without selecting', () => {
    const retryWorkspaces = vi.fn()
    const b = mount([], vi.fn(), occupancySource(), {
      state: { ...workspaceState([]), phase: 'pending', state: 'error' },
      retryWorkspaces,
    })
    expect(screen.getByRole('menu').contains(screen.getByRole('alert'))).toBe(true)
    expect(screen.getByRole('alert').textContent).toContain('Не удалось загрузить рабочие пространства')
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByTestId('directory-flow')).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Повторить' }))
    expect(retryWorkspaces).toHaveBeenCalledOnce()
    expect(b.onPick).not.toHaveBeenCalled()
    expect(screen.getByRole('menuitem', { name: 'Добавить рабочее пространство…' })).toBeTruthy()
  })

  it('blocks stale registry targets until the current registry has settled', () => {
    const alpha = workspace('alpha', 'Alpha')
    const b = mount([alpha], vi.fn(), occupancySource(), {
      state: { ...workspaceState([alpha]), state: 'loading' },
    })
    const target = screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Alpha' })
    expect(target.disabled).toBe(true)
    fireEvent.click(target)
    expect(b.onPick).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe('Загрузка рабочих областей…')
  })

  it('blocks concurrent targets while selection is pending and keeps Escape dismissal available', () => {
    const b = mount(undefined, vi.fn(), occupancySource(), { isSelectionPending: true })
    for (const target of screen.getAllByRole<HTMLButtonElement>('menuitem')) {
      expect(target.disabled).toBe(true)
      fireEvent.click(target)
    }
    expect(screen.getByRole('status').textContent).toBe('Смена рабочего пространства…')
    expect(b.onPick).not.toHaveBeenCalled()
    expect(b.createWorkspace).not.toHaveBeenCalled()
    b.anchorRef.current.focus()
    fireEvent.keyDown(b.anchorRef.current, { key: 'Escape' })
    expect(b.onClose).toHaveBeenCalled()
  })

  it('explains a ready empty registry even when no directory picker is composed', () => {
    const b = mount([], vi.fn(), occupancySource(false))
    expect(screen.getByRole('status').textContent).toBe('Рабочих пространств пока нет.')
    expect(screen.queryByRole('menuitem')).toBeNull()
    expect(screen.queryByTestId('directory-flow')).toBeNull()
    expect(b.createWorkspace).not.toHaveBeenCalled()
  })

  it('holds the anchor gesture while an adoption is still settling', async () => {
    // The auto-open path obeys the same busy rule as the disabled menu entry:
    // an occupant that re-registers mid-adoption must not raise a second flow.
    let resolve!: (workspace: WorkspaceView) => void
    const pending = new Promise<WorkspaceView>((settle) => { resolve = settle })
    const created = workspace('adopted')
    const b = mount([workspace('alpha', 'Alpha')], vi.fn(() => pending))
    chooseAdd()
    act(() => { b.probe.owner!.onPicked('/tmp/project') })
    expect(b.probe.owner!.busy).toBe(true)
    // The list empties under the still-settling adoption (the workspace was
    // deleted elsewhere), which would otherwise make add the only entry.
    act(() => { b.rerenderItems([]) })
    expect(b.createWorkspace).toHaveBeenCalledTimes(1)
    await act(async () => { resolve(created); await pending })
    expect(b.probe.owner!.busy).toBe(false)
  })

  it('hides the add entry while the directory-flow hole is empty', () => {
    mount([workspace('alpha', 'Alpha')], vi.fn(), occupancySource(false))
    expect(screen.getByRole('menuitem', { name: 'Alpha' })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: 'Добавить рабочее пространство…' })).toBeNull()
  })

  it('shows the add entry when a flow package activates after the first paint', () => {
    const b = mount([workspace('alpha', 'Alpha')], vi.fn(), occupancySource(false))
    expect(screen.queryByRole('menuitem', { name: 'Добавить рабочее пространство…' })).toBeNull()
    // Registration changes flow through the subscription, no re-render needed.
    act(() => { b.occupancy.flip(true) })
    expect(screen.getByRole('menuitem', { name: 'Добавить рабочее пространство…' })).toBeTruthy()
  })

  it('keeps Choose again inert while the flow occupant is gone, and snaps back a flow opened over an empty hole', async () => {
    const b = mount([workspace('alpha', 'Alpha')], vi.fn(async () => { throw new Error('adoption failed') }))
    chooseAdd()
    await act(async () => { b.probe.owner!.onPicked('/one/project') })
    await waitFor(() => { expect(screen.getByRole('dialog', { name: 'Не удалось открыть папку' })).toBeTruthy() })
    // The occupant unloads while the error dialog is up: retrying would open
    // a flow nobody can serve or cancel, so the button goes inert.
    act(() => { b.occupancy.flip(false) })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Выбрать еще раз' }).disabled).toBe(true)
    // Cancel stays the way out, and the menu actions are usable again.
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Alpha' }).disabled).toBe(false)
  })

  it('withdraws an open flow when its occupant unloads, re-enabling the menu actions', () => {
    const b = mount([workspace('alpha', 'Alpha')])
    chooseAdd()
    expect(screen.getByTestId('directory-flow')).toBeTruthy()
    // The flow plugin unloads mid-interaction (HMR): nobody is left to
    // cancel, so the owner withdraws and the actions come back.
    act(() => { b.occupancy.flip(false) })
    expect(b.probe.owner!.open).toBe(false)
    expect(screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Alpha' }).disabled).toBe(false)
    expect(screen.queryByRole('menuitem', { name: 'Добавить рабочее пространство…' })).toBeNull()
  })
})

describe('Workspace management dialog lifetime', () => {
  it('retains rename focus while pending and connects failed submission to the field', async () => {
    let reject!: (reason: Error) => void
    const renameWorkspace = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail }))
    const settleWorkspaceAction = vi.fn()
    render(<WorkspaceDialogs
      request={{ action: 'rename', workspaceId: wid('alpha'), displayTitle: 'Alpha', storedTitle: 'Alpha' }}
      workspaces={[workspace('alpha', 'Alpha')]}
      renameWorkspace={renameWorkspace}
      deleteWorkspace={vi.fn()}
      settleWorkspaceAction={settleWorkspaceAction}
      t={t}
    />)
    const input = screen.getByLabelText<HTMLInputElement>('Имя рабочей области')
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: 'Renamed' } })
    act(() => {
      fireEvent.keyDown(input, { key: 'Enter' })
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    expect(renameWorkspace).toHaveBeenCalledExactlyOnceWith(wid('alpha'), 'Renamed')
    expect(input.readOnly).toBe(true)
    expect(document.activeElement).toBe(input)
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(settleWorkspaceAction).not.toHaveBeenCalled()
    await act(async () => { reject(new Error('rename denied')) })
    expect(input.readOnly).toBe(false)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toContain('rename denied')
    expect(input.value).toBe('Renamed')
    expect(settleWorkspaceAction).not.toHaveBeenCalled()
  })

  it('does not dismiss a replacement request when the retired rename settles', async () => {
    let resolve!: () => void
    const pending = new Promise<void>((settle) => { resolve = settle })
    const settleWorkspaceAction = vi.fn()
    const view = render(<WorkspaceDialogs
      request={{ action: 'rename', workspaceId: wid('alpha'), displayTitle: 'Alpha', storedTitle: 'Alpha' }}
      workspaces={[workspace('alpha', 'Alpha')]}
      renameWorkspace={() => pending}
      deleteWorkspace={vi.fn()}
      settleWorkspaceAction={settleWorkspaceAction}
      t={t}
    />)
    fireEvent.change(screen.getByLabelText('Имя рабочей области'), { target: { value: 'Renamed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Переименовать' }))
    view.unmount()
    await act(async () => { resolve(); await pending })
    expect(settleWorkspaceAction).not.toHaveBeenCalled()
  })
})
