/** Current-session permission picker backed by the Host catalog and Session projection. */
import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import clsx from 'clsx'
import {
  focusWithoutRing, IconChevronDownOutlineRegular, Menu,
  PermissionIconAutoReviewRegular, PermissionIconFullAccessRegular,
  PermissionIconReadOnlyRegular, PermissionIconWorkspaceWriteRegular, RiskConfirmation,
} from '@alakai-harness/alakai-client-ui-primitives'
import type { MenuEntry } from '@alakai-harness/alakai-client-ui-primitives'
import type {
  HostObservable, InjectFace, PropsLocale, PropsRuntime,
} from '@alakai-harness/alakai-client-ui-slots'
import type {} from '@alakai-harness/alakai-client-ui-conversation/client'
import type { PermissionCatalogState } from './catalog.ts'
import { PERMISSION_ACCESS_NS } from './locales.ts'
import {
  AUTO_REVIEW_PRESET as AUTO_REVIEW, displayPermissionPreset,
  FULL_ACCESS_PRESET as FULL_ACCESS, permissionPresetDescription,
} from './presentation.ts'
import css from './PermissionSelect.module.css'

const permissionGlyphs = new Map<string, ReactNode>([
  ['read-only', <PermissionIconReadOnlyRegular />],
  ['workspace-write', <PermissionIconWorkspaceWriteRegular />],
  [FULL_ACCESS, <PermissionIconFullAccessRegular />],
  [AUTO_REVIEW, <PermissionIconAutoReviewRegular />],
])

/** Business face injected by the permission package's slot registration. */
export interface PermissionSelectInjected {
  hooks: {
    /** Current Host catalog and its loading or failure state. */
    permissionCatalog: HostObservable<PermissionCatalogState>
  }
  /** Submit one current-session preset through the existing command writer. */
  select: (preset: string) => Promise<boolean>
  /** Request a fresh Host catalog after a failed read. */
  reload: () => void
}

/** Complete props derived from the conversation slot, injected hooks, and locale. */
export type PermissionSelectProps =
  PropsRuntime<'conversation.input.permission'>
  & InjectFace<PermissionSelectInjected>
  & PropsLocale<typeof PERMISSION_ACCESS_NS>

/** Render the current confirmed mode and an anchored catalog picker.
 * @param props - scoped selection, catalog, writer, lock state and locale.
 * @returns a picker, or null when this Session has no permission capability.
 */
export function PermissionSelect({
  locked, select, reload, usePermissionCatalog, useProjection, t,
}: PermissionSelectProps) {
  const selection = useProjection('permissions')
  const ordinary = useProjection('sessionListMetadata', metadata => metadata?.executionMode === 'ordinary')
  const catalogState = usePermissionCatalog(state => state)
  const catalog = catalogState.value
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [confirmation, setConfirmation] = useState<string | null>(null)
  const [acknowledged, setAcknowledged] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const operation = useRef(0)
  const restoreAfterWrite = useRef(false)
  const feedbackId = useId()

  useEffect(() => {
    setPending(false)
    setFailed(false)
    restoreAfterWrite.current = false
    return () => { operation.current += 1 }
  }, [select])

  useEffect(() => {
    if (pending || !restoreAfterWrite.current) return
    restoreAfterWrite.current = false
    const trigger = triggerRef.current
    if (document.activeElement === document.body && trigger !== null && !trigger.disabled) {
      focusWithoutRing(trigger, { preventScroll: true })
    }
  }, [pending])

  useEffect(() => {
    if (!locked && selection !== undefined && catalog !== null
      && (confirmation === null || catalog.options.some(option => option.value === confirmation))) return
    setOpen(false)
    setAcknowledged(false)
    setConfirmation(null)
  }, [catalog, confirmation, locked, selection])

  if (selection === undefined) return null
  const currentValue = selection.currentValue
  const current = catalog?.options.find(option => option.value === currentValue)
  const permissionLabel = (value: string, name: string): string => value === AUTO_REVIEW
    ? t('auto.label') : displayPermissionPreset(value, name, t)
  const currentLabel = permissionLabel(currentValue, current?.name ?? currentValue)
  const busy = pending || confirmation !== null
  const loading = catalogState.status === 'loading'
  const unavailable = catalogState.status === 'unavailable'
  const catalogFailed = catalogState.status === 'error'
  const empty = catalogState.status === 'ready' && catalog?.options.length === 0
  const feedback = failed ? t('failed') : pending ? t('saving')
    : catalogFailed ? t('catalogFailed') : unavailable ? t('unavailable')
      : loading ? t('loading') : empty ? t('empty') : locked ? t('locked') : null
  const icon = permissionGlyphs.get(currentValue)
  const items: MenuEntry[] = [
    { type: 'label', id: 'permission-title', text: t('title') },
    ...(catalog?.options.map(option => {
      const description = permissionPresetDescription(option.value, option.name, option.description, t)
      return {
        id: option.value,
        icon: permissionGlyphs.get(option.value),
        label: (
          <span className={css.option}>
            <span className={css.optionLabel}>
              <span data-permission-title="">{permissionLabel(option.value, option.name)}</span>
              {option.value === AUTO_REVIEW && <span className={css.badge}>{' '}{t('auto.badge')}</span>}
            </span>
            {description !== undefined && <span className={css.optionDescription}>{' '}{description}</span>}
          </span>
        ),
      }
    }) ?? []),
  ]

  const submit = (id: string): void => {
    const epoch = ++operation.current
    const focused = document.activeElement
    restoreAfterWrite.current = focused === triggerRef.current
      || (focused !== null && focused.closest('[role="menu"], [role="dialog"]') !== null)
    setPending(true)
    setFailed(false)
    void select(id)
      .catch(() => false)
      .then(ok => {
        if (epoch !== operation.current) return
        setFailed(!ok)
        setPending(false)
      })
  }

  const closeConfirmation = (): void => {
    setAcknowledged(false)
    setConfirmation(null)
  }

  const choose = (id: string): void => {
    setOpen(false)
    if (locked || busy || catalogState.status !== 'ready'
      || !catalog?.options.some(option => option.value === id) || id === currentValue) return
    setFailed(false)
    if (id === FULL_ACCESS || id === AUTO_REVIEW) {
      const trigger = triggerRef.current
      if (trigger !== null) focusWithoutRing(trigger, { preventScroll: true })
      setAcknowledged(false)
      setConfirmation(id)
      return
    }
    submit(id)
  }

  return (
    <span className={css.control}>
      <Menu
        open={open}
        items={items}
        selectedId={currentValue}
        onSelect={choose}
        onClose={() => { setOpen(false) }}
        footer={[{ type: 'label', id: 'permission-scope', text: t(ordinary ? 'scope.ordinary' : 'scope') }]}
        listClassName={css.menu}
        side="top"
        portal
        autoFocus
        anchor={(
          <button
            ref={triggerRef}
            type="button"
            className={css.trigger}
            aria-label={t('mode', { name: currentLabel })}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-busy={pending || loading}
            aria-describedby={feedback === null ? undefined : feedbackId}
            disabled={locked || pending || loading || unavailable || empty}
            onClick={() => {
              if (catalogFailed) { reload(); return }
              setOpen(value => !value)
            }}
          >
            {icon !== undefined && <span className={css.triggerIcon} aria-hidden>{icon}</span>}
            <span className={css.triggerLabel}>{currentLabel}</span>
            <span className={clsx(css.chevron, open && css.chevronOpen)} aria-hidden>
              <IconChevronDownOutlineRegular />
            </span>
          </button>
        )}
      />
      {feedback !== null && (
        <span id={feedbackId} className={clsx(css.feedback, (failed || catalogFailed || unavailable || empty) && css.feedbackVisible)} role={failed || catalogFailed ? 'alert' : 'status'}>
          {feedback}
          {catalogFailed && <button type="button" className={css.retry} disabled={locked} onClick={reload}>{t('retry')}</button>}
        </span>
      )}
      {confirmation !== null && (
        <RiskConfirmation
          open
          title={t(confirmation === AUTO_REVIEW ? 'auto.confirm.title' : 'confirm.title')}
          description={t(confirmation === AUTO_REVIEW ? 'auto.confirm.description'
            : ordinary ? 'confirm.description.ordinary' : 'confirm.description')}
          acknowledgeLabel={t(confirmation === AUTO_REVIEW ? 'auto.confirm.acknowledge' : 'confirm.acknowledge')}
          cancelLabel={t('confirm.cancel')}
          closeLabel={t('close')}
          confirmLabel={t(confirmation === AUTO_REVIEW ? 'auto.confirm.enable' : 'confirm.enable')}
          acknowledged={acknowledged}
          disabled={locked}
          onAcknowledgedChange={setAcknowledged}
          onCancel={closeConfirmation}
          onConfirm={() => {
            if (!acknowledged || locked || !catalog?.options.some(option => option.value === confirmation)) return
            const id = confirmation
            closeConfirmation()
            submit(id)
          }}
        />
      )}
    </span>
  )
}
