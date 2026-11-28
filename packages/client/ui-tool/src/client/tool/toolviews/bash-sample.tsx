/** Shell-specific terminal selection composed with the shared Tool disclosure. */
import { memo, useMemo } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { IconApiOutlineRegular } from '@alakai-harness/alakai-client-ui-primitives'
import type { PropsLocale } from '@alakai-harness/alakai-client-ui-slots'
import type { ToolCallViewProps } from '../../contract/slots.ts'
import {
  isBackgroundShellCall,
  isSettledPersistentShellCall,
  isSpilledShellCall,
  terminalCardModel,
  terminalFailed,
} from '../models/terminal-card-model.ts'
import { toolRowModel } from '../models/tool-call-model.ts'
import { ToolRow } from '../components/ToolRow.tsx'
import { CONVERSATION_NS as NS } from '../../locale.ts'

type BashRowProps = ToolCallViewProps & PropsLocale<'conversation'>
const BASH_ICON = <IconApiOutlineRegular size={14} />

/**
 * Render the recorded shell command and output through the shared Tool row.
 * Preparation shows the streamed description without a disclosure.
 * @param props - Tool call, Session sources, locale, and inspection callback.
 * @returns The shell disclosure with terminal or generic input/output content.
 */
export const BashRow = memo(function BashRow({ toolName, block, sessionId, useSessions, inspect, useDisclosure, t }: BashRowProps) {
  const model = useMemo(() => toolRowModel(toolName, block), [toolName, block])
  const cwd = useSessions(list => list.byId[sessionId]?.cwd)
  const terminal = useMemo(() => terminalCardModel(block, cwd), [block, cwd])
  const state = model.state === 'ok' && terminal !== null && terminalFailed(terminal)
    ? 'error'
    : model.state
  const background = isBackgroundShellCall(block)
  // Persistent settlement and spill previews cannot establish a terminal exit status.
  const genericBody = terminal === null
    && (model.state === 'error' || isSettledPersistentShellCall(block) || isSpilledShellCall(block) || background)
    && (model.bodyRaw !== null || model.output !== null)
  return (
    <ToolRow
      useDisclosure={useDisclosure}
      t={t}
      variant={model.variant}
      toolName={toolName}
      headerData={{ 'data-sample': 'bash', 'data-variant': 'bash', 'data-state': state }}
      icon={BASH_ICON}
      title={t(model.titleKey)}
      summary={state === 'stopped' ? t('bash.stopped') : model.summary}
      bodyRaw={genericBody ? model.bodyRaw : null}
      output={genericBody ? model.output : null}
      errorSummary={model.errorSummary}
      terminal={terminal}
      commandInput={background}
      state={state}
      inspect={inspect}
    />
  )
})

/** Registers the built-in Bash conversation row. */
export const bashToolviewSample = {
  name: 'bash-toolview-sample',
  inject: ['slots'],
  apply(ctx: Context): void {
    ctx.slots.inject('tool.call.toolview', () =>
      ctx.slots.register({ name: 'tool.call.toolview', key: 'bash', locale: NS }, BashRow))
  },
}
