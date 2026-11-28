import { fileExtension, FileTypeIcon, fileSizeText, IconCloseFillRegular, Tooltip } from '@alakai-harness/alakai-client-ui-primitives'
import css from './FileCard.module.css'

/** Localized strings consumed by one pending-file card. */
export interface FileCardLabels {
  /** Card body announcement, e.g. "Pending file {name}". */
  readonly label: string
  /** Remove-button label. */
  readonly remove: string
  /** Status line while the upload is in flight. */
  readonly uploading: string
  /** Status line and retry affordance after a failed upload. */
  readonly failed: string
  /** Retry-button label. */
  readonly retry: string
}

/** Upload display state resolved by the owner. */
export type FileCardState = 'uploading' | 'ready' | 'error'

/**
 * Show a draft file, upload progress, and retry or a non-retryable Host refusal.
 * @param props - file metadata, localized status, refusal, and owner-controlled actions.
 * @returns the card with independent removal and accessible upload progress.
 */
export function FileCard({
  name, bytes, state, progress, refusal, labels, onRemove, onRetry,
}: {
  name: string
  bytes?: number | undefined
  state: FileCardState
  progress?: number
  /** Host refusal that requires removal or replacement instead of repeating the upload. */
  refusal?: string
  labels: FileCardLabels
  onRemove: () => void
  onRetry: () => void
}) {
  const extension = fileExtension(name).toUpperCase().slice(0, 8)
  const meta = state === 'uploading'
    ? labels.uploading
    : state === 'error'
      ? refusal ?? labels.failed
      : [extension, bytes === undefined ? '' : fileSizeText(bytes)].filter(part => part !== '').join(' ')
  const retryable = state === 'error' && refusal === undefined
  const progressValue = progress === undefined ? undefined : Math.min(1, Math.max(0, progress)) * 100
  return (
    <div
      className={`${css.card}${state === 'error' ? ` ${css.failed}` : ''}`}
      title={name}
      aria-busy={state === 'uploading'}
    >
      <span className={css.icon} aria-hidden>
        {state === 'uploading'
          ? <span className={css.spinner} />
          : <FileTypeIcon path={name} />}
      </span>
      {state === 'error' && refusal !== undefined
        ? <Tooltip label={refusal} side="top" portal openOnClick>
          <button type="button" className={`${css.body} ${css.refusal}`} aria-label={refusal} title="">
            <span className={css.name}>{name}</span>
            <span className={`${css.meta} ${css.metaFailed}`}>{meta}</span>
          </button>
        </Tooltip>
        : retryable
        ? (
          <button type="button" className={`${css.body} ${css.retry}`} aria-label={labels.retry} onClick={onRetry}>
            <span className={css.name}>{name}</span>
            <span className={`${css.meta} ${css.metaFailed}`}>{meta}</span>
          </button>
        )
        : (
          <span className={css.body} aria-label={labels.label}>
            <span className={css.name}>{name}</span>
            <span className={css.meta}>{meta}</span>
          </span>
        )}
      <button
        type="button"
        className={state === 'error' ? `${css.remove} ${css.removeFailed}` : css.remove}
        aria-label={labels.remove}
        onClick={onRemove}
      >
        <IconCloseFillRegular size={12} />
      </button>
      {state === 'uploading' && (
        <span className={css.progressTrack} role="progressbar" aria-label={`${labels.uploading} ${name}`}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressValue}>
          <span
            className={css.progressBar}
            style={progressValue === undefined ? undefined : { width: `${String(progressValue)}%` }}
          />
        </span>
      )}
    </div>
  )
}
