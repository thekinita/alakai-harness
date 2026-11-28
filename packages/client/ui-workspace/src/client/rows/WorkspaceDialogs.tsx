/** Workspace rename and removal dialogs, keyed by their captured request. */
import { useEffect, useId, useRef, useState } from 'react'
import { Button, Input, Modal } from '@alakai-harness/alakai-client-ui-primitives'
import type { WorkspaceId, WorkspaceView } from '@alakai-harness/alakai-api-workspace-controller/client'
import type { WorkspaceActionRequest, WorkspaceBrowserProps } from '../contract/slots.ts'
import css from '../WorkspacePicker.module.css'

type Props = Pick<WorkspaceBrowserProps, 'renameWorkspace' | 'deleteWorkspace' | 'settleWorkspaceAction' | 't'> & {
  request: WorkspaceActionRequest
  workspaces: readonly WorkspaceView[]
  web?: boolean
}

/** @param props - captured request, current Workspace list, and existing mutations. @returns the active dialog. */
export function WorkspaceDialogs({ request, workspaces, renameWorkspace, deleteWorkspace, settleWorkspaceAction, t, web = false }: Props) {
  const composingRef = useRef(false)
  const active = useRef(true)
  const mutationPending = useRef(false)
  const renameFeedbackId = useId()
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const renameTarget = request.action === 'rename' ? request : null
  const [renameDraft, setRenameDraft] = useState(request.displayTitle)
  const [renaming, setRenaming] = useState(false)
  const [renameError, setRenameError] = useState<string | null>(null)
  const renameTrimmed = renameDraft.trim()
  // Self is excluded by identity, not by title: the draft is seeded with the
  // localized label, which for an automatically titled Workspace equals its
  // own displayed title without being a conflict with itself.
  const renameDuplicate = renameTarget !== null && renameTrimmed !== ''
    && workspaces.some(w => w.workspaceId !== renameTarget.workspaceId && w.title === renameTrimmed)
  const renameBlocked = renaming || renameTrimmed === ''
    || renameTarget === null || renameTrimmed === renameTarget.storedTitle || renameDuplicate
  const closeRename = () => {
    if (mutationPending.current) return
    settleWorkspaceAction()
    setRenameError(null)
  }
  const confirmRename = () => {
    if (renameBlocked || mutationPending.current) return
    mutationPending.current = true
    setRenaming(true)
    setRenameError(null)
    renameWorkspace(renameTarget.workspaceId, renameTrimmed).then(() => {
      if (!active.current) return
      mutationPending.current = false
      setRenaming(false)
      settleWorkspaceAction()
    }).catch((reason: unknown) => {
      if (!active.current) return
      mutationPending.current = false
      setRenaming(false)
      setRenameError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  const deleteTarget = request.action === 'delete' ? request : null
  const [deleting, setDeleting] = useState(false)
  const [deleteCommittedId, setDeleteCommittedId] = useState<WorkspaceId | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  useEffect(() => {
    if (deleteCommittedId === null
      || workspaces.some(workspace => workspace.workspaceId === deleteCommittedId)) return
    setDeleting(false)
    setDeleteCommittedId(null)
    mutationPending.current = false
    settleWorkspaceAction()
  }, [deleteCommittedId, workspaces, settleWorkspaceAction])
  const closeDelete = () => {
    if (mutationPending.current) return
    settleWorkspaceAction()
    setDeleteError(null)
  }
  const confirmDelete = () => {
    /* v8 ignore next -- the Modal is absent without a target and its button is disabled while deleting. */
    if (mutationPending.current || deleteTarget === null) return
    mutationPending.current = true
    setDeleting(true)
    setDeleteCommittedId(null)
    setDeleteError(null)
    deleteWorkspace(deleteTarget.workspaceId).then(() => {
      if (!active.current) return
      // Keep the confirmation pending until this component has rendered the
      // committed list projection without the deleted id. Closing earlier
      // exposes one stale React frame to the next Create Workspace gesture.
      setDeleteCommittedId(deleteTarget.workspaceId)
    }).catch((reason: unknown) => {
      if (!active.current) return
      mutationPending.current = false
      setDeleting(false)
      setDeleteError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  return <>
    <Modal
      open={renameTarget !== null}
      onClose={closeRename}
      closeLabel={t('close')}
      title={t('rename.workspace.title')}
      footer={(
        <>
          <Button variant="outline" disabled={renaming} onClick={closeRename}>{t('cancel')}</Button>
          <Button variant="primary" disabled={renameBlocked} onClick={confirmRename}>{t('rename')}</Button>
        </>
      )}
    >
      <label className={css.dialogField}>
        {t('field.workspaceName')}
        <Input
          className={css.dialogInput}
          value={renameDraft}
          aria-invalid={renameDuplicate || renameError !== null || undefined}
          aria-describedby={renameFeedbackId}
          data-modal-autofocus
          readOnly={renaming}
          onFocus={(e) => { e.target.select() }}
          onChange={(e) => { setRenameDraft(e.target.value); setRenameError(null) }}
          onCompositionStart={() => { composingRef.current = true }}
          onCompositionEnd={() => { composingRef.current = false }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !composingRef.current && !e.nativeEvent.isComposing
              && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
              e.preventDefault()
              confirmRename()
            }
          }}
        />
      </label>
      <div id={renameFeedbackId} className={css.dialogFeedback} aria-busy={renaming}>
        {renaming && <div className={css.dialogStatus} role="status">{t('rename.pending')}</div>}
        {renameDuplicate && <div className={css.dialogError} role="alert">{t('conflict.named', { name: renameTrimmed })}</div>}
        {renameError !== null && <div className={css.dialogError} role="alert">{t('rename.failed', { message: renameError })}</div>}
      </div>
    </Modal>

    <Modal
      open={deleteTarget !== null}
      onClose={closeDelete}
      closeLabel={t('close')}
      title={t('delete.workspace')}
      {...deleteTarget === null
        ? {}
        : { description: t(web ? 'delete.webDescription' : 'delete.desc', { name: deleteTarget.displayTitle }) }}
      footer={(
        <>
          <Button variant="outline" disabled={deleting} onClick={closeDelete}>{t('cancel')}</Button>
          <Button
            variant="outline"
            className={css.deleteAction}
            disabled={deleting}
            onClick={confirmDelete}
          >
            {t('delete.workspace')}
          </Button>
        </>
      )}
    >
      <div className={css.dialogFeedback} aria-busy={deleting}>
        {deleting && <div className={css.dialogStatus} role="status">{t('delete.pending')}</div>}
        {deleteError !== null && <div className={css.dialogError} role="alert">{t('delete.failed', { message: deleteError })}</div>}
      </div>
    </Modal>
  </>
}
