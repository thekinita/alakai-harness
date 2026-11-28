/** Management feedback hosted outside the Plugins panel's lifetime. */
import type { ReactNode } from 'react'
import { IconWarningOutlineRegular, Toast } from '@alakai-harness/alakai-client-ui-primitives'
import type { InjectFace, PropsLocale } from '@alakai-harness/alakai-client-ui-slots'
import type { PluginManagerFace } from './manager-store.ts'
import { noticeText } from './presentation.ts'

/** The controller's shared notice source and dismissal action. */
export type PluginManagerToastFace = Pick<PluginManagerFace, 'dismissNotice'> & {
  hooks: Pick<PluginManagerFace['hooks'], 'pluginManager'>
}

/** Render inputs bound from the shared controller and plugin dictionary. */
export type PluginManagerToastProps = InjectFace<PluginManagerToastFace> & PropsLocale<'pluginManager'>

/**
 * Display refresh failures and operation outcomes across main-panel navigation.
 * @param props - shared notice hook, dismissal action, and locale seat.
 * @returns the current management toast, or null when no notice is pending.
 */
export function PluginManagerToast({ usePluginManager, dismissNotice, t }: PluginManagerToastProps): ReactNode {
  const notice = usePluginManager(state => state.notice)
  if (notice === null) return null
  const text = noticeText(notice, t)
  const installed = notice.kind === 'install' && notice.outcome === 'done'
  return (
    <Toast
      key={notice.seq}
      text={text}
      icon={<IconWarningOutlineRegular />}
      {...installed ? { tone: 'success' } : {}}
      holdMs={notice.kind === 'refresh-failed' ? 3_000 : Math.min(8_000, Math.max(3_000, text.length * 80))}
      onDone={dismissNotice}
    />
  )
}
