/**
 * Per-message feedback controls: the Like/Dislike pair inside the assistant
 * message's IconActions row, between copy and branch. Either rating opens the
 * Session's feedback dialog, whose submission records that judgment with its
 * category and text. Clicking the recorded rating retracts it. A recorded rating
 * shows the filled glyph so the signal survives a pointer leaving the row.
 * @module @alakai-harness/alakai-client-ui-message-feedback/client/MessageFeedbackActions
 */

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  Button, IconDislikeFillRegular, IconDislikeOutlineRegular, IconLikeFillRegular, IconLikeOutlineRegular, Tooltip,
} from '@alakai-harness/alakai-client-ui-primitives'
import type { MessageFeedbackRating } from '@alakai-harness/alakai-message-feedback/types'
import type { MessageFeedbackActionProps } from './slots.ts'
import css from './MessageFeedbackActions.module.css'

/**
 * One message's feedback controls, rendered only while the current Peer may
 * record message feedback in this Session.
 * @param props - the owner's message identity, the injected verbs, the
 * shared feedback hook, and the Session access Hook.
 * @returns the rating buttons with any failure notice beside them, or nothing without access.
 */
export function MessageFeedbackActions(props: MessageFeedbackActionProps) {
  return props.useAccess('messageFeedback/put') ? <FeedbackRatingButtons {...props} /> : null
}

function FeedbackRatingButtons({
  messageId, ensure, current, retract, openDialog, useFeedback, t,
}: MessageFeedbackActionProps) {
  const item = useFeedback(view => view.items.get(messageId))
  const loadFailed = useFeedback(view => view.status === 'error')
  const rating = item?.rating
  const [pending, setPending] = useState(false)
  const [engaged, setEngaged] = useState(false)
  const [retractionFailure, setRetractionFailure] = useState<{ code: string; rating: MessageFeedbackRating } | null>(null)
  const likeButton = useRef<HTMLButtonElement>(null)
  const dislikeButton = useRef<HTMLButtonElement>(null)
  const pendingAction = useRef(false)
  // The controls mount for every settled message in the transcript, so the
  // Session's feedback is read once on first hover/focus rather than on mount.
  const seeded = useRef(false)
  const seed = useCallback(() => {
    if (seeded.current) return
    seeded.current = true
    setEngaged(true)
    void ensure()
  }, [ensure])

  const alive = useRef(true)
  useLayoutEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  // A recorded rating retracts on click; either unrecorded rating opens the
  // dialog. A failed read cannot distinguish the two cases.
  const actOnRating = async (
    button: HTMLButtonElement | null,
    nextRating?: MessageFeedbackRating,
    retryRetraction = false,
  ) => {
    if (pendingAction.current) return
    pendingAction.current = true
    seeded.current = true
    setEngaged(true)
    button?.focus({ preventScroll: true })
    setPending(true)
    setRetractionFailure(null)
    try {
      const loaded = await ensure()
      if (!alive.current || !loaded.ok || nextRating === undefined) return
      if (!retryRetraction && current(messageId)?.rating !== nextRating) {
        openDialog(messageId, nextRating)
      } else {
        const result = await retract(messageId, nextRating)
        if (alive.current && !result.ok) setRetractionFailure({ code: result.error.code, rating: nextRating })
      }
    } finally {
      pendingAction.current = false
      if (alive.current) setPending(false)
    }
  }

  const likeLabel = rating === 'positive' ? t('action.likeActive') : t('action.like')
  const dislikeLabel = rating === 'negative' ? t('action.dislikeActive') : t('action.dislike')
  const conflict = retractionFailure?.code === 'version-conflict'
  const failure = retractionFailure !== null
    ? t(conflict ? 'error.conflict' : 'error.retract')
    : loadFailed && engaged ? t('error.load') : null

  return (
    <>
      <Tooltip label={likeLabel} side="bottom">
        <button
          ref={likeButton}
          type="button"
          className={css.action}
          aria-label={likeLabel}
          aria-pressed={rating === 'positive'}
          data-active={rating === 'positive' || undefined}
          aria-disabled={pending}
          onFocus={seed}
          onPointerEnter={event => { if (event.pointerType !== 'touch') seed() }}
          onClick={event => { void actOnRating(event.currentTarget, 'positive') }}
        >
          {rating === 'positive' ? <IconLikeFillRegular /> : <IconLikeOutlineRegular />}
        </button>
      </Tooltip>
      <Tooltip label={dislikeLabel} side="bottom">
        <button
          ref={dislikeButton}
          type="button"
          className={css.action}
          aria-label={dislikeLabel}
          aria-pressed={rating === 'negative'}
          data-active={rating === 'negative' || undefined}
          aria-disabled={pending}
          onFocus={seed}
          onPointerEnter={event => { if (event.pointerType !== 'touch') seed() }}
          onClick={event => { void actOnRating(event.currentTarget, 'negative') }}
        >
          {rating === 'negative' ? <IconDislikeFillRegular /> : <IconDislikeOutlineRegular />}
        </button>
      </Tooltip>
      {failure !== null && (
        <div className={css.notice}>
          <span className={css.failure} role="status">{failure}</span>
          {!conflict && (
            <Button variant="ghost" size="sm" onClick={() => {
              const button = retractionFailure?.rating === 'negative' ? dislikeButton : likeButton
              void actOnRating(button.current, retractionFailure?.rating, retractionFailure !== null)
            }}>
              {t('retry')}
            </Button>
          )}
        </div>
      )}
    </>
  )
}
