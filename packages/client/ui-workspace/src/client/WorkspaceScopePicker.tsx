/** Host-verified directory selection for the New chat composer. */
import { useEffect, useRef, useState } from 'react'
import type { WorkspaceId, WorkspaceProject, WorkspaceScopeRequest, WorkspaceScopeView } from '@alakai-harness/alakai-api-workspace-controller/client'
import { Button, IconChevronDownOutlineRegular, IconFolderCloseRegular, Menu, type MenuEntry } from '@alakai-harness/alakai-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@alakai-harness/alakai-client-ui-slots'
import { relativizeToCwd, workspaceTitleOf } from '@alakai-harness/alakai-util-workspace-path'
import css from './WorkspacePicker.module.css'

/** Read registered projects and verify one selection through the Workspace Host API. */
export interface WorkspaceScopePickerInjected {
  /** Read the current project roster of the confirmed workspace. */
  listProjects: (workspaceId: WorkspaceId) => Promise<readonly WorkspaceProject[]>
  /** Confirm the scope or return undefined on refusal. */
  inspect: (request: WorkspaceScopeRequest) => Promise<WorkspaceScopeView | undefined>
}

type Props = PropsRuntime<'conversation.hero.scope'> & PropsLocale<'workspace'> & InjectFace<WorkspaceScopePickerInjected>
const ROOT = '::workspace-root'
const RETRY = '::retry-project-list'

/** @param props - the confirmed Workspace and selection callbacks. @returns the scope picker and its menu. */
export function WorkspaceScopePicker({ workspace, scope, onConfirm, onPending, listProjects, inspect, t }: Props) {
  const [open, setOpen] = useState(false)
  const [projects, setProjects] = useState<readonly WorkspaceProject[]>()
  const [loadError, setLoadError] = useState(false)
  const [verifyError, setVerifyError] = useState(false)
  const [pending, setPending] = useState(false)
  const [retry, setRetry] = useState(0)
  const request = useRef<AbortController>()
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    let current = true
    setLoadError(false)
    void listProjects(workspace.workspaceId).then(
      rows => { if (current) setProjects(rows) },
      () => { if (current) setLoadError(true) },
    )
    return () => { current = false }
  }, [listProjects, open, retry, workspace.workspaceId])

  useEffect(() => () => { request.current?.abort() }, [])

  const close = (): void => {
    request.current?.abort()
    request.current = undefined
    setPending(false)
    onPending(false)
    setOpen(false)
  }
  const select = (id: string): void => {
    if (request.current !== undefined) return
    if (id === RETRY) {
      setRetry(value => value + 1)
      return
    }
    const project = projects?.find(row => row.id === id)
    if (id !== ROOT && project === undefined) return
    const candidate = new AbortController()
    request.current = candidate
    setPending(true)
    setVerifyError(false)
    onPending(true)
    const choice: WorkspaceScopeRequest = project === undefined
      ? { kind: 'workspace', workspaceId: workspace.workspaceId }
      : { kind: 'project', workspaceId: workspace.workspaceId, projectId: project.id }
    void inspect(choice).then(value => {
      if (candidate.signal.aborted) return
      if (value === undefined) setVerifyError(true)
      else {
        onConfirm(value)
        setOpen(false)
      }
    }, () => {
      if (!candidate.signal.aborted) setVerifyError(true)
    }).finally(() => {
      if (request.current !== candidate || candidate.signal.aborted) return
      request.current = undefined
      setPending(false)
      onPending(false)
    })
  }

  const icon = <IconFolderCloseRegular size={16} />
  const label = scope.kind === 'workspace' ? t('scope.root') : relativizeToCwd(scope.root, workspace.path)
  const entries: MenuEntry[] = [{ id: ROOT, label: t('scope.root'), icon, disabled: pending }]
  for (const project of projects ?? []) entries.push({
    id: project.id, label: relativizeToCwd(project.path, workspace.path), icon, disabled: pending || loadError,
  })
  return <>
    <Button size="sm" variant="toolbar" ref={trigger} className={css.scopeTrigger} icon={icon}
      data-draft-scope="" aria-label={`${t('scope.choose')} · ${label}`} aria-haspopup="menu" aria-expanded={open}
      title={scope.root} onClick={() => { if (open) close(); else { setVerifyError(false); setOpen(true) } }}>
      <span>{label}</span><IconChevronDownOutlineRegular size={12} />
    </Button>
    <Menu open={open} onClose={close} anchor={null} anchorRef={trigger} autoFocus portal side="top"
      items={entries} selectedId={scope.kind === 'workspace' ? ROOT : scope.projectId} onSelect={select}
      footer={loadError ? [{ id: RETRY, label: t('picker.retry'), disabled: pending }] : []}>
      {projects === undefined && !loadError && <div role="status" className={css.menuStatus}>{t('scope.loading')}</div>}
      {pending && <div role="status" className={css.menuStatus}>{t('scope.verifying')}</div>}
      {loadError && <div role="alert" className={css.menuStatus}>{t('scope.listFailed')}</div>}
      {verifyError && <div role="alert" className={css.menuStatus}>{t('scope.refused')}</div>}
    </Menu>
  </>
}

/** @param props - the existing Session and its summary reader. @returns its fixed directory label, when known. */
export function SessionWorkspaceScope({ sessionId, useSessions, t }: PropsRuntime<'conversation.session.header.actions'> & PropsLocale<'workspace'>) {
  const cwd = useSessions(state => state.byId[sessionId]?.cwd)
  return cwd ? <span className={css.fixedScope} data-session-scope="" title={cwd}
    aria-label={t('scope.fixed', { path: cwd })}>{workspaceTitleOf(cwd) || cwd}</span> : null
}
