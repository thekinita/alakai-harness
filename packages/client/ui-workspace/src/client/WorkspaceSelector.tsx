/** The confirmed Web Workspace and its switch, management, and Add actions. */
import type { RefObject } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { WorkspaceId } from '@alakai-harness/alakai-api-workspace-controller/client'
import { workspaceDisplayTitle } from '@alakai-harness/alakai-api-workspace-controller/default-workspace'
import type { WebStartupState } from '@alakai-harness/alakai-client-ui-conversation/client'
import { Button, IconChevronDownOutlineRegular, IconEditOutlineRegular, IconFolderCloseRegular, IconPlusOutlineRegular,
  IconTrashOutlineRegular, Menu, MenuItemButton, Modal } from '@alakai-harness/alakai-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime } from '@alakai-harness/alakai-client-ui-slots'
import type { SessionId } from '@alakai-harness/alakai-session/types'
import type { WorkspacePickerInjected } from './contract/slots.ts'
import type { WorkspaceShortcutState } from './shortcuts.ts'
import { WorkspacePickFlow } from './WorkspacePicker.tsx'
import css from './WorkspacePicker.module.css'

/** Confirmed selection and keyboard Add request used by the sidebar selector. */
export type WorkspaceSelectorInjected = WorkspacePickerInjected & {
  /** Check whether the current Peer may inspect this Workspace. */
  mayInspectWorkspace: (id: WorkspaceId) => boolean
  /** Start confirming a selection for this window. */
  selectWorkspace: (id: WorkspaceId, signal: AbortSignal) => Promise<void>
  /** Request the Add flow. */
  add: () => void
  /** Consume an Add request. */
  dismissAdd: () => void
  /** Reflect path-picker occupancy in the Add command. */
  directoryBusy: (busy: boolean) => void
  /** Whether the advertised history entry is currently readable outside Workspace groups. */
  canRecoverHistory: (id: SessionId) => boolean
  /** Read the particular historical Session chosen in the dialog. */
  recoverHistory: (id: SessionId, signal: AbortSignal) => Promise<boolean | undefined>
  /** Request the shared confirmation dialog for the captured Workspace. */
  requestWorkspaceAction: (id: WorkspaceId, displayTitle: string, action: 'rename' | 'delete') => void
  hooks: WorkspacePickerInjected['hooks'] & {
    workspaceContext: HostObservable<WebStartupState>
    addRequested: HostObservable<WorkspaceShortcutState>
    accessRevision: HostObservable<number>
  }
}

/** Render properties for the root sidebar selector entry. */
export type WorkspaceSelectorProps = PropsRuntime<'sidebar.workspace.selector'>
  & PropsRenderSlots<'sidebar.workspaces.directoryFlow'> & PropsLocale<'workspace'> & InjectFace<WorkspaceSelectorInjected>

/** Render the active Workspace and its anchored picker without changing Session data.
 * @param props - Host snapshot, navigation, path picker, and localized labels.
 * @returns the first row in the sidebar's content.
 */
export function WorkspaceSelector({ useWorkspaceContext, useAddRequested, useWorkspaces, useDirectoryFlow, useSessions, useAccessRevision, useRemoteAccess,
  useWorkspaceAccess, mayInspectWorkspace, renderSlot, selectWorkspace, createWorkspace, retryWorkspaces, add, dismissAdd, directoryBusy,
  canRecoverHistory, recoverHistory, requestWorkspaceAction, t }: WorkspaceSelectorProps) {
  const workspaceId = useWorkspaceContext(state => state.workspaceId)
  const hasGlobalWorkspaceInspection = useRemoteAccess('workspace/inspectScope')
  const canCreateWorkspace = useRemoteAccess('workspace/create')
  const selectionUnavailable = useWorkspaceContext(state => state.problem === 'workspaceUnavailable')
  const registry = useWorkspaces(state => state)
  const workspace = registry.items.find(item => item.workspaceId === workspaceId)
  const hasPicker = useDirectoryFlow(occupied => occupied)
  const canAdd = canCreateWorkspace && hasPicker
  const addRequested = useAddRequested(state => state.addRequested)
  const busy = useAddRequested(state => state.directoryBusy)
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyError, setHistoryError] = useState(false)
  const [managementTarget, setManagementTarget] = useState<WorkspaceManagementTarget | null>(null)
  const sessions = useSessions(state => state)
  useAccessRevision(revision => revision)
  const canInspectWorkspace = hasGlobalWorkspaceInspection || registry.items.some(item => mayInspectWorkspace(item.workspaceId))
  const selection = useRef<AbortController | undefined>(undefined)
  const trigger = useRef<HTMLButtonElement>(null)
  const addTrigger = useRef<HTMLButtonElement>(null)
  useEffect(() => () => { selection.current?.abort(); selection.current = undefined }, [])
  useEffect(() => { if (addRequested) { setOpen(false); setManagementTarget(null) } }, [addRequested])

  const cancelSelection = (): void => {
    selection.current?.abort()
    selection.current = undefined
    setPending(false)
  }
  const close = (): void => {
    cancelSelection()
    setOpen(false)
    setManagementTarget(null)
    dismissAdd()
  }
  const choose = (id: WorkspaceId): void => {
    selection.current?.abort()
    const request = new AbortController()
    selection.current = request
    setPending(true)
    void selectWorkspace(id, request.signal).then(
      () => {
        if (request.signal.aborted) return
        setOpen(false)
        trigger.current?.focus({ preventScroll: true })
      },
      () => { /* The Workspace notice reports a refusal. */ },
    ).finally(() => {
      if (selection.current !== request) return
      selection.current = undefined
      setPending(false)
    })
  }

  const chooseHistory = async (id: SessionId): Promise<void> => {
    if (selection.current !== undefined) return
    const request = new AbortController()
    selection.current = request
    setPending(true)
    setHistoryError(false)
    try {
      const opened = await recoverHistory(id, request.signal)
      if (request.signal.aborted) return
      if (opened === true) setHistoryOpen(false)
      else if (opened === false) setHistoryError(true)
    } catch (reason: unknown) {
      if (!request.signal.aborted) {
        console.warn('could not open read-only history:', reason)
        setHistoryError(true)
      }
    } finally {
      if (selection.current === request) { selection.current = undefined; setPending(false) }
    }
  }
  const history = historyOpen ? sessions.ids.filter(canRecoverHistory) : []

  if (!canInspectWorkspace && !canCreateWorkspace) return null
  const label = workspace === undefined ? t('picker.choose') : workspaceDisplayTitle(workspace.title, t('workspace.defaultName'))
  return <div className={css.sidebarSelector} data-workspace-selector="">
    <button type="button" ref={trigger} className={css.selectorTrigger} aria-haspopup="menu"
      aria-expanded={open || managementTarget !== null} aria-label={workspace === undefined ? label : `${t('picker.choose')} · ${label}`} title={label}
      onClick={() => { if (open || managementTarget !== null) close(); else if (!busy) setOpen(true) }}>
      <IconFolderCloseRegular size={16} /><span>{label}</span><IconChevronDownOutlineRegular size={12} />
    </button>
    {canAdd && <button type="button" ref={addTrigger} className={css.selectorAdd}
      aria-label={t('workspace.add')} title={t('workspace.add')} disabled={busy || pending} onClick={add}>
      <IconPlusOutlineRegular size={16} />
    </button>}
    <WorkspacePickFlow t={t} open={open || addRequested} anchorRef={addRequested ? addTrigger : trigger}
      useWorkspaces={useWorkspaces} useDirectoryFlow={useDirectoryFlow} createWorkspace={createWorkspace}
      retryWorkspaces={retryWorkspaces} addOnly={addRequested} selectedId={workspaceId} isSelectionPending={pending}
      selectionUnavailable={selectionUnavailable}
      manageWorkspace={workspace === undefined ? undefined : () => {
        setOpen(false)
        setManagementTarget({ workspaceId: workspace.workspaceId, displayTitle: label, path: workspace.path })
      }}
      recoverHistory={() => {
        trigger.current?.focus({ preventScroll: true })
        setOpen(false)
        setHistoryError(false)
        setHistoryOpen(true)
      }}
      onClose={close} onPick={choose} onBusyChange={directoryBusy}
      renderDirectoryFlow={owner => renderSlot('sidebar.workspaces.directoryFlow', owner)} />
    {managementTarget !== null && <WorkspaceManagementMenu target={managementTarget} anchorRef={trigger}
      useWorkspaceAccess={useWorkspaceAccess} requestWorkspaceAction={requestWorkspaceAction}
      onClose={() => { setManagementTarget(null) }} t={t} />}
    <Modal open={historyOpen} title={t('history.recover')} description={t('history.description')} closeLabel={t('close')}
      onClose={() => { cancelSelection(); setHistoryOpen(false) }}>
      {historyError && <p role="alert">{t('session.openFailed')}</p>}
      {history.length === 0 ? <p>{t('history.empty')}</p> : <ul className={css.historyList}>
        {history.map(id => <li key={id}><Button variant="outline" disabled={pending} onClick={() => { void chooseHistory(id) }}>
          <span>{sessions.byId[id]?.title ?? t('session.untitled')}</span><small>{id}</small>
        </Button></li>)}
      </ul>}
    </Modal>
  </div>
}

type WorkspaceManagementTarget = {
  workspaceId: WorkspaceId
  displayTitle: string
  path: string
}

type WorkspaceManagementMenuProps = Pick<WorkspaceSelectorProps, 'useWorkspaceAccess' | 'requestWorkspaceAction' | 't'> & {
  target: WorkspaceManagementTarget
  anchorRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
}

/** Render live permitted actions for the Workspace captured when management opened.
 * @param props - captured target, trigger, access hook, and shared dialog request.
 * @returns the portaled management menu.
 */
function WorkspaceManagementMenu({ target, anchorRef, useWorkspaceAccess, requestWorkspaceAction, onClose, t }: WorkspaceManagementMenuProps) {
  const canRename = useWorkspaceAccess(target.workspaceId, 'workspace/rename')
  const canDelete = useWorkspaceAccess(target.workspaceId, 'workspace/delete')
  const request = (action: 'rename' | 'delete'): void => {
    onClose()
    requestWorkspaceAction(target.workspaceId, target.displayTitle, action)
  }
  return <Menu open anchor={null} anchorRef={anchorRef} onClose={onClose} portal autoFocus>
    <div className={css.managementTarget}>
      <span>{target.displayTitle}</span>
      <small>{target.path}</small>
    </div>
    {canRename && <MenuItemButton icon={<IconEditOutlineRegular size={16} />} onSelect={() => { request('rename') }}>
      {t('rename')}
    </MenuItemButton>}
    {canDelete && <MenuItemButton icon={<IconTrashOutlineRegular size={16} />} danger separatorBefore={canRename}
      onSelect={() => { request('delete') }}>{t('delete.workspace')}</MenuItemButton>}
    {!canRename && !canDelete && <div className={css.menuStatus}>{t('workspace.noActions')}</div>}
  </Menu>
}
