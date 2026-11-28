/** Localized cards for `cordis_stop` and `cordis_undefine`. */

import {
  IconInspectOutlineRegular, IconStopFillRegular, IconTrashOutlineRegular, Tooltip,
} from '@alakai-harness/alakai-client-ui-primitives'
import type { PropsLocale } from '@alakai-harness/alakai-client-ui-slots'
import type { ToolCallViewProps } from '@alakai-harness/alakai-client-ui-tool/client'
import { cordisActionCard } from './card-model.ts'
import type { CordisToolState } from './card-model.ts'
import type { CordisKey } from './locales.ts'
import css from './CordisRunRow.module.css'
import { CordisPreparingRow } from './CordisPreparingRow.tsx'

/** Full action-card props composed by the keyed Tool slot. */
export type CordisActionRowProps = ToolCallViewProps & PropsLocale<'cordis'>

const STATE_LABELS = {
  running: 'call.running', ok: 'call.ok', error: 'call.error', stopped: 'call.stopped',
} as const satisfies Record<CordisToolState, CordisKey>

/** Render one Stop or Remove call with Cordis-owned localized copy. */
export function CordisActionRow(props: CordisActionRowProps) {
  if (props.phase === 'preparing') {
    const remove = props.toolName === 'cordis_undefine'
    return <CordisPreparingRow {...props}
      icon={remove ? <IconTrashOutlineRegular size={14} /> : <IconStopFillRegular size={14} />}
      title={props.t(remove ? 'row.removeTitle' : 'row.stopTitle')}
      className={css.card} rowClassName={css.row} titleClassName={css.title} />
  }
  return <StartedCordisActionRow {...props} />
}

function StartedCordisActionRow({ callId, toolName, block, inspect, t }: Exclude<CordisActionRowProps, { phase: 'preparing' }>) {
  const card = cordisActionCard(block)
  const remove = toolName === 'cordis_undefine'
  const summary = card.errorSummary ?? card.pluginId ?? callId

  return (
    <div className={css.card} data-tool={toolName} data-state={card.state}>
      <div className={css.row}>
        <span className={css.icon}>
          {remove ? <IconTrashOutlineRegular size={14} /> : <IconStopFillRegular size={14} />}
        </span>
        <span className={css.title}>{t(remove ? 'row.removeTitle' : 'row.stopTitle')}</span>
        <span className={css.separator} aria-hidden />
        <span className={card.errorSummary === null ? css.summary : css.error}>{summary}</span>
        <span className={css.status}>{t(STATE_LABELS[card.state])}</span>
        {inspect !== undefined && (
          <Tooltip label={t('action.inspect')}>
            <button type="button" className={css.inspect} aria-label={t('action.inspect')} onClick={inspect}>
              <IconInspectOutlineRegular />
            </button>
          </Tooltip>
        )}
      </div>
      {card.output !== null && <pre className={css.output}>{card.output}</pre>}
    </div>
  )
}
