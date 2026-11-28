/** Click-to-record toolbar activity; transcripts remain in the original Session draft. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@alakai-harness/alakai-client-ui-slots'
import type { TokenSpan } from '@alakai-harness/alakai-client-ui-conversation/client'
import type { TranscriptionRequest } from '@alakai-harness/alakai-experimental-api-speech-to-text/types'
import type { SpeechPreparationOptions, SpeechProviderId, SpeechSelection, SpeechSelectionPatch, Transcript } from '@alakai-harness/alakai-experimental-speech-to-text/types'
import type { RemoteResult } from '@alakai-harness/alakai-typert-protocol'
import { audioBase64, type Recording } from './audio.ts'
import { failureText } from './failure-text.ts'
import type { MicrophoneDevice } from './microphone-device.ts'
import type { SpeechReadiness } from './readiness.ts'
import { Waveform } from './Waveform.tsx'
import { VoiceSetupDialog } from './VoiceSetupDialog.tsx'
import { NS } from './locales.ts'
import { Button, IconCloseOutlineRegular, IconStopFillRegular, IconMicrophoneOutlineRegular, observeComposition, StateDot, Tooltip } from '@alakai-harness/alakai-client-ui-primitives'
import css from './VoiceInput.module.css'

/** Host calls injected without exposing a Cordis Context to React. */
export interface VoiceInputActions {
  /** Open the voice bundle details without starting preparation. */
  openSettings: () => void
  /** @returns one microphone operation owned by the plugin lifecycle. */
  createRecording: () => Recording
  /** Remember the browser microphone used by previews and subsequent recordings. */
  selectMicrophone: (device: MicrophoneDevice) => void
  transcribe: (request: TranscriptionRequest, signal: AbortSignal) => Promise<RemoteResult<Transcript>>
  prepare: (providerId: SpeechProviderId, options?: SpeechPreparationOptions) => Promise<void>
  cancelPreparation: (providerId: SpeechProviderId) => Promise<void>
  configure: (patch: SpeechSelectionPatch) => Promise<void>
}

/** Entry-injected Host readiness and microphone operations. */
export interface VoiceInputInjected extends VoiceInputActions {
  hooks: {
    speechReadiness: HostObservable<SpeechReadiness>
    microphoneDevice: HostObservable<MicrophoneDevice>
    /** Whether the Plugins page navigation service is present; the setup dialog offers the details only while it is. */
    pluginNavigation: HostObservable<boolean>
  }
}

/** Composer-owned expansion and draft actions; preferences stay in plugin settings. */
export type VoiceInputProps = Pick<PropsRuntime<'conversation.input.activity'>, 'sessionId' | 'inputActions' | 'locked' | 'onActiveChange'>
  & PropsLocale<typeof NS> & InjectFace<VoiceInputInjected>

type Phase = 'idle' | 'requesting' | 'recording' | 'transcribing' | 'feedback'
interface ActiveRecording {
  readonly capture: Recording
  readonly abort: AbortController
  readonly span: TokenSpan
  readonly selection: SpeechSelection
  readonly maxDurationSeconds: number
  readonly maxAudioBytes: number
  phase: 'requesting' | 'recording' | 'transcribing'
  timer?: ReturnType<typeof setTimeout> | undefined
}

async function disposeRecording(capture: Recording): Promise<void> {
  try { await capture.dispose() } catch (_error) {
    // Tracks stop before AudioContext.close(); a close failure must not hide the recording result.
  }
}

/** Render a compact microphone or an expanded capture, transcription, or retry row. */
export function VoiceInput({ sessionId, inputActions, locked, onActiveChange,
  createRecording, transcribe, openSettings, useSpeechReadiness, usePluginNavigation, t }: VoiceInputProps) {
  const readiness = useSpeechReadiness(value => value), catalog = readiness.catalog
  const navigable = usePluginNavigation(present => present)
  const provider = catalog?.providers.find(item => item.id === catalog.selection.providerId)
  const usable = readiness.connected && (provider?.preparation.phase === 'ready' || provider?.preparation.phase === 'standby'
    || provider?.preparation.phase === 'waking')
  const [phase, setPhase] = useState<Phase>('idle'), [message, setMessage] = useState(''), [pending, setPending] = useState('')
  const [setupOpen, setSetupOpen] = useState(false)
  useEffect(() => { if (usable) setSetupOpen(false) }, [usable])
  const current = useRef<ActiveRecording>(), generation = useRef(0)
  const leadingButton = useRef<HTMLButtonElement>(null), captureRow = useRef<HTMLDivElement>(null)
  const expanded = phase !== 'idle'
  useLayoutEffect(() => { onActiveChange(expanded); return () => { onActiveChange(false) } }, [expanded, onActiveChange])

  const cancel = (): void => {
    generation.current++
    const active = current.current
    current.current = undefined
    if (active) { clearTimeout(active.timer); active.abort.abort(); void disposeRecording(active.capture) }
    setPending(''); setMessage(''); setPhase('idle'); setSetupOpen(false)
  }
  useEffect(() => {
    setPending(''); setMessage(''); setPhase('idle'); setSetupOpen(false)
    const blur = (): void => { if (current.current?.phase === 'recording') cancel() }
    const visibility = (): void => {
      if (document.hidden && current.current && current.current.phase !== 'transcribing') cancel()
    }
    window.addEventListener('blur', blur); document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('blur', blur); document.removeEventListener('visibilitychange', visibility)
      generation.current++
      const active = current.current
      current.current = undefined
      if (active) { clearTimeout(active.timer); active.abort.abort(); void disposeRecording(active.capture) }
    }
  }, [sessionId])
  useEffect(() => {
    if (!expanded) return
    const composition = observeComposition(document)
    const escape = (event: KeyboardEvent): void => {
      if (composition.guards(event) || event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      if (captureRow.current?.contains(document.activeElement)) leadingButton.current?.focus()
      cancel()
    }
    document.addEventListener('keydown', escape)
    return () => {
      composition.dispose()
      document.removeEventListener('keydown', escape)
    }
  }, [expanded])

  const preserveActionFocus = (): void => {
    if (captureRow.current?.contains(document.activeElement)) leadingButton.current?.focus()
  }

  const feedback = (text: string): void => { preserveActionFocus(); setMessage(text); setPhase('feedback') }
  const finish = async (): Promise<void> => {
    const active = current.current
    if (!active || active.phase !== 'recording') return
    preserveActionFocus()
    active.phase = 'transcribing'
    const run = generation.current
    clearTimeout(active.timer); setPhase('transcribing')
    try {
      const audio = await active.capture.stop(active.maxDurationSeconds)
      if (run !== generation.current) return
      if (audio.byteLength > active.maxAudioBytes) { feedback(t('tooLarge')); return }
      const result = await transcribe({ audioBase64: audioBase64(audio), ...active.selection }, active.abort.signal)
      if (run !== generation.current) return
      if (!result.ok) { feedback(t('failed', { message: result.error.message })); return }
      if (result.value.text === '') { feedback(t('empty')); return }
      if (!inputActions.insertText(result.value.text, active.span)) { setPending(result.value.text); feedback(t('conflict')); return }
      setPhase('idle')
    } catch (failure) {
      await disposeRecording(active.capture)
      if (run === generation.current) feedback(failureText(failure, t))
    } finally { if (run === generation.current) current.current = undefined }
  }
  const start = async (): Promise<void> => {
    if (!catalog || !usable || locked || current.current) return
    preserveActionFocus()
    const run = ++generation.current
    const active: ActiveRecording = { capture: createRecording(), abort: new AbortController(),
      span: inputActions.captureInsertion(), selection: catalog.selection,
      maxDurationSeconds: catalog.maxDurationSeconds, maxAudioBytes: catalog.maxAudioBytes, phase: 'requesting' }
    current.current = active
    setMessage(''); setPending(''); setPhase('requesting')
    try {
      await active.capture.start((failure) => {
        if (run !== generation.current || current.current !== active || active.phase === 'transcribing') return
        current.current = undefined
        clearTimeout(active.timer); active.abort.abort()
        feedback(failureText(failure, t))
      })
      if (run !== generation.current || current.current !== active) return
      active.phase = 'recording'
      setPhase('recording')
      active.timer = setTimeout(() => { void finish() }, active.maxDurationSeconds * 1000)
    } catch (failure) {
      await disposeRecording(active.capture)
      if (run === generation.current) { current.current = undefined; feedback(failureText(failure, t)) }
    }
  }
  const leadingLabel = t(expanded ? pending ? 'discard' : 'cancel' : usable ? 'start' : 'setupPrompt.trigger')
  return <div ref={captureRow} className={expanded ? css.captureRow : css.triggerAnchor}
    data-voice-activity={expanded ? phase : undefined}>
    <Tooltip label={expanded ? leadingLabel : t('dictate')} disabled={!expanded && !usable} side="top" portal>
      <span className={css.triggerAnchor}><Button ref={leadingButton} className={expanded ? css.activityButton : css.trigger} size="sm"
        disabled={!expanded && locked} aria-label={leadingLabel}
        aria-haspopup={!expanded && !usable ? 'dialog' : undefined}
        onMouseDown={(event) => { if (!expanded) event.preventDefault() }}
        onClick={() => { if (expanded) cancel(); else if (usable) void start(); else setSetupOpen(true) }}>
        {expanded ? <IconCloseOutlineRegular size={16} /> : <IconMicrophoneOutlineRegular size={18} />}
      </Button></span>
    </Tooltip>
    {expanded && (phase === 'recording' ? <Waveform recording={current.current?.capture} label={t('recording')} />
      : <div className={css.activityBody}>
        <span className={css.activityMessage} role="status" aria-atomic="true">
          {(phase === 'requesting' || phase === 'transcribing') && <StateDot state="ongoing" />}
          {phase === 'feedback' ? message : t(phase === 'requesting' ? 'requesting'
            : provider?.preparation.phase === 'waking' ? 'wakingShort' : 'transcribingShort')}
        </span>
        {pending && <div className={css.transcript} role="region" aria-label={t('transcriptPreview')} tabIndex={0}>{pending}</div>}
      </div>)}
    {phase === 'recording' && <Tooltip label={t('stop')} side="top" portal>
      <Button type="button" className={css.activityButton} variant="toolbar" size="sm" aria-label={t('stop')}
        onClick={() => { void finish() }}><IconStopFillRegular size={16} /></Button>
    </Tooltip>}
    {phase === 'feedback' && (pending
      ? <Button className={css.inlineAction} variant="outline" size="sm" type="button" onClick={() => {
        if (inputActions.insertText(pending, inputActions.captureInsertion())) {
          preserveActionFocus(); setPending(''); setPhase('idle')
        }
      }}>{t('insert')}</Button>
      : <Tooltip label={t('retryRecording')} side="top" portal>
        <Button className={css.activityButton} size="sm" type="button" aria-label={t('retryRecording')} disabled={!usable || locked}
          onClick={() => { void start() }}><IconMicrophoneOutlineRegular size={18} /></Button>
      </Tooltip>)}
    <VoiceSetupDialog open={setupOpen && !usable}
      needsInstallation={readiness.connected && provider?.location === 'host-local' && provider.preparation.phase === 'unprepared'}
      onDismiss={() => { setSetupOpen(false) }}
      onOpenDetails={navigable ? () => { setSetupOpen(false); openSettings() } : undefined} t={t} />
  </div>
}
