import {
  useEffect, useId, useMemo, useRef, useState,
  type ChangeEvent, type FocusEvent, type KeyboardEvent,
} from 'react'
import clsx from 'clsx'
import {
  Button, IconCheckOutlineRegular, IconChevronDownOutlineRegular, IconChevronLeftOutlineRegular,
  IconChevronRightOutlineRegular, IconChevronUpOutlineRegular, IconCloseOutlineRegular,
  IconEditOutlineRegular, MarkdownText, Tooltip,
} from '@alakai-harness/alakai-client-ui-primitives'
import { planReviewOf, type QuestionAnswer, type QuestionCardSnapshot, type QuestionComposerProps } from './contract/slots.ts'
import type { PendingQuestion } from './contract/slots.ts'
import type { QuestionDraftAnswer, QuestionDraftProgress } from './draft-store.ts'
import { PlanReviewPanel } from './PlanReviewPanel.tsx'
import css from './QuestionComposer.module.css'

/**
 * Displayed feedback: validation feedback is stored as a dictionary KEY and
 * translated at render, so already-shown feedback follows a locale switch;
 * runtime failure messages (finished strings from the wire) pass through
 * verbatim.
 */
type Feedback = { key: 'error.incomplete' | 'error.unanswered' | 'error.unavailable' | 'error.resubmit' | 'error.hide' | 'status.sent' } | { text: string }

/** A removed card can remain mounted until the composer seat updates. */
const REMOVED_CARD: QuestionCardSnapshot = {
  state: 'open', waitState: 'counting', countdown: undefined, channel: 'none', closed: true,
}

/** Long copy the user expanded on one question: the question itself or an option description by index. */
interface ExpandedCopy {
  /** Index of the question the expansions belong to. */
  readonly index: number
  /** Expanded copy of that question: `'question'` or an option index. */
  readonly copies: ReadonlySet<'question' | number>
}

const NOTHING_EXPANDED: ExpandedCopy['copies'] = new Set()

/**
 * Split the conventional recommendation suffix without changing the answer value.
 * @param label - Original option label returned if selected.
 * @returns Display label plus recommendation state.
 */
export function parseRecommendedLabel(label: string): { label: string; recommended: boolean } {
  const suffix = /\s*(?:\((?:recommended|推荐)\)|（(?:recommended|推荐)）)\s*$/i
  return suffix.test(label)
    ? { label: label.replace(suffix, ''), recommended: true }
    : { label, recommended: false }
}

/**
 * Implicit draft selection the user still submits: every marked choice of a
 * multi-select question, or a marked first choice of a single-select question.
 */
function recommendedOptions(question: PendingQuestion['questions'][number]): string[] {
  const labels = (question.options ?? []).map(option => option.label)
  const candidates = question.multiSelect === true ? labels : labels.slice(0, 1)
  return candidates.filter(label => parseRecommendedLabel(label).recommended)
}

/** Accept persisted progress only when it still describes this question batch. */
function isQuestionDraftProgress(value: unknown, questionCount: number): value is QuestionDraftProgress {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const progress = value as Record<string, unknown>
  if (typeof progress.index !== 'number' || !Number.isInteger(progress.index)
    || progress.index < 0 || progress.index >= questionCount
    || !Array.isArray(progress.drafts) || progress.drafts.length !== questionCount
    || (progress.wait !== undefined && progress.wait !== 'editing' && progress.wait !== 'waiting')) return false
  return progress.drafts.every((item: unknown) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return false
    const draft = item as Record<string, unknown>
    return Array.isArray(draft.selected) && draft.selected.every((label: unknown) => typeof label === 'string')
      && typeof draft.custom === 'string' && typeof draft.skipped === 'boolean'
  })
}

/** Return whether a text-field key event belongs to an active IME composition. */
function isComposing(event: KeyboardEvent<HTMLElement>): boolean {
  // keyCode 229 is the legacy IME-composition signal engines emit without isComposing.
  return event.nativeEvent.isComposing || Reflect.get(event.nativeEvent, 'keyCode') === 229
}

/** The free-text answer field shared by both question variants. */
interface AnswerFieldProps {
  /** Visual variant: the custom row's inline column or the optionless question's framed block. */
  variant: 'inline' | 'block'
  /** Current draft text. */
  value: string
  /** Empty-field prompt. */
  placeholder: string
  /** Heading that names the question being answered. */
  questionTitleId: string
  /** Whether a submission in flight has frozen the field. */
  disabled: boolean
  /** Whether this field takes focus on mount. */
  autoFocus?: boolean
  /** Called when the field takes focus. */
  onFocus?: () => void
  /** Called with each edit of the draft. */
  onChange: (event: ChangeEvent<HTMLTextAreaElement>) => void
  /** Called with each key press, before the browser's own handling. */
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void
}

/**
 * Auto-growing free-text answer: a textarea, so a long answer soft-wraps and
 * Shift+Enter breaks a line, over a hidden mirror that owns the height.
 *
 * The mirror renders the draft plus a trailing newline in normal flow and so
 * sizes the grid row (counting rows by '\n' cannot see soft wraps); the
 * textarea shares that one cell and stretches to it, and `rows={1}` keeps the
 * control's own intrinsic height out of the row sizing so the mirror alone
 * decides. Past the mirror's cap the textarea scrolls itself — it is the only
 * scrollport in the stack, there being no second glyph layer to keep aligned.
 * Mirror and textarea MUST share font, line-height, padding and wrapping rules
 * or the two heights diverge.
 *
 * @param props - visual variant, draft text, and the field's event handlers.
 * @returns The mirrored auto-growing field.
 */
function AnswerField(props: AnswerFieldProps) {
  return (
    <div className={clsx(css.field, props.variant === 'inline' ? css.customInline : css.customBlock)}>
      <div aria-hidden className={css.fieldMirror}>{`${props.value}\n`}</div>
      <textarea
        autoFocus={props.autoFocus}
        className={css.fieldInput}
        value={props.value}
        disabled={props.disabled}
        rows={1}
        placeholder={props.placeholder}
        aria-label={props.placeholder}
        aria-describedby={props.questionTitleId}
        onFocus={props.onFocus}
        onChange={props.onChange}
        onKeyDown={props.onKeyDown}
      />
    </div>
  )
}

/**
 * Composer takeover router. Generic-question drafts live in this entry's
 * Session-scoped Slot store, keyed by the pending carrier, so a strict Session
 * entry remount restores the same request without exposing it to another one.
 *
 * One takeover, two presentations: a request that declares a presentation intent this
 * package renders uses that presentation (a plan review is one decision over one
 * plan, not a question set), and every other request takes the generic flow.
 * The routing lives here, at the one entry that owns the composer seat, so
 * neither presentation can claim a request the other is already rendering.
 *
 * @param props - the selector-matched pending question carrier plus the framework standard kit.
 * @returns The question flow, or the intent's own surface, for this request.
 */
export function QuestionComposer(props: QuestionComposerProps) {
  const question = props.matched
  const plan = useMemo(() => planReviewOf(question.questions), [question])
  return plan === undefined || question.review !== undefined
    ? (
      <QuestionFlow
        key={question.review === undefined ? question.key : `review:${question.key}`}
        pending={question}
        t={props.t}
        useStore={props.useStore}
        useQuestionCard={props.useQuestionCard}
        actions={props.actions}
      />
    )
    : <PlanReviewPanel key={question.key} pending={question} review={plan} t={props.t} renderSlot={props.renderSlot} />
}

type QuestionFlowProps =
  { pending: PendingQuestion } & Pick<QuestionComposerProps, 't' | 'useStore' | 'useQuestionCard' | 'actions'>

function QuestionFlow({ pending, t, useStore, useQuestionCard, actions }: QuestionFlowProps) {
  const descriptionIdPrefix = useId()
  const questions = pending.questions
  // A read-only card built from a settled call's transcript: the same panel
  // over the recorded answers, with nothing left to submit.
  const review = pending.review
  const markdownLabels = useMemo(() => ({
    code: { copyLabel: t('copy'), copiedLabel: t('copied'), toolbarLabels: { codeLabel: t('codeBlock.title'), wrapLabel: t('codeBlock.wrap'), unwrapLabel: t('codeBlock.unwrap') } },
    footnotes: t('markdown.footnotes'),
  }), [t])
  const initialDrafts = useMemo<QuestionDraftAnswer[]>(() => {
    // Recorded answers echo the question ids rather than their order.
    const recorded = new Map((review ?? []).map(answer => [answer.id, answer]))
    return questions.map((item) => {
      const answer = recorded.get(item.id)
      const custom = answer?.custom ?? ''
      return {
        selected: answer !== undefined ? [...answer.selected] : review === undefined ? recommendedOptions(item) : [],
        custom,
        // A recorded answer with no selection and no custom text was skipped.
        skipped: answer !== undefined && answer.selected.length === 0 && custom === '',
      }
    })
  }, [questions, review])
  const stored = useStore(state => state.progressByRequest[pending.key])
  const validStored = isQuestionDraftProgress(stored, questions.length) ? stored : undefined
  // A review card can open at the draft's page. Its pager and answers are local to the record.
  const storedProgress = review === undefined ? validStored : undefined
  const [reviewIndex, setReviewIndex] = useState(() => validStored?.index ?? 0)
  const index = review === undefined ? validStored?.index ?? 0 : reviewIndex
  const drafts = storedProgress?.drafts ?? initialDrafts
  const restoredWait = storedProgress?.wait
    ?? (storedProgress?.drafts.some((item, itemIndex) =>
      item.selected.length !== initialDrafts[itemIndex]?.selected.length
      || item.selected.some((label, labelIndex) => label !== initialDrafts[itemIndex]?.selected[labelIndex])
      || item.custom !== '' || item.skipped) === true
      ? 'editing' : undefined)
  const [busy, setBusy] = useState<'answer' | 'cancel' | null>(null)
  const [error, setError] = useState<Feedback | null>(null)
  const panel = useRef<HTMLElement>(null)
  const attemptFocus = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (error === null || busy !== null) return
    const target = attemptFocus.current
    attemptFocus.current = null
    if (target?.isConnected === true && document.activeElement === document.body) target.focus({ preventScroll: true })
  }, [busy, error])
  const card = useQuestionCard(pending.key, snapshot => snapshot ?? REMOVED_CARD)
  const canSubmit = card.channel !== 'none'
  // The answer surface freezes while a submission is in flight, and for good on
  // a review card: its call has already settled.
  const locked = busy !== null || review !== undefined
  // A waterfall submission is only "sent": the gateway drops an outcome that
  // arrives after another Client settled the event, without telling anyone.
  // The draft therefore survives until the projection closes the card, and a
  // card that flips to continued while a submission is in flight re-arms the
  // controls so the same draft can go through the Remote path.
  const sentVia = useRef<'waterfall' | null>(null)
  useEffect(() => {
    if (sentVia.current !== 'waterfall' || card.state !== 'continued') return
    sentVia.current = null
    setBusy(null)
    setError({ key: 'error.resubmit' })
  }, [card.state])
  useEffect(() => {
    if (card.closed && review === undefined) actions.clear(pending.key)
  }, [actions, card.closed, pending.key, review])
  useEffect(() => {
    if (review === undefined) actions.prune(pending.liveKeys())
  }, [actions, pending, review])
  const waitDisposition = useRef<'editing' | 'waiting' | undefined>(restoredWait)
  useEffect(() => {
    if (waitDisposition.current === 'waiting') pending.takeTime()
    if (waitDisposition.current === 'editing') pending.engage()
  }, [pending])
  // The countdown belongs to the carrier, not to this component: the user can
  // close the panel and reopen it from the tool call row, and a timer that died
  // with the mount would leave the tool call waiting past its deadline.
  const countdown = card.countdown
  // Collapsed to the header strip so the conversation above stays readable
  // while the user decides; answer drafts live in the Session store above.
  const [minimized, setMinimized] = useState(false)
  // Navigating to a question grants focus once, so expanding the card later keeps focus on its toggle.
  const focusedQuestions = useRef(new Set<number>())
  const answerSurface = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const focusPage = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (focusPage.current !== index) return
    focusPage.current = undefined
    focusedQuestions.current.add(index)
    heading.current?.focus({ preventScroll: true })
  }, [index])
  const radioButtons = useRef(new Map<number, HTMLButtonElement>())
  // Every navigation write stays in bounds and drafts mirrors questions 1:1.
  // oxlint-disable-next-line typescript/no-non-null-assertion
  const question = questions[index]!
  // oxlint-disable-next-line typescript/no-non-null-assertion
  const draft = drafts[index]!
  const options = question.options ?? []
  const hasOptions = options.length > 0
  const firstRadio = Math.max(0, options.findIndex(option => draft.selected.includes(option.label)))
  // CSS decides which copy is clipped; only the user's expansions are state,
  // and they apply only while their question is the one shown.
  const [expandedCopy, setExpandedCopy] = useState<ExpandedCopy>({ index, copies: NOTHING_EXPANDED })
  const expanded = expandedCopy.index === index ? expandedCopy.copies : NOTHING_EXPANDED

  const questionToggleLabel = t(expanded.has('question') ? 'text.collapse' : 'text.expand')

  const toggleCopy = (copy: 'question' | number): void => {
    const copies = new Set(expanded)
    if (!copies.delete(copy)) copies.add(copy)
    setExpandedCopy({ index, copies })
  }

  const replaceProgress = (nextIndex: number, nextDrafts: QuestionDraftAnswer[], focusHeading = true): void => {
    if (nextIndex !== index) {
      // Another question starts at its top with its long copy collapsed.
      focusPage.current = focusHeading ? nextIndex : undefined
      if (answerSurface.current !== null) answerSurface.current.scrollTop = 0
      setExpandedCopy({ index: nextIndex, copies: NOTHING_EXPANDED })
    }
    if (review !== undefined) {
      setReviewIndex(nextIndex)
      return
    }
    actions.replace(pending.key, {
      index: nextIndex,
      drafts: nextDrafts,
      ...(waitDisposition.current === undefined ? {} : { wait: waitDisposition.current }),
    })
  }

  const takeTime = (): void => {
    waitDisposition.current = 'waiting'
    pending.takeTime()
    replaceProgress(index, drafts)
  }

  const engage = (): void => {
    if (waitDisposition.current !== undefined) return
    waitDisposition.current = 'editing'
    pending.engage()
  }

  const focusAnswerSurface = (event: FocusEvent<HTMLDivElement>): void => {
    if (!event.currentTarget.contains(event.relatedTarget)) pending.holdFocus()
  }

  const blurAnswerSurface = (event: FocusEvent<HTMLDivElement>): void => {
    if (!event.currentTarget.contains(event.relatedTarget)) pending.releaseFocus()
  }

  useEffect(() => {
    const release = (): void => { pending.releaseFocus() }
    const refocus = (): void => {
      if (waitDisposition.current === 'editing') {
        pending.engage()
        return
      }
      if (answerSurface.current?.contains(document.activeElement) === true) pending.holdFocus()
    }
    const visibilityChanged = (): void => { if (document.hidden) release(); else refocus() }
    window.addEventListener('blur', release)
    window.addEventListener('focus', refocus)
    document.addEventListener('visibilitychange', visibilityChanged)
    return () => {
      release()
      window.removeEventListener('blur', release)
      window.removeEventListener('focus', refocus)
      document.removeEventListener('visibilitychange', visibilityChanged)
    }
  }, [pending])

  const beginAttempt = (kind: 'answer' | 'cancel'): void => {
    const activeElement = document.activeElement
    attemptFocus.current = activeElement instanceof HTMLElement && panel.current?.contains(activeElement) === true
      ? activeElement : null
    setBusy(kind)
    setError(null)
  }

  const dismissFlow = (): void => {
    // A tool-call-keyed panel only leaves the seat; nothing is sent and nothing
    // is persisted, and the tool call row brings it back.
    if (pending.dismissal === 'hide') {
      void pending.dismiss().catch(() => { setError({ key: 'error.hide' }) })
      return
    }
    if (!canSubmit) {
      setError({ key: 'error.unavailable' })
      return
    }
    beginAttempt('cancel')
    sentVia.current = 'waterfall'
    void pending.dismiss()
      .catch((cause: unknown) => {
        sentVia.current = null
        setBusy(null)
        setError({ text: cause instanceof Error ? cause.message : String(cause) })
      })
  }

  const updateDraft = (
    update: (current: QuestionDraftAnswer) => QuestionDraftAnswer,
    nextIndex = index,
  ): void => {
    engage()
    const nextDrafts = drafts.map((item, itemIndex) => itemIndex === index ? update(item) : item)
    replaceProgress(nextIndex, nextDrafts)
    setError(null)
  }

  const choose = (label: string, advance: boolean): void => {
    updateDraft((current) => {
      if (question.multiSelect === true) {
        const selected = current.selected.includes(label)
          ? current.selected.filter(item => item !== label)
          : [...current.selected, label]
        return { ...current, selected, skipped: false }
      }
      return { selected: [label], custom: '', skipped: false }
    }, advance && question.multiSelect !== true && index < questions.length - 1 ? index + 1 : index)
  }

  const answered = (item: QuestionDraftAnswer): boolean =>
    item.selected.length > 0 || item.custom.trim() !== ''

  const completed = (item: QuestionDraftAnswer): boolean => answered(item) || item.skipped

  const submitDrafts = (values: QuestionDraftAnswer[]): void => {
    const missing = values.findIndex(item => !completed(item))
    if (missing >= 0) {
      replaceProgress(missing, values)
      setError({ key: 'error.incomplete' })
      return
    }
    if (!canSubmit) {
      setError({ key: 'error.unavailable' })
      return
    }
    const answer: QuestionAnswer = {
      answers: questions.map((item, itemIndex) => {
        const value = values[itemIndex] as QuestionDraftAnswer
        if (value.skipped) return { id: item.id, selected: [] }
        const custom = value.custom.trim()
        return {
          id: item.id,
          selected: custom === '' || item.multiSelect === true ? value.selected : [],
          ...(custom === '' ? {} : { custom }),
        }
      }),
    }
    beginAttempt('answer')
    // The external-store render can lag the carrier as a timed call continues.
    // Read the channel used by answer() in this same event turn.
    const channel = pending.snapshot().channel
    sentVia.current = channel === 'waterfall' ? 'waterfall' : null
    void pending.answer(answer)
      .then(() => {
        if (channel !== 'rpc') return
        sentVia.current = null
        attemptFocus.current = null
        setBusy(null)
        setError(null)
        void pending.dismiss().catch(() => { setError({ key: 'status.sent' }) })
      })
      .catch((cause: unknown) => {
        sentVia.current = null
        setBusy(null)
        setError({ text: cause instanceof Error ? cause.message : String(cause) })
      })
  }

  const continueFlow = (fromCustom = false): void => {
    if (!answered(draft)) {
      setError({ key: 'error.unanswered' })
      return
    }
    if (index < questions.length - 1) {
      const nextHasOptions = (questions[index + 1]?.options?.length ?? 0) > 0
      replaceProgress(index + 1, drafts, !fromCustom || hasOptions !== nextHasOptions)
      setError(null)
      return
    }
    submitDrafts(drafts)
  }

  // Shared by the inline custom field and the optionless one: a multi-select
  // draft retains checked labels, while a single-select custom answer replaces
  // its selection. Enter continues the flow, Shift+Enter breaks a line.
  const draftCustom = (event: ChangeEvent<HTMLTextAreaElement>): void => {
    const value = event.target.value
    updateDraft(current => ({
      ...current,
      selected: question.multiSelect === true ? current.selected : [],
      custom: value,
      skipped: false,
    }))
  }

  const continueFromCustom = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey || isComposing(event)) return
    event.preventDefault()
    continueFlow(true)
  }

  const optionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, optionIndex: number): void => {
    if (isComposing(event)) return
    if (event.key === 'Enter') {
      event.preventDefault()
      submitDrafts(drafts)
      return
    }
    if (question.multiSelect === true) return
    const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight'
    if (!forward && event.key !== 'ArrowUp' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = (optionIndex + (forward ? 1 : -1) + options.length) % options.length
    // The event belongs to a rendered option, so the wrapped index exists.
    // oxlint-disable-next-line typescript/no-non-null-assertion
    choose(options[next]!.label, false)
    radioButtons.current.get(next)?.focus()
  }

  const skipQuestion = (): void => {
    engage()
    const nextDrafts = drafts.map((item, itemIndex) => itemIndex === index
      ? { selected: [], custom: '', skipped: true }
      : item)
    replaceProgress(index < questions.length - 1 ? index + 1 : index, nextDrafts)
    setError(null)
    if (index < questions.length - 1) {
      return
    }
    submitDrafts(nextDrafts)
  }

  const questionTitleId = `question-${pending.key}-${String(index)}`
  const waitingToSend = !canSubmit && busy === null && review === undefined
  const feedback = error !== null
    ? ('key' in error ? t(error.key) : error.text)
    : busy === 'cancel' ? t('status.cancelling') : waitingToSend ? t('status.connecting') : null

  return (
    <div className={css.frame} data-question-key={pending.key}>
      <section
        className={clsx(css.card, minimized && css.cardMinimized)}
        aria-labelledby={questionTitleId}
        ref={panel}
      >
        <header className={css.header}>
          {(question.header !== undefined || minimized) && (
            <div className={css.headingBlock}>
              {question.header !== undefined && <div className={css.eyebrow}>{question.header}</div>}
              {minimized && (
                <h2 className={css.title} id={questionTitleId}>
                  {question.question}
                </h2>
              )}
            </div>
          )}
          <div className={css.headerActions}>
            {countdown !== undefined && card.waitState !== 'waiting' && card.waitState !== 'editing' && card.waitState !== 'continued' && (
              <span className={css.waitStatus}>
                {t(countdown.running ? 'wait.countdown' : 'wait.paused', {
                  seconds: Math.ceil(countdown.remainingMs / 1000),
                })}
              </span>
            )}
            {countdown !== undefined && card.waitState !== 'waiting' && card.waitState !== 'editing' && card.waitState !== 'continued' && (
              <Button variant="outline" className={css.waitButton} disabled={busy !== null} onClick={takeTime}>
                {t('wait.takeTime')}
              </Button>
            )}
            {card.state === 'continued' && <span className={css.waitStatus}>{t('wait.continued')}</span>}
            {/* A held or frozen countdown says so; a request that never carried
                one waits silently, as the blocking question always has. */}
            {countdown !== undefined && (card.waitState === 'waiting' || card.waitState === 'editing') && (
              <span className={css.waitStatus}>{t('wait.held')}</span>
            )}
            {review !== undefined && <span className={css.waitStatus}>{t('review.status')}</span>}
            <div className={css.headerControls}>
              <button
                type="button" className={css.iconButton}
                aria-label={t(minimized ? 'nav.maximize' : 'nav.minimize')}
                title={t(minimized ? 'nav.maximize' : 'nav.minimize')}
                aria-expanded={!minimized}
                disabled={busy !== null}
                onClick={() => { setMinimized(current => !current) }}
              >
                {minimized ? <IconChevronUpOutlineRegular /> : <IconChevronDownOutlineRegular />}
              </button>
              <button
                type="button" className={css.iconButton}
                aria-label={t(pending.dismissal === 'hide' ? 'nav.close' : 'nav.cancel')}
                title={t(pending.dismissal === 'hide' ? 'nav.close' : 'nav.cancel')}
                disabled={busy !== null} onClick={dismissFlow}
              >
                <IconCloseOutlineRegular />
              </button>
            </div>
          </div>
        </header>

        {minimized && feedback !== null && (
          <div className={clsx(css.feedback, css.minimizedFeedback, error !== null && css.feedbackError)} role="status">
            {feedback}
          </div>
        )}

        {!minimized && (
          <>
            <div
              ref={answerSurface}
              className={css.body}
              data-question-scroll
              onFocusCapture={focusAnswerSurface}
              onBlurCapture={blurAnswerSurface}
            >
              <div className={css.questionTitle} data-expanded={expanded.has('question') || undefined}>
                <h2
                  className={clsx(css.title, css.titlePreview)}
                  id={questionTitleId}
                  ref={heading}
                  tabIndex={-1}
                >
                  {question.question}
                </h2>
                <Tooltip label={questionToggleLabel} side="top" portal>
                  <button
                    type="button"
                    className={clsx(css.iconButton, css.copyToggle, css.questionToggle)}
                    aria-label={questionToggleLabel}
                    aria-expanded={expanded.has('question')}
                    aria-controls={questionTitleId}
                    aria-describedby={questionTitleId}
                    onClick={() => { toggleCopy('question') }}
                  >
                    {expanded.has('question') ? <IconChevronUpOutlineRegular /> : <IconChevronDownOutlineRegular />}
                  </button>
                </Tooltip>
              </div>
              {question.detail !== undefined && (
                <div className={css.detail}><MarkdownText text={question.detail} labels={markdownLabels} /></div>
              )}
              <div className={css.options} aria-busy={busy !== null}>
                {hasOptions && (
                  <div
                    className={css.optionGroup}
                    role={question.multiSelect === true ? 'group' : 'radiogroup'}
                    aria-labelledby={questionTitleId}
                  >
                    {options.map((option, optionIndex) => {
                      const selected = draft.selected.includes(option.label)
                      const display = parseRecommendedLabel(option.label)
                      const hasDescription = option.description !== undefined && option.description.trim() !== ''
                      const descriptionExpanded = expanded.has(optionIndex)
                      const descriptionToggleLabel = t(descriptionExpanded ? 'text.collapse' : 'text.expand')
                      const descriptionId = `${descriptionIdPrefix}-question-${String(index)}-option-${String(optionIndex)}-description`
                      return (
                        <div
                          key={`${option.label}-${String(optionIndex)}`}
                          className={clsx(
                            css.optionRow,
                            !locked && css.optionRowInteractive,
                            selected && question.multiSelect !== true && css.optionSelected,
                          )}
                          data-option-row
                          data-expanded={descriptionExpanded || undefined}
                        >
                          <button
                            type="button"
                            className={css.option}
                            role={question.multiSelect === true ? 'checkbox' : 'radio'}
                            aria-checked={selected}
                            aria-label={display.label}
                            aria-describedby={hasDescription ? descriptionId : undefined}
                            tabIndex={question.multiSelect === true || optionIndex === firstRadio ? undefined : -1}
                            disabled={locked}
                            ref={button => {
                              if (button === null) radioButtons.current.delete(optionIndex)
                              else radioButtons.current.set(optionIndex, button)
                            }}
                            onClick={() => { choose(option.label, true) }}
                            onKeyDown={event => { optionKeyDown(event, optionIndex) }}
                          >
                            {question.multiSelect === true
                              ? (
                                <span className={clsx(css.checkbox, selected && css.checkboxChecked)} aria-hidden="true">
                                  {selected && <IconCheckOutlineRegular size={12} />}
                                </span>
                              )
                              : <span className={css.number} aria-hidden="true">
                                {review !== undefined && selected ? <IconCheckOutlineRegular size={12} /> : optionIndex + 1}
                              </span>}
                            <span className={css.optionCopy}>
                              <span className={css.optionLine} data-option-line>
                                <span className={css.optionLabel}>{display.label}</span>
                                {display.recommended && (
                                  <span className={css.badge}>{t('option.recommended')}</span>
                                )}
                              </span>
                              {hasDescription && (
                                <span id={descriptionId} className={css.description} data-option-description>
                                  {option.description}
                                </span>
                              )}
                            </span>
                          </button>
                          {hasDescription && (
                            <Tooltip label={descriptionToggleLabel} side="top" portal>
                              <button
                                type="button"
                                className={clsx(css.iconButton, css.copyToggle, css.descriptionToggle)}
                                aria-label={descriptionToggleLabel}
                                aria-expanded={descriptionExpanded}
                                aria-controls={descriptionId}
                                aria-describedby={descriptionId}
                                onClick={() => { toggleCopy(optionIndex) }}
                              >
                                {descriptionExpanded ? <IconChevronUpOutlineRegular /> : <IconChevronDownOutlineRegular />}
                              </button>
                            </Tooltip>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                {review !== undefined && draft.skipped && (
                  <p className={css.reviewNote}>{t('review.skipped')}</p>
                )}

                {review !== undefined && draft.custom !== '' && <p className={css.reviewAnswer}>{draft.custom}</p>}
                {review === undefined && (hasOptions
                  ? (
                    <div
                      className={clsx(
                        css.customRow,
                        draft.custom !== '' && css.customRowActive,
                        question.multiSelect !== true && draft.selected.length > 0 && css.customRowYielded,
                      )}
                    >
                      {question.multiSelect === true
                        ? (
                          <span
                            className={clsx(css.checkbox, draft.custom !== '' && css.checkboxChecked)}
                            aria-hidden="true"
                          >
                            {draft.custom !== '' && <IconCheckOutlineRegular size={12} />}
                          </span>
                        )
                        : (
                          <span className={css.number} aria-hidden="true">
                            <IconEditOutlineRegular size={12} />
                          </span>
                        )}
                      <AnswerField
                        variant="inline"
                        value={draft.custom}
                        disabled={locked}
                        placeholder={t('custom.placeholder')}
                        questionTitleId={questionTitleId}
                        onChange={draftCustom}
                        onKeyDown={continueFromCustom}
                      />
                    </div>
                  )
                  : (
                    <AnswerField
                      // A missing countdown does not imply an indefinite request:
                      // a timed request can still be awaiting its claim's first frame.
                      autoFocus={canSubmit && countdown === undefined && !locked && !focusedQuestions.current.has(index)
                        && focusPage.current !== index && window.matchMedia?.('(pointer: coarse)').matches !== true}
                      variant="block"
                      value={draft.custom}
                      disabled={locked}
                      placeholder={t('custom.placeholder')}
                      questionTitleId={questionTitleId}
                      onFocus={() => { focusedQuestions.current.add(index) }}
                      onChange={draftCustom}
                      onKeyDown={continueFromCustom}
                    />
                  ))}
              </div>
            </div>

            <footer className={css.footer}>
              <div className={css.pager}>
                <button
                  type="button" className={css.iconButton} aria-label={t('nav.prev')}
                  disabled={index === 0 || busy !== null}
                  onClick={() => { replaceProgress(index - 1, drafts, index === 1); setError(null) }}
                >
                  <IconChevronLeftOutlineRegular />
                </button>
                <span className={css.progress}>{index + 1} / {questions.length}</span>
                <button
                  type="button" className={css.iconButton} aria-label={t('nav.next')}
                  disabled={index === questions.length - 1 || busy !== null}
                  onClick={() => { replaceProgress(index + 1, drafts, index === questions.length - 2); setError(null) }}
                >
                  <IconChevronRightOutlineRegular />
                </button>
              </div>
              <div className={clsx(css.feedback, error !== null && css.feedbackError)} role="status">
                {feedback}
              </div>
              {/* A review card has nothing to send: the pager alone walks the record. */}
              {review === undefined && (
                <div className={css.footerActions}>
                  <Button variant="outline" disabled={busy !== null} onClick={skipQuestion}>
                    {t('action.skip')}
                  </Button>
                  <Button
                    variant="primary"
                    disabled={busy !== null || !answered(draft) || (index === questions.length - 1 && !canSubmit)}
                    onClick={() => { continueFlow() }}
                  >
                    {busy === 'answer'
                      ? t('submitting')
                      : index === questions.length - 1 ? t('submit') : t('action.next')}
                  </Button>
                </div>
              )}
            </footer>
          </>
        )}
      </section>
    </div>
  )
}
