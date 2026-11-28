/**
 * Permission preference row: the default preset for subsequently created
 * sessions. Current-session switches remain on the composer `/permission`
 * control.
 */

import { useEffect, useId, useRef, useState } from 'react'
import type { SnapshotStore } from '@alakai-harness/alakai-client-store'
import type { InjectFace, PropsLocale, PropsRuntime } from '@alakai-harness/alakai-client-ui-slots'
import {
  Button, focusWithoutRing, IconChevronDownOutlineRegular, Menu, RiskConfirmation,
} from '@alakai-harness/alakai-client-ui-primitives'
import type { PermissionSettingsState } from './settings-store.ts'
import type { PermissionSettingsKey } from './locales.ts'
import { displayPermissionPreset, FULL_ACCESS_PRESET, permissionPresetDescription } from './presentation.ts'
import css from './PermissionRow.module.css'

/** Registration-side business face for the host-backed preference. */
export interface PermissionRowInjected {
  hooks: {
    /** Permission settings snapshot bound by the renderer as usePermission. */
    permission: SnapshotStore<PermissionSettingsState>
  }
  /** Load the descriptor when the row first renders. */
  load: () => Promise<void>
  /** Persist one advertised preset. */
  select: (preset: string) => Promise<void>
}

/** Full component props. */
export type PermissionRowProps =
  PropsRuntime<'settings.general.item'>
  & PropsLocale<'settings.permission'>
  & InjectFace<PermissionRowInjected>

/**
 * Render the new-session Permission default selector.
 * @param props - composed slot props.
 * @returns the row, or null when the host does not expose permission settings.
 */
export function PermissionRow({ load, select, usePermission, t }: PermissionRowProps) {
  const state = usePermission(snapshot => snapshot)
  const [open, setOpen] = useState(false)
  const [confirmingFullAccess, setConfirmingFullAccess] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const descriptionId = useId()

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (state.writable && state.status === 'ready'
      && state.options.some(option => option.id === FULL_ACCESS_PRESET)) return
    setOpen(false)
    setAcknowledged(false)
    setConfirmingFullAccess(false)
  }, [state.options, state.status, state.writable])

  if (state.status === 'unavailable') return null
  const selected = state.options.find(option => option.id === state.currentValue)
  const busy = state.status === 'loading' || state.status === 'saving'
  const optionLabel = (option: PermissionSettingsState['options'][number]): string =>
    displayPermissionPreset(option.id, option.label, t)
  const label = selected !== undefined ? optionLabel(selected) : (busy ? t('loading') : t('unavailable'))

  return (
    <>
      <div className={css.row}>
        <div className={css.rowText}>
          <div className={css.title}>{t('title')}</div>
          <div className={css.desc} id={descriptionId}>{t('description')}</div>
          {state.error !== null && <div className={css.error} role="alert">{t('failed')}</div>}
          {!state.writable && !busy && state.status !== 'error' && <div className={css.desc}>{t('locked')}</div>}
        </div>
        <Menu
          open={open}
          onClose={() => { setOpen(false) }}
          items={state.options.map(option => ({
            id: option.id,
            label: (
              <span className={css.option}>
                <span data-permission-title="">{optionLabel(option)}</span>
                <span className={css.desc}>{' '}{permissionPresetDescription(option.id, option.label, option.description, t)}</span>
              </span>
            ),
          }))}
          selectedId={state.currentValue}
          onSelect={(id) => {
            setOpen(false)
            if (busy || !state.writable || state.status !== 'ready'
              || !state.options.some(option => option.id === id) || id === state.currentValue) return
            if (id === FULL_ACCESS_PRESET) {
              const trigger = triggerRef.current
              if (trigger !== null) focusWithoutRing(trigger, { preventScroll: true })
              setAcknowledged(false)
              setConfirmingFullAccess(true)
              return
            }
            void select(id)
          }}
          align="end"
          portal
          autoFocus
          listClassName={css.menu}
          anchor={(
            <Button
              ref={triggerRef}
              variant="outline"
              className={css.selector}
              aria-haspopup="menu"
              aria-expanded={open}
              aria-describedby={descriptionId}
              aria-busy={busy}
              disabled={busy || !state.writable || state.status === 'error' || state.options.length === 0}
              onClick={() => { setOpen(value => !value) }}
            >
              <span className={css.value}>{label}</span>
              <IconChevronDownOutlineRegular className={css.chevron} />
            </Button>
          )}
        />
      </div>
      <RiskConfirmation
        open={confirmingFullAccess}
        title={t('confirm.title')}
        description={t('confirm.description')}
        acknowledgeLabel={t('confirm.acknowledge')}
        cancelLabel={t('confirm.cancel')}
        closeLabel={t('close')}
        confirmLabel={t('confirm.enable')}
        acknowledged={acknowledged}
        disabled={!state.writable || state.status === 'saving'}
        onAcknowledgedChange={setAcknowledged}
        onCancel={() => {
          setAcknowledged(false)
          setConfirmingFullAccess(false)
        }}
        onConfirm={() => {
          if (!acknowledged || !state.writable || state.status !== 'ready'
            || !state.options.some(option => option.id === FULL_ACCESS_PRESET)) return
          setAcknowledged(false)
          setConfirmingFullAccess(false)
          void select(FULL_ACCESS_PRESET)
        }}
      />
    </>
  )
}

declare module '@alakai-harness/alakai-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Permission row copy. */
    'settings.permission': PermissionSettingsKey
  }
}
