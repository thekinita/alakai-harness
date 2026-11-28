// @vitest-environment jsdom
import { contextMenuHook } from '@alakai-harness/alakai-client-test-runtime'
import type { GlobalStandardProps } from '@alakai-harness/alakai-client-ui-slots'
import { useSyncExternalStore } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { allowAllAccess } from '@alakai-harness/alakai-client-test-runtime'
import { ToolCallId } from '@alakai-harness/alakai-llm'
import type { SessionId } from '@alakai-harness/alakai-session/types'
import type { AskUserQuestionAnswerItem } from '@alakai-harness/alakai-user-questions/types'
import { createWaterfallRequest, PendingQuestion, type QuestionCardSnapshot, type QuestionComposerProps } from '../src/client/contract/slots.ts'
import { createQuestionDraftStore } from '../src/client/draft-store.ts'
import { QuestionComposer as Composer, parseRecommendedLabel } from '../src/client/QuestionComposer.tsx'
import { en, ru } from '../src/client/locales.ts'
import { en as commonEn } from '@alakai-harness/alakai-client-locale/src/locales/en.ts'
import { ru as commonRu } from '@alakai-harness/alakai-client-locale/src/locales/ru.ts'

// Every session-scope fixture carries the resource hook the resources plugin merges into GlobalStandardProps.
const useResource = (() => ({ status: 'none' as const, value: undefined, failure: undefined, reload: () => {} })) as GlobalStandardProps['useResource']
const usePanelInfo: GlobalStandardProps['usePanelInfo'] = selector => selector({ activePanelId: null })

afterEach(cleanup)


const SID = 's1' as SessionId

const seatOver = (dict: Record<string, string>, common: Record<string, string>): QuestionComposerProps['t'] =>
  (key, params) => {
    const template = dict[key] ?? common[key] ?? key
    return params === undefined
      ? template
      : template.replace(/\{(\w+)\}/g, (match, name: string) =>
        name in params ? String(params[name]) : match)
  }

type SessionState = Parameters<Parameters<QuestionComposerProps['useSession']>[0]>[0]
type ConversationState = Parameters<Parameters<QuestionComposerProps['useConversation']>[0]>[0]
type ChatState = Parameters<Parameters<QuestionComposerProps['useChat']>[0]>[0]
type TrajectoryState = Parameters<Parameters<QuestionComposerProps['useTrajectory']>[0]>[0]
type InputState = Parameters<Parameters<QuestionComposerProps['useInput']>[0]>[0]
type AttentionState = Parameters<Parameters<QuestionComposerProps['useSessionStatus']>[0]>[0]

const sessionState: SessionState = {
  sessionId: SID,
  pendingSubmissions: [],
  running: false,
  subagent: null,
  removed: false,
  openState: 'open',
  openError: null,
  hasMore: false,
  loadingOlder: false,
  promptError: null,
  blank: false,
  lastAgentError: null,
  promptAttempted: false,
  awaitingFirstTurn: false,
}
const sessionList = {
  ids: [SID],
  byId: { [SID]: { id: SID, displayTitle: 'Session', running: false, retainedBy: {}, blank: false, updatedAt: 0 } },
  phase: 'ready' as const,
  projectionsBySession: {},
}
const attentionState: AttentionState = new Map()
const workspaceState = {
  items: [],
  archivedSessionIds: [],
  pinnedSessionIds: [],
  state: 'idle' as const,
  phase: 'ready' as const,
  error: null,
}
const conversationState: ConversationState = {
  views: { get: () => undefined, grouped: () => undefined },
  activeTargets: new Set(),
}
const emptyKeys: readonly string[] = []
const emptyNodeSource = { getSnapshot: () => undefined, subscribe: () => () => {} }
const chatState: ChatState = {
  order: emptyKeys,
  nodes: {
    get: () => undefined,
    source: () => emptyNodeSource,
    bottomSource: () => ({ getSnapshot: () => false, subscribe: () => () => {} }),
    turnDataSource: () => { throw new Error('unused') },
    processSource: () => emptyNodeSource,
    values: () => [],
  },
  locations: { getTurn: () => emptyKeys, getStep: () => emptyKeys },
  navigation: { items: () => [] },
  timeline: { turnOrder: [], turns: new Map() },
  legacy: {
    nodes: [],
    turnTimings: new Map(),
    turnEnds: new Map(),
    partial: null,
    runningCalls: [],
  },
}
const trajectoryState: TrajectoryState = {
  eventNodes: [],
  eventLocations: new Map(),
  requests: [],
  callSchemas: new Map(),
  partial: null,
  runningCalls: [],
}
const inputState: InputState = {
  draft: '',
  attachmentIds: [],
  draftRev: 0,
  phase: 'plain',
  occurrences: [],
  queue: [],
}

/** Framework standard-kit stubs: the composer consumes the locale and draft-store seats;
 *  the composed props type mandates delivery of the rest (framework hooks are
 *  plain stubs per the client testing discipline). */
const kitBase: Omit<QuestionComposerProps, 'matched' | 'useStore' | 'useQuestionCard' | 'actions'> = {
  renderSlot: () => null,
  SessionProvider: ({ children }) => children,
  session: undefined,
  sessionId: SID,
  pendingInteraction: undefined,
  useSession: selector => selector(sessionState),
  useSessions: selector => selector(sessionList),
  usePanelInfo,
  useContextMenu: contextMenuHook(),
  useResource,
  useSessionStatus: selector => selector(attentionState),
  useSessionRetainInfo: () => undefined,
  useWorkspaces: selector => selector(workspaceState),
  ...allowAllAccess,
  useConversation: selector => selector(conversationState),
  useChat: selector => selector(chatState),
  useTrajectory: selector => selector(trajectoryState),
  useProjection: (() => undefined),
  useInput: selector => selector(inputState),
  inputActions: {
    insertQuote: () => false,
    captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }),
    insertText: () => false,
    setDraft: () => { throw new Error('unused') },
    persistDraft: () => { throw new Error('unused') },
    addAttachments: () => { throw new Error('unused') },
    removeAttachment: () => { throw new Error('unused') },
    pruneAttachments: () => { throw new Error('unused') },
    submit: () => { throw new Error('unused') },
  },
  // The seat's key domain is question ∪ common.
  t: seatOver(ru, commonRu),
}

let kit: Omit<QuestionComposerProps, 'matched' | 'useQuestionCard'>
let draftInstance: ReturnType<ReturnType<typeof createQuestionDraftStore>['create']>

function QuestionComposer(props: Omit<QuestionComposerProps, 'useQuestionCard'>) {
  const source = props.matched
  const useQuestionCard = ((_key: string, selector?: (value: QuestionCardSnapshot | undefined) => unknown) => {
    const value = useSyncExternalStore(source.subscribe, source.getSnapshot)
    return selector === undefined ? value : selector(value)
  }) as QuestionComposerProps['useQuestionCard']
  return <Composer {...props} useQuestionCard={useQuestionCard} />
}

beforeEach(() => {
  localStorage.clear()
  const instance = createQuestionDraftStore().create(SID)
  draftInstance = instance
  const useStore: QuestionComposerProps['useStore'] = selector => useSyncExternalStore(
    listener => instance.subscribe(listener),
    () => selector(instance.getSnapshot()),
    () => selector(instance.getSnapshot()),
  )
  kit = { ...kitBase, useStore, actions: instance.actions }
})

const QUESTIONS: PendingQuestion['questions'] = [
  {
    id: 'profile', header: 'Предпочтения', question: 'Выберите тип кандидата',
    detail: 'Выберите по приоритету текущей вакансии.',
    options: [
      { label: 'Инженер-практик (Recommended)', description: 'Приоритет инженерной поставки.' },
      { label: 'Исследовательский потенциал', description: 'Приоритет исследовательских способностей.' },
    ],
  },
  {
    id: 'detail', question: 'Дополните требования',
  },
  {
    id: 'signals', question: 'Выберите важные сигналы (можно несколько)', multiSelect: true,
    options: [{ label: 'Системный дизайн' }, { label: 'Качество кода' }, { label: 'Продуктовое мышление' }],
  },
]

/** Pending waterfall fixture with observable Client response methods. */
function wait(questions: PendingQuestion['questions'] = QUESTIONS, deadline?: number) {
  const carrier = new PendingQuestion(SID, questions)
  const request = createWaterfallRequest(deadline, undefined, (channel) => { carrier.detachWaterfall(channel) })
  carrier.attachWaterfall(request.channel)
  const answer = vi.spyOn(carrier, 'answer')
  const dismiss = vi.spyOn(carrier, 'dismiss')
  void request.result.catch(() => {})
  return { carrier, answer, dismiss }
}

const answerBatch = (answers: object[]) => ({ answers })

describe('QuestionComposer', () => {
  it('moves focus and the draft selection with radio keys without advancing or sending', () => {
    const { carrier, answer } = wait()
    render(<QuestionComposer matched={carrier} {...kit} />)

    const first = screen.getByRole('radio', { name: 'Инженер-практик' })
    const second = screen.getByRole('radio', { name: 'Исследовательский потенциал' })
    expect(screen.getByRole('radiogroup', { name: 'Выберите тип кандидата' })).toBeTruthy()
    expect(first.tabIndex).toBe(0)
    expect(second.tabIndex).toBe(-1)
    act(() => { first.focus() })

    fireEvent.keyDown(first, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(second)
    expect(second.getAttribute('aria-checked')).toBe('true')
    expect(second.tabIndex).toBe(0)
    expect(screen.getByText('1 / 3')).toBeTruthy()
    fireEvent.keyDown(second, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(first)
    expect(first.getAttribute('aria-checked')).toBe('true')
    expect(answer).not.toHaveBeenCalled()

    fireEvent.click(first)
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Дополните требования' }))
  })

  it('keeps the touch keyboard closed when a text question appears', () => {
    const { carrier } = wait([{ id: 'detail', question: 'Дополните требования' }])
    const matchMedia = vi.fn().mockReturnValue({ matches: true })
    vi.stubGlobal('matchMedia', matchMedia)
    try {
      render(<QuestionComposer matched={carrier} {...kit} />)
      expect(matchMedia).toHaveBeenCalledWith('(pointer: coarse)')
      expect(document.activeElement).not.toBe(screen.getByRole('textbox'))
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a blocking request shows no wait status before or after the first edit, exactly as before timed questions', () => {
    // The blocking card never carried a countdown, so there is nothing for a
    // held or frozen label to describe; the header keeps only the question and its two controls.
    const { carrier } = wait()
    const view = render(<QuestionComposer matched={carrier} {...kit} />)
    const status = () => view.container.querySelector('[class*="waitStatus"]')

    expect(status()).toBeNull()
    expect(screen.queryByText('Жду, пока ты ответишь')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: /Инженер-практик/ }))
    expect(carrier.snapshot()).toMatchObject({ waitState: 'editing', countdown: undefined })
    expect(status()).toBeNull()
    expect(screen.queryByText('Жду, пока ты ответишь')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Найдите время' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Отклонить все вопросы' })).toBeTruthy()
  })

  it('keeps a recommended default selected without pausing a timed wait', () => {
    const { carrier } = wait(QUESTIONS, Date.now() + 30_000)
    try {
      const view = render(<QuestionComposer matched={carrier} {...kit} />)
      expect(screen.getByRole('radio', { name: /Инженер-практик/ }).getAttribute('aria-checked')).toBe('true')
      expect(carrier.snapshot().countdown?.running).toBe(true)

      fireEvent.click(screen.getByLabelText('Следующий вопрос'))
      view.unmount()
      render(<QuestionComposer matched={carrier} {...kit} />)
      expect(carrier.snapshot().countdown?.running).toBe(true)
      expect(screen.getByText('2 / 3')).toBeTruthy()
    } finally {
      carrier.timeout()
    }
  })

  it('starts every recommended choice of a multi-select question selected', () => {
    const { carrier, answer } = wait([{
      id: 'checks', question: 'Which checks?', multiSelect: true,
      options: [{ label: 'Unit (Recommended)' }, { label: 'Lint' }, { label: 'Типы（推荐）' }],
    }])
    render(<QuestionComposer matched={carrier} {...kit} />)
    expect(screen.getByRole('checkbox', { name: 'Unit' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('checkbox', { name: 'Lint' }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByRole('checkbox', { name: 'Типы' }).getAttribute('aria-checked')).toBe('true')

    fireEvent.keyDown(screen.getByRole('checkbox', { name: 'Lint' }), { key: 'Enter' })
    expect(answer).toHaveBeenCalledWith(answerBatch([
      { id: 'checks', selected: ['Unit (Recommended)', 'Типы（推荐）'] },
    ]))
  })

  it('keeps several recommended multi-select defaults without pausing a timed wait', () => {
    const { carrier } = wait([
      {
        id: 'checks', question: 'Which checks?', multiSelect: true,
        options: [{ label: 'Unit (Recommended)' }, { label: 'Lint' }, { label: 'Типы (Recommended)' }],
      },
      { id: 'note', question: 'Anything else?' },
    ], Date.now() + 30_000)
    try {
      const view = render(<QuestionComposer matched={carrier} {...kit} />)
      fireEvent.click(screen.getByLabelText('Следующий вопрос'))
      view.unmount()
      render(<QuestionComposer matched={carrier} {...kit} />)
      expect(carrier.snapshot().countdown?.running).toBe(true)
      fireEvent.click(screen.getByLabelText('Предыдущий вопрос'))
      expect(screen.getByRole('checkbox', { name: 'Unit' }).getAttribute('aria-checked')).toBe('true')
      expect(screen.getByRole('checkbox', { name: 'Типы' }).getAttribute('aria-checked')).toBe('true')
    } finally {
      carrier.timeout()
    }
  })

  it('starts only a recommended first choice of a single-select question selected', () => {
    const { carrier } = wait([
      { id: 'first', question: 'First?', options: [{ label: 'A (Recommended)' }, { label: 'B (Recommended)' }] },
      { id: 'later', question: 'Later?', options: [{ label: 'C' }, { label: 'D (Recommended)' }] },
    ])
    render(<QuestionComposer matched={carrier} {...kit} />)
    expect(screen.getByRole('radio', { name: 'A' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('radio', { name: 'B' }).getAttribute('aria-checked')).toBe('false')

    fireEvent.click(screen.getByLabelText('Следующий вопрос'))
    expect(screen.getByRole('radio', { name: 'C' }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByRole('radio', { name: 'D' }).getAttribute('aria-checked')).toBe('false')
  })

  it('treats Enter on an unselected option as submit, without selecting it', () => {
    const { carrier, answer } = wait([{
      id: 'mode', question: 'Which mode?', options: [{ label: 'Alpha' }, { label: 'Beta' }],
    }])
    render(<QuestionComposer matched={carrier} {...kit} />)
    const option = screen.getByRole('radio', { name: 'Alpha' })
    expect(fireEvent.keyDown(option, { key: 'Enter' })).toBe(false)
    expect(option.getAttribute('aria-checked')).toBe('false')
    expect(screen.getByRole('status').textContent).toBe('Пожалуйста, сначала ответьте на этот вопрос.')
    expect(answer).not.toHaveBeenCalled()
  })

  it('collects single, custom, and multi-select answers before one batch submit', () => {
    const { carrier, answer } = wait()
    render(<QuestionComposer matched={carrier} {...kit} />)

    expect(screen.getByText('Предпочтения')).toBeTruthy()
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect(screen.getByText('Рекомендуется')).toBeTruthy()
    expect(screen.getByText('Инженер-практик')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Инженер-практик/ }).getAttribute('aria-checked')).toBe('true')
    const detail = screen.getByText('Выберите по приоритету текущей вакансии.')
    const scrollRegion = detail.closest('[data-question-scroll]')
    expect(scrollRegion).toBeTruthy()
    expect(scrollRegion?.contains(screen.getByRole('heading', { name: 'Выберите тип кандидата' }))).toBe(true)
    expect(scrollRegion?.contains(screen.getByRole('radio', { name: /Инженер-практик/ }))).toBe(true)
    expect(scrollRegion?.contains(screen.getByText('Далее').closest('button'))).toBe(false)
    fireEvent.click(screen.getByRole('radio', { name: /Инженер-практик/ }))

    expect(screen.getByText('2 / 3')).toBeTruthy()
    // detail is per-question: the second question carries none.
    expect(screen.queryByText('Выберите по приоритету текущей вакансии.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Заполнить ответ' })).toBeNull()
    const custom = screen.getByPlaceholderText('Введите ответ')
    fireEvent.change(custom, { target: { value: 'Уметь самостоятельно разбирать проблемы в проде' } })
    fireEvent.keyDown(custom, { key: 'Enter' })

    expect(screen.getByText('3 / 3')).toBeTruthy()
    // The model's question text renders verbatim — no marker filtering.
    expect(screen.getByText('Выберите важные сигналы (можно несколько)')).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Системный дизайн' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Системный дизайн' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Системный дизайн' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Качество кода' }))
    const multiCustom = screen.getByPlaceholderText('Введите ответ')
    fireEvent.change(multiCustom, { target: { value: 'Коммуникация' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Продуктовое мышление' }))
    expect(screen.getByRole('checkbox', { name: 'Системный дизайн' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('checkbox', { name: 'Качество кода' }).getAttribute('aria-checked')).toBe('true')
    expect((multiCustom as HTMLInputElement).value).toBe('Коммуникация')
    fireEvent.keyDown(multiCustom, { key: 'Enter' })

    // The domain face encoded the whole batch into one carrier envelope.
    expect(answer).toHaveBeenCalledWith(answerBatch([
      { id: 'profile', selected: ['Инженер-практик (Recommended)'] },
      { id: 'detail', selected: [], custom: 'Уметь самостоятельно разбирать проблемы в проде' },
      { id: 'signals', selected: ['Системный дизайн', 'Качество кода', 'Продуктовое мышление'], custom: 'Коммуникация' },
    ]))
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Отправка…' }).disabled).toBe(true)
  })

  it('expands long copy in place without choosing an option', () => {
    const description = 'Remove the experimental client from every shipped template and require an explicit profile install.'
    const { carrier } = wait([{
      id: 'release', question: 'How should the release graph change?',
      options: [
        { label: 'Explicit install', description },
        { label: 'Optional bundle' },
        { label: 'Empty description', description: '' },
        { label: 'Whitespace description', description: '   ' },
      ],
    }])
    render(<QuestionComposer matched={carrier} {...kit} />)

    // CSS shows each toggle only while its copy overflows; every candidate is rendered.
    const heading = screen.getByRole('heading', { name: 'How should the release graph change?' })
    const [questionToggle, descriptionToggle, ...rest] = screen.getAllByRole('button', { name: 'Развернуть' })
    expect(rest).toHaveLength(0)
    if (questionToggle === undefined || descriptionToggle === undefined) throw new Error('Both copy toggles must render')
    expect(questionToggle.getAttribute('aria-describedby')).toBe(heading.id)
    expect(questionToggle.getAttribute('aria-controls')).toBe(heading.id)
    const option = screen.getByRole('radio', { name: 'Explicit install' })
    const text = screen.getByText(description)
    expect(option.getAttribute('aria-describedby')).toBe(text.id)
    expect(descriptionToggle.getAttribute('aria-controls')).toBe(text.id)
    expect(descriptionToggle.getAttribute('aria-describedby')).toBe(text.id)
    expect(descriptionToggle.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(descriptionToggle)
    expect(descriptionToggle.getAttribute('aria-expanded')).toBe('true')
    expect(descriptionToggle.getAttribute('aria-label')).toBe('Свернуть')
    expect(text.closest('[data-option-row]')?.hasAttribute('data-expanded')).toBe(true)
    expect(screen.getByText(description)).toBe(text)
    expect(option.getAttribute('aria-checked')).toBe('false')
    expect(questionToggle.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(questionToggle)
    expect(questionToggle.getAttribute('aria-expanded')).toBe('true')
    expect(questionToggle.getAttribute('aria-label')).toBe('Свернуть')
    expect(heading.parentElement?.hasAttribute('data-expanded')).toBe(true)
    fireEvent.click(questionToggle)
    fireEvent.click(descriptionToggle)
    expect(heading.parentElement?.hasAttribute('data-expanded')).toBe(false)
    expect(text.closest('[data-option-row]')?.hasAttribute('data-expanded')).toBe(false)
    expect(screen.getAllByRole('button', { name: 'Развернуть' })).toEqual([questionToggle, descriptionToggle])
  })

  it('resets scrolling and expanded copy when the question changes', () => {
    const firstDescription = 'First question detail that was expanded.'
    const secondDescription = 'Second question detail starts collapsed.'
    const { carrier } = wait([
      {
        id: 'first', question: 'First question?',
        options: [{ label: 'Continue', description: firstDescription }],
      },
      {
        id: 'second', question: 'Second question?',
        options: [{ label: 'Continue', description: secondDescription }],
      },
    ])
    render(<QuestionComposer matched={carrier} {...kit} />)

    expect(screen.getByRole('region', { name: 'First question?' })).toBeTruthy()
    const firstScroll = screen.getByText('First question?').closest('[data-question-scroll]') as HTMLElement
    firstScroll.scrollTop = 80
    for (const toggle of screen.getAllByRole('button', { name: 'Развернуть' })) fireEvent.click(toggle)
    expect(screen.getAllByRole('button', { name: 'Свернуть' }).map(toggle => toggle.getAttribute('aria-expanded'))).toEqual(['true', 'true'])
    fireEvent.click(screen.getByRole('radio', { name: 'Continue' }))

    const secondScroll = screen.getByText('Second question?').closest('[data-question-scroll]') as HTMLElement
    expect(screen.queryByRole('region', { name: 'First question?' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Second question?' })).toBeTruthy()
    expect(secondScroll).toBe(firstScroll)
    expect(secondScroll.scrollTop).toBe(0)
    expect(screen.queryByRole('button', { name: 'Свернуть' })).toBeNull()
    expect(secondScroll.querySelector('[data-expanded]')).toBeNull()
    expect(screen.queryByText(firstDescription)).toBeNull()
    const descriptionToggle = screen.getAllByRole('button', { name: 'Развернуть' })[1]
    expect(document.getElementById(descriptionToggle?.getAttribute('aria-controls') ?? '')?.textContent).toBe(secondDescription)
  })

  it('keeps expansions with their question when the shared position moves elsewhere', () => {
    const { carrier } = wait([
      { id: 'first', question: 'First question?', options: [{ label: 'Continue', description: 'First detail.' }] },
      { id: 'second', question: 'Second question?', options: [{ label: 'Continue', description: 'Second detail.' }] },
    ])
    render(<QuestionComposer matched={carrier} {...kit} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Развернуть' })[1] as HTMLElement)
    expect(screen.getByRole('button', { name: 'Свернуть' })).toBeTruthy()

    // Another surface of the same Session moves the shared question position.
    const blank = { selected: [], custom: '', skipped: false }
    act(() => { kit.actions.replace(carrier.key, { index: 1, drafts: [blank, blank] }) })

    expect(screen.getByRole('region', { name: 'Second question?' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Свернуть' })).toBeNull()
    expect(document.querySelector('[data-expanded]')).toBeNull()
  })

  it('renders plan detail through the shared assistant Markdown primitive', () => {
    const { carrier } = wait([{
      id: 'plan',
      question: 'Утвердить этот план?',
      detail: '# План внедрения\n\n- **Сначала проверить** текущее состояние\n- Изменить `QuestionComposer`',
      options: [{ label: 'Утвердить' }],
    }])
    const view = render(<QuestionComposer matched={carrier} {...kit} />)

    expect(screen.getByRole('heading', { level: 1, name: 'План внедрения' })).toBeTruthy()
    expect(view.container.querySelector('strong')?.textContent).toBe('Сначала проверить')
    expect(view.container.querySelector('code')?.textContent).toBe('QuestionComposer')
    expect(view.container.querySelectorAll('li')).toHaveLength(2)
  })

  it('skips individual questions without discarding earlier answers', () => {
    const { carrier, answer } = wait()
    render(<QuestionComposer matched={carrier} {...kit} />)

    expect(screen.getByRole('radio', { name: /Инженер-практик/ }).getAttribute('aria-checked')).toBe('true')
    expect((screen.getByText('Далее').closest('button') as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(screen.getByRole('radio', { name: 'Исследовательский потенциал' }))
    expect(screen.getByText('2 / 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Пропустить' }))
    expect(screen.getByText('3 / 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Пропустить' }))

    expect(answer).toHaveBeenCalledWith(answerBatch([
      { id: 'profile', selected: ['Исследовательский потенциал'] },
      { id: 'detail', selected: [] },
      { id: 'signals', selected: [] },
    ]))
  })

  it('keeps IME Enter inside the custom input until composition finishes', () => {
    const { carrier, answer } = wait()
    render(<QuestionComposer matched={carrier} {...kit} />)

    fireEvent.click(screen.getByRole('radio', { name: 'Исследовательский потенциал' }))
    const custom = screen.getByPlaceholderText('Введите ответ')
    fireEvent.change(custom, { target: { value: 'Русский ввод' } })

    fireEvent.keyDown(custom, { key: 'Enter', isComposing: true })
    expect(screen.getByText('2 / 3')).toBeTruthy()
    expect(answer).not.toHaveBeenCalled()

    fireEvent.keyDown(custom, { key: 'Enter', keyCode: 229 })
    expect(screen.getByText('2 / 3')).toBeTruthy()
    expect(answer).not.toHaveBeenCalled()

    fireEvent.keyDown(custom, { key: 'Enter' })
    expect(screen.getByText('3 / 3')).toBeTruthy()
  })

  it('shows the inline custom input, reports missing answers, and supports pager navigation', () => {
    const { carrier, answer } = wait()
    render(<QuestionComposer matched={carrier} {...kit} />)

    expect(screen.getByPlaceholderText('Введите ответ')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Инженер-практик' }))
    const emptyCustom = screen.getByPlaceholderText('Введите ответ')
    fireEvent.keyDown(emptyCustom, { key: 'Enter', shiftKey: true })
    expect(screen.getByText('2 / 3')).toBeTruthy()
    fireEvent.keyDown(emptyCustom, { key: 'Enter' })
    expect(screen.getByText('Пожалуйста, выберите вариант или введите собственный ответ.')).toBeTruthy()

    fireEvent.click(screen.getByLabelText('Следующий вопрос'))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Продуктовое мышление' }))
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
    expect(screen.getByText('Пожалуйста, сначала ответьте на этот вопрос.')).toBeTruthy()
    expect(screen.getByText('2 / 3')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Предыдущий вопрос'))
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect(answer).not.toHaveBeenCalled()
  })

  it('answers over multiple lines: both fields grow with the draft and keep Shift+Enter a newline', () => {
    const { carrier, answer } = wait()
    render(<QuestionComposer matched={carrier} {...kit} />)

    // Both question shapes answer into a textarea, so the engine soft-wraps a
    // long answer and Shift+Enter breaks the line natively.
    const inline = screen.getByPlaceholderText('Введите ответ')
    expect(inline.tagName).toBe('TEXTAREA')

    const multiline = 'Первая строка\nВторая строка'
    fireEvent.change(inline, { target: { value: multiline } })
    // The hidden height ruler carries the draft plus the trailing newline the
    // textarea's own last line needs, so the box is as tall as the answer.
    expect(inline.previousElementSibling?.textContent).toBe(`${multiline}\n`)
    // Shift+Enter belongs to the field, never to the flow.
    fireEvent.keyDown(inline, { key: 'Enter', shiftKey: true })
    expect(screen.getByText('1 / 3')).toBeTruthy()

    fireEvent.keyDown(inline, { key: 'Enter' })
    const optionless = screen.getByPlaceholderText('Введите ответ')
    expect(optionless.tagName).toBe('TEXTAREA')
    fireEvent.change(optionless, { target: { value: multiline } })
    expect(optionless.previousElementSibling?.textContent).toBe(`${multiline}\n`)
    fireEvent.keyDown(optionless, { key: 'Enter', shiftKey: true })
    expect(screen.getByText('2 / 3')).toBeTruthy()

    fireEvent.keyDown(optionless, { key: 'Enter' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Системный дизайн' }))
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
    // Line breaks reach the model verbatim: nothing along the way flattens them.
    expect(answer).toHaveBeenCalledWith(answerBatch([
      { id: 'profile', selected: [], custom: multiline },
      { id: 'detail', selected: [], custom: multiline },
      { id: 'signals', selected: ['Системный дизайн'] },
    ]))
  })

  it('surfaces cancellation failures and re-arms the controls', async () => {
    const { carrier, dismiss } = wait()
    const response = Promise.withResolvers<void>()
    dismiss
      .mockReturnValueOnce(response.promise)
      .mockRejectedValueOnce(new Error('Вторая отмена не удалась'))
    render(<QuestionComposer matched={carrier} {...kit} />)

    fireEvent.click(screen.getByRole('button', { name: 'Отклонить все вопросы' }))
    expect(screen.getByRole('status').textContent).toBe(ru['status.cancelling'])
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Пропустить' }).disabled).toBe(true)
    response.reject(new Error('Первая отмена не удалась'))
    expect(await screen.findByText('Первая отмена не удалась')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Пропустить' }).disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Отклонить все вопросы' }))
    expect(await screen.findByText('Вторая отмена не удалась')).toBeTruthy()
  })

  it('surfaces answer rejection and resets local drafts for a different request', async () => {
    const first = wait()
    const view = render(<QuestionComposer matched={first.carrier} {...kit} />)

    fireEvent.click(screen.getByRole('radio', { name: /Исследовательский потенциал/ }))
    expect(screen.getByText('2 / 3')).toBeTruthy()
    const second = wait()
    second.answer
      .mockRejectedValueOnce(new Error('Сеть недоступна'))
      .mockRejectedValueOnce('Строковая ошибка')
    view.rerender(<QuestionComposer matched={second.carrier} {...kit} />)
    expect(screen.getByRole('radio', { name: /Исследовательский потенциал/ }).getAttribute('aria-checked')).toBe('false')

    fireEvent.click(screen.getByRole('radio', { name: /Инженер-практик/ }))
    const custom = screen.getByPlaceholderText('Введите ответ')
    fireEvent.change(custom, { target: { value: 'x' } })
    fireEvent.keyDown(custom, { key: 'Enter' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Системный дизайн' }))
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
    expect(second.answer).toHaveBeenNthCalledWith(1, answerBatch([
      { id: 'profile', selected: ['Инженер-практик (Recommended)'] },
      { id: 'detail', selected: [], custom: 'x' },
      { id: 'signals', selected: ['Системный дизайн'] },
    ]))
    expect(await screen.findByText('Сеть недоступна')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить' }).disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
    expect(await screen.findByText('Строковая ошибка')).toBeTruthy()
  })

  it('retains selected and written drafts on refusal and restores focus for another attempt', async () => {
    const { carrier, answer } = wait([{
      id: 'checks', question: 'Какие проверки выполнить?', multiSelect: true,
      options: [{ label: 'Тесты' }, { label: 'Типы' }],
    }])
    const response = Promise.withResolvers<void>()
    answer.mockReturnValueOnce(response.promise)
    const view = render(<QuestionComposer matched={carrier} {...kit} />)

    fireEvent.click(screen.getByRole('checkbox', { name: 'Тесты' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Проверить вручную' } })
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить' })
    act(() => { submit.focus() })
    fireEvent.click(submit)
    expect(screen.getByRole('button', { name: 'Отправка…' })).toBe(submit)
    expect(submit.disabled).toBe(true)
    expect(screen.getByRole<HTMLTextAreaElement>('textbox').disabled).toBe(true)

    act(() => { submit.blur() })
    response.reject(new Error('Ответ отклонён'))
    expect((await screen.findByText('Ответ отклонён')).getAttribute('role')).toBe('status')
    expect(submit.disabled).toBe(false)
    expect(document.activeElement).toBe(submit)

    view.unmount()
    render(<QuestionComposer matched={carrier} {...kit} />)
    expect(screen.getByRole('checkbox', { name: 'Тесты' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole<HTMLTextAreaElement>('textbox').value).toBe('Проверить вручную')
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
    expect(answer).toHaveBeenNthCalledWith(2, answerBatch([{
      id: 'checks', selected: ['Тесты'], custom: 'Проверить вручную',
    }]))
  })

  it('renders chrome copy through the English dictionary', () => {
    const { carrier } = wait([{ id: 'detail', question: 'Дополните требования' }])
    render(<QuestionComposer matched={carrier} {...kit} t={seatOver(en, commonEn)} />)
    expect(screen.getByLabelText('Dismiss all questions')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy()
    expect(screen.getByPlaceholderText('Type your answer')).toBeTruthy()
  })

  it('restores the current page and drafts after the strict Session entry remounts', () => {
    const pending = wait()
    const view = render(<QuestionComposer matched={pending.carrier} {...kit} />)
    fireEvent.click(screen.getByRole('radio', { name: /Исследовательский потенциал/ }))
    const custom = screen.getByPlaceholderText('Введите ответ')
    fireEvent.change(custom, { target: { value: 'Сохранить этот черновик' } })
    expect(screen.getByText('2 / 3')).toBeTruthy()

    view.unmount()
    render(<QuestionComposer matched={pending.carrier} {...kit} />)

    expect(screen.getByText('2 / 3')).toBeTruthy()
    expect(screen.getByPlaceholderText<HTMLTextAreaElement>('Введите ответ').value).toBe('Сохранить этот черновик')
    fireEvent.click(screen.getByLabelText('Предыдущий вопрос'))
    expect(screen.getByRole('radio', { name: /Исследовательский потенциал/ }).getAttribute('aria-checked')).toBe('true')
  })
})

describe('PendingQuestion domain face', () => {
  it('exposes its Client render identity and scoped request values', () => {
    const question = new PendingQuestion(SID, QUESTIONS)
    expect(question.key).toMatch(/^question:[0-9a-f]{32}:\d+$/)
    expect(new PendingQuestion(SID, QUESTIONS).key).not.toBe(question.key)
    expect(question.sessionId).toBe(SID)
    expect(question.questions).toBe(QUESTIONS)
  })

  it('does not restore an old unnamed request draft into a new card', () => {
    draftInstance.actions.replace('question:1', {
      index: 7,
      drafts: [{ selected: ['stale'], custom: '', skipped: false }],
    })
    const question = new PendingQuestion(SID, QUESTIONS)
    render(<QuestionComposer matched={question} {...kit} />)

    expect(question.key).not.toBe('question:1')
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect(screen.queryByText('stale')).toBeNull()
  })

  it('ignores persisted progress that no longer matches the question batch', () => {
    const carrier = new PendingQuestion(SID, QUESTIONS, ToolCallId('stale-progress'))
    draftInstance.actions.replace(carrier.key, { index: 7, drafts: [] })

    render(<QuestionComposer matched={carrier} {...kit} />)

    expect(screen.getByRole('heading', { name: QUESTIONS[0]!.question })).toBeTruthy()
    expect(screen.getByText(`1 / ${QUESTIONS.length}`)).toBeTruthy()
  })

  it('collapses the card to the header strip and expands it back', () => {
    const { carrier } = wait()
    render(<QuestionComposer matched={carrier} {...kit} />)
    // Expanded: the option list is visible.
    expect(screen.getByRole('radiogroup')).toBeTruthy()
    // Collapse: options leave the tree; the title and minimize toggle stay.
    fireEvent.click(screen.getByLabelText(ru['nav.minimize']))
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(screen.getByText('Выберите тип кандидата')).toBeTruthy()
    // Expand: the options return (the toggle label flips while collapsed).
    fireEvent.click(screen.getByLabelText(ru['nav.maximize']))
    expect(screen.getByRole('radiogroup')).toBeTruthy()
    // Expanded again: the toggle reports expanded and the option list is back.
    expect(screen.getByLabelText(ru['nav.minimize']).getAttribute('aria-expanded')).toBe('true')
  })

  it('keeps the collapse toggle out of the cancel path and preserves drafts across collapse', () => {
    const { carrier, answer } = wait()
    render(<QuestionComposer matched={carrier} {...kit} />)
    fireEvent.click(screen.getByRole('radio', { name: /Инженер-практик/ }))
    // Single-select auto-advances to the second question; collapse and expand
    // must not lose either the picked option or the current position.
    fireEvent.click(screen.getByLabelText(ru['nav.minimize']))
    fireEvent.click(screen.getByLabelText(ru['nav.maximize']))
    const custom = screen.getByPlaceholderText(ru['custom.placeholder'])
    fireEvent.change(custom, { target: { value: 'Уметь самостоятельно разбирать проблемы в проде' } })
    // Re-expanding must not steal focus back into the textarea: it was
    // autofocused on first presentation, so focus stays on the expand toggle.
    expect(document.activeElement).not.toBe(custom)
    fireEvent.click(screen.getByLabelText('Следующий вопрос'))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Системный дизайн' }))
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
    expect(answer).toHaveBeenCalledWith(answerBatch([
      { id: 'profile', selected: ['Инженер-практик (Recommended)'] },
      { id: 'detail', custom: 'Уметь самостоятельно разбирать проблемы в проде', selected: [] },
      { id: 'signals', selected: ['Системный дизайн'] },
    ]))
  })
})

describe('parseRecommendedLabel', () => {
  it('recognizes English and Chinese suffixes without changing ordinary labels', () => {
    expect(parseRecommendedLabel('Fast (Recommended)')).toEqual({ label: 'Fast', recommended: true })
    expect(parseRecommendedLabel('Надёжный（推荐）')).toEqual({ label: 'Надёжный', recommended: true })
    expect(parseRecommendedLabel('Надёжный (推荐)')).toEqual({ label: 'Надёжный', recommended: true })
    expect(parseRecommendedLabel('Plain')).toEqual({ label: 'Plain', recommended: false })
  })
})

const TIMED: PendingQuestion['questions'] = [{
  id: 'scope', question: 'Выберите область', options: [{ label: 'Только инструменты' }, { label: 'Все' }],
}]

/** A timed card as the Remote Event listener builds it: waterfall channel with a Client-decided deadline. */
function timedCard(deadline: number, callId = ToolCallId('ask-timed')) {
  const carrier = new PendingQuestion(SID, TIMED, callId)
  const request = createWaterfallRequest(deadline, undefined, (channel) => { carrier.detachWaterfall(channel) })
  carrier.attachWaterfall(request.channel)
  void request.result.catch(() => {})
  return { carrier, request }
}

describe('timed card', () => {
  it.each([true, false])('does not autofocus before claiming and respects manual focus until readiness: %s', async (stillFocused) => {
    vi.useFakeTimers()
    const carrier = new PendingQuestion(SID, [{ id: 'free', question: 'Дополните описание' }], ToolCallId('claiming'))
    const request = createWaterfallRequest(Date.now() + 2_000, undefined,
      (channel) => { carrier.detachWaterfall(channel) })
    try {
      render(<QuestionComposer matched={carrier} {...kit} />)
      const field = screen.getByPlaceholderText(ru['custom.placeholder'])
      expect(document.activeElement).not.toBe(field)

      fireEvent.focus(field)
      if (!stillFocused) fireEvent.blur(field, { relatedTarget: document.body })
      act(() => { carrier.attachWaterfall(request.channel) })
      expect(carrier.snapshot().countdown).toEqual({ remainingMs: 2_000, running: !stillFocused })
      if (stillFocused) {
        await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
        expect(carrier.snapshot().channel).toBe('waterfall')
        fireEvent.blur(field, { relatedTarget: document.body })
        expect(carrier.snapshot().countdown).toEqual({ remainingMs: 2_000, running: true })
      }
    } finally {
      act(() => { request.channel.resolve({ answers: [{ id: 'free', selected: [] }] }) })
      await request.result
      cleanup()
      carrier.close()
      vi.useRealTimers()
    }
  })

  it('pauses a pristine countdown while the answer surface has focus and resumes its remainder on blur', async () => {
    vi.useFakeTimers()
    try {
      const { carrier, request } = timedCard(Date.now() + 2_000)
      let settled = false
      void request.result.then(() => { settled = true }, () => { settled = true })
      render(<QuestionComposer matched={carrier} {...kit} />)
      const option = screen.getByRole('radio', { name: 'Только инструменты' })

      fireEvent.focus(option)
      expect(carrier.snapshot()).toMatchObject({ waitState: 'focused', countdown: { running: false } })
      expect(screen.getByText(/Приостановлено/)).toBeTruthy()
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
      expect(settled).toBe(false)

      fireEvent.blur(option, { relatedTarget: document.body })
      expect(carrier.snapshot()).toMatchObject({ waitState: 'counting' })
      await act(async () => { await vi.advanceTimersByTimeAsync(2_100) })
      expect(settled).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the first edited draft indefinite and restores that choice after remount', async () => {
    vi.useFakeTimers()
    try {
      const first = timedCard(Date.now() + 1_000)
      let firstSettled = false
      void first.request.result.then(() => { firstSettled = true }, () => { firstSettled = true })
      const view = render(<QuestionComposer matched={first.carrier} {...kit} />)

      fireEvent.click(screen.getByRole('radio', { name: 'Только инструменты' }))
      expect(first.carrier.snapshot()).toMatchObject({ waitState: 'editing', countdown: { running: false } })
      expect(draftInstance.getSnapshot().progressByRequest[first.carrier.key]?.wait).toBe('editing')
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
      expect(firstSettled).toBe(false)

      view.unmount()
      const restored = timedCard(Date.now() + 1_000)
      let restoredSettled = false
      void restored.request.result.then(() => { restoredSettled = true }, () => { restoredSettled = true })
      render(<QuestionComposer matched={restored.carrier} {...kit} />)
      await act(async () => { await Promise.resolve() })
      expect(restored.carrier.snapshot()).toMatchObject({ waitState: 'editing', countdown: { running: false } })
      expect(screen.getByText('Жду, пока ты ответишь')).toBeTruthy()
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
      expect(restoredSettled).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('counts down locally, settles the waterfall with ASK_TIMED_OUT at zero, and waits for the projection', async () => {
    vi.useFakeTimers()
    try {
      const { carrier, request } = timedCard(Date.now() + 1_500)
      const rejection = expect(request.result).rejects.toMatchObject({ name: 'UserQuestionError', code: 'ASK_TIMED_OUT' })
      render(<QuestionComposer matched={carrier} {...kit} />)
      expect(screen.getByText(/Продолжение в/)).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Найдите время' })).toBeTruthy()
      await act(async () => { await vi.advanceTimersByTimeAsync(2_100) })

      await rejection
      expect(carrier.snapshot()).toEqual({
        state: 'open', waitState: 'counting', countdown: undefined,
        channel: 'none', closed: false,
      })
      expect(screen.queryByText(/Продолжение в/)).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить' }).disabled).toBe(true)

      const answer = vi.fn(async () => true)
      act(() => {
        carrier.attachRpc({ answer })
        carrier.setState('continued')
      })
      expect(screen.getByText('Работа продолжается — вы еще можете ответить')).toBeTruthy()
      fireEvent.click(screen.getByRole('radio', { name: 'Только инструменты' }))
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить' }).disabled).toBe(false)
      fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
      await act(async () => { await Promise.resolve() })
      expect(answer).toHaveBeenCalledWith({ answers: [{ id: 'scope', selected: ['Только инструменты'] }] })
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets the user cancel this countdown and keep the request blocking', async () => {
    vi.useFakeTimers()
    try {
      const { carrier, request } = timedCard(Date.now() + 1_000)
      let settled = false
      void request.result.then(() => { settled = true }, () => { settled = true })
      render(<QuestionComposer matched={carrier} {...kit} />)

      fireEvent.click(screen.getByRole('button', { name: 'Найдите время' }))

      expect(screen.queryByText(/Продолжение в/)).toBeNull()
      expect(screen.queryByRole('button', { name: 'Найдите время' })).toBeNull()
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
      expect(settled).toBe(false)
      expect(carrier.snapshot()).toMatchObject({ channel: 'waterfall', waitState: 'waiting' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('re-arms the controls with a resubmit hint when a sent answer is dropped', async () => {
    const { carrier, request } = timedCard(Date.now() + 60_000)
    render(<QuestionComposer matched={carrier} {...kit} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Только инструменты' }))
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))

    await expect(request.result).resolves.toEqual({ answers: [{ id: 'scope', selected: ['Только инструменты'] }] })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Отправка…' }).disabled).toBe(true)
    expect(draftInstance.getSnapshot().progressByRequest[carrier.key]).toBeDefined()

    act(() => { carrier.setState('continued') })

    expect(screen.getByText('Ответ не пришел до продолжения работы; отправьте его еще раз.')).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Только инструменты' }).getAttribute('aria-checked')).toBe('true')
    const answer = vi.fn(async () => true)
    act(() => { carrier.attachRpc({ answer }) })
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
    await vi.waitFor(() => { expect(answer).toHaveBeenCalledWith({ answers: [{ id: 'scope', selected: ['Только инструменты'] }] }) })
  })

  it('steers an RPC reply, hides the panel, and rejects a duplicate before discard', async () => {
    const carrier = new PendingQuestion(SID, TIMED, ToolCallId('ask-retry'))
    const answer = vi.fn(async () => true)
    const hide = vi.fn()
    answer.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('a reply is already queued for this question'))
    carrier.attachRpc({ answer })
    carrier.attachSeat({ hide })
    carrier.setState('continued')
    render(<QuestionComposer matched={carrier} {...kit} />)

    fireEvent.click(screen.getByRole('radio', { name: 'Только инструменты' }))
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
    await vi.waitFor(() => { expect(hide).toHaveBeenCalledOnce() })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить' }).disabled).toBe(false)
    expect(screen.queryByText(ru['status.sent'])).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
    expect(await screen.findByText('a reply is already queued for this question')).toBeTruthy()
    expect(answer).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
    await vi.waitFor(() => { expect(answer).toHaveBeenCalledTimes(3) })
    await vi.waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить' }).disabled).toBe(false)
    })
  })

  it('unlocks an older reply when the rendered channel lags its continued state', async () => {
    const carrier = new PendingQuestion(SID, TIMED, ToolCallId('ask-stale-channel'))
    const hide = vi.fn()
    carrier.attachRpc({ answer: vi.fn(async () => true) })
    carrier.attachSeat({ hide })
    carrier.setState('continued')
    const rendered = { ...carrier.snapshot(), state: 'open' as const, channel: 'waterfall' as const }
    const useQuestionCard = ((_key: string, selector?: (value: QuestionCardSnapshot | undefined) => unknown) =>
      selector === undefined ? rendered : selector(rendered)) as QuestionComposerProps['useQuestionCard']
    render(<Composer matched={carrier} {...kit} useQuestionCard={useQuestionCard} />)

    fireEvent.click(screen.getByRole('radio', { name: 'Только инструменты' }))
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))

    await vi.waitFor(() => { expect(hide).toHaveBeenCalledOnce() })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить' }).disabled).toBe(false)
  })

  it('closing a continued panel only withdraws it from the seat and sends nothing', async () => {
    const carrier = new PendingQuestion(SID, TIMED, ToolCallId('ask-continued'))
    const answer = vi.fn(async () => true)
    const hide = vi.fn()
    carrier.attachRpc({ answer })
    carrier.attachSeat({ hide })
    carrier.setState('continued')
    render(<QuestionComposer matched={carrier} {...kit} />)

    expect(screen.getByText('Работа продолжается — вы еще можете ответить')).toBeTruthy()
    expect(screen.queryByText(/Продолжение в/)).toBeNull()
    // The close button names the reopen path, not a dismissal of the question.
    expect(screen.queryByLabelText('Отклонить все вопросы')).toBeNull()
    fireEvent.click(screen.getByLabelText('Закрыть панель — открыть ее снова из вызова инструмента'))

    await vi.waitFor(() => { expect(hide).toHaveBeenCalledOnce() })
    expect(answer).not.toHaveBeenCalled()
    expect(carrier.snapshot()).toMatchObject({ state: 'continued', channel: 'rpc', closed: false })
  })

  it('closing a card-keyed panel with no channel left still just withdraws it', () => {
    const carrier = new PendingQuestion(SID, TIMED, ToolCallId('ask-gap'))
    const hide = vi.fn()
    carrier.attachSeat({ hide })
    render(<QuestionComposer matched={carrier} {...kit} />)

    fireEvent.click(screen.getByLabelText('Закрыть панель — открыть ее снова из вызова инструмента'))

    expect(hide).toHaveBeenCalledOnce()
    expect(screen.queryByText('Невозможно отправить прямо сейчас; попробуйте еще раз через минуту.')).toBeNull()
  })

  it('keeps a minimized question readable if the panel cannot close', async () => {
    const carrier = new PendingQuestion(SID, TIMED, ToolCallId('ask-hide-failure'))
    vi.spyOn(carrier, 'dismiss').mockRejectedValueOnce(new Error('Cannot withdraw the panel'))
    render(<QuestionComposer matched={carrier} {...kit} />)

    fireEvent.click(screen.getByLabelText(ru['nav.minimize']))
    fireEvent.click(screen.getByLabelText(ru['nav.close']))

    expect((await screen.findByText(ru['error.hide'])).getAttribute('role')).toBe('status')
    expect(screen.getByLabelText(ru['nav.maximize'])).toBeTruthy()
  })

  it('reports an unavailable channel instead of cancelling into the gap', () => {
    // A request the Host never named: closing it is the cancellation, so with
    // no channel to carry the rejection there is nothing to do but say so.
    const carrier = new PendingQuestion(SID, TIMED)
    render(<QuestionComposer matched={carrier} {...kit} />)

    expect(screen.getByRole('status').textContent).toBe(ru['status.connecting'])
    expect(screen.getByRole<HTMLTextAreaElement>('textbox').disabled).toBe(false)
    fireEvent.click(screen.getByLabelText('Отклонить все вопросы'))

    expect(screen.getByText('Невозможно отправить прямо сейчас; попробуйте еще раз через минуту.')).toBeTruthy()
  })

  it('prunes drafts no card owns on mount and clears its own draft when the card closes', () => {
    kit.actions.replace('question:stale', { index: 0, drafts: [{ selected: [], custom: 'old', skipped: false }] })
    const { carrier } = timedCard(Date.now() + 60_000)
    render(<QuestionComposer matched={carrier} {...kit} />)

    expect(draftInstance.getSnapshot().progressByRequest['question:stale']).toBeUndefined()
    fireEvent.click(screen.getByRole('radio', { name: 'Все' }))
    expect(draftInstance.getSnapshot().progressByRequest[carrier.key]?.drafts[0]?.selected).toEqual(['Все'])

    act(() => { carrier.close() })

    expect(draftInstance.getSnapshot().progressByRequest[carrier.key]).toBeUndefined()
  })
})

const REVIEWED_CALL = 'ask-answered'
/** One settled call's answers in record order, which is not the question order. */
const RECORDED: readonly AskUserQuestionAnswerItem[] = [
  { id: 'signals', selected: [] },
  { id: 'profile', selected: ['Инженер-практик (Recommended)'] },
  { id: 'detail', selected: [], custom: 'Уметь самостоятельно разбирать проблемы в проде' },
]
/** A record whose multi-select answer used the custom row beside a checked option. */
const RECORDED_CUSTOM: readonly AskUserQuestionAnswerItem[] = [
  { id: 'profile', selected: ['Исследовательский потенциал'] },
  { id: 'detail', selected: [], custom: 'Уметь самостоятельно разбирать проблемы в проде' },
  { id: 'signals', selected: ['Системный дизайн'], custom: 'Коммуникация' },
]

/** A read-only card as the panel provider builds it from a settled call's transcript record. */
function reviewCard(review: readonly AskUserQuestionAnswerItem[] = RECORDED) {
  const carrier = new PendingQuestion(SID, QUESTIONS, ToolCallId(REVIEWED_CALL), undefined, review)
  const hide = vi.fn()
  carrier.attachSeat({ hide })
  return { carrier, hide }
}

describe('review card', () => {
  it('walks a settled call record with read-only choices and selectable written answers', () => {
    const { carrier } = reviewCard()
    render(<QuestionComposer matched={carrier} {...kit} />)

    expect(screen.getByText(ru['review.status'])).toBeTruthy()
    // The recorded selection is paired by question id, not by record order.
    const chosen = screen.getByRole<HTMLButtonElement>('radio', { name: 'Инженер-практик' })
    expect(chosen.getAttribute('aria-checked')).toBe('true')
    expect(chosen.disabled).toBe(true)
    // Long copy stays readable on a frozen card.
    expect(screen.getAllByRole<HTMLButtonElement>('button', { name: 'Развернуть' }).map(toggle => toggle.disabled)).toEqual([false, false, false])
    // Nothing is left to send, and the unused free-text field would read as
    // somewhere to type.
    expect(screen.queryByRole('button', { name: 'Пропустить' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Отправить' })).toBeNull()
    expect(screen.queryByPlaceholderText('Введите ответ')).toBeNull()

    fireEvent.click(screen.getByLabelText('Следующий вопрос'))

    expect(screen.getByText('2 / 3')).toBeTruthy()
    expect(screen.getByText('Уметь самостоятельно разбирать проблемы в проде')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()

    fireEvent.click(screen.getByLabelText('Следующий вопрос'))

    expect(screen.getByText('3 / 3')).toBeTruthy()
    expect(screen.getByText(ru['review.skipped'])).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Системный дизайн' }).getAttribute('aria-checked')).toBe('false')
    expect(screen.queryByPlaceholderText('Введите ответ')).toBeNull()
  })

  it('opens a settled plan-review intent as a read-only answer', () => {
    const carrier = new PendingQuestion(SID, [{
      id: 'plan', question: 'Approve this plan?', detail: '# Deploy the update',
      options: [{ label: 'Approve' }, { label: 'Keep planning' }],
      intent: { kind: 'plan-review', approve: 'Approve' },
    }], ToolCallId(REVIEWED_CALL), undefined, [{ id: 'plan', selected: ['Approve'] }])
    render(<QuestionComposer matched={carrier} {...kit} />)

    const choice = screen.getByRole<HTMLButtonElement>('radio', { name: 'Approve' })
    expect(choice.disabled).toBe(true)
    expect(choice.getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText(ru['review.status'])).toBeTruthy()
    expect(screen.queryByRole('button', { name: ru['plan.approve'] })).toBeNull()
    expect(screen.queryByRole('button', { name: ru['plan.discuss'] })).toBeNull()
  })

  it('shows recorded multi-select answers without restoring recommended defaults', () => {
    const questions: PendingQuestion['questions'] = [
      {
        id: 'checks', question: 'Which checks?', multiSelect: true,
        options: [{ label: 'Unit (Recommended)' }, { label: 'Lint' }, { label: 'Типы (Recommended)' }],
      },
      {
        id: 'unrecorded', question: 'Which targets?', multiSelect: true,
        options: [{ label: 'Web (Recommended)' }, { label: 'Desktop' }],
      },
    ]
    const carrier = new PendingQuestion(SID, questions, ToolCallId(REVIEWED_CALL), undefined, [{ id: 'checks', selected: ['Lint'] }])
    carrier.attachSeat({ hide: vi.fn() })
    render(<QuestionComposer matched={carrier} {...kit} />)

    expect(screen.getByRole('checkbox', { name: 'Unit' }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByRole('checkbox', { name: 'Lint' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('checkbox', { name: 'Типы' }).getAttribute('aria-checked')).toBe('false')
    fireEvent.click(screen.getByLabelText('Следующий вопрос'))
    expect(screen.getByRole('checkbox', { name: 'Web' }).getAttribute('aria-checked')).toBe('false')
  })

  it('reads the record back instead of a draft the live card left under the same key', () => {
    const key = PendingQuestion.keyOf(SID, REVIEWED_CALL)
    const saved = {
      index: 2,
      drafts: [
        { selected: [], custom: 'Неотправленный черновик', skipped: false },
        { selected: [], custom: '', skipped: false },
        { selected: ['Качество кода'], custom: '', skipped: false },
      ],
    }
    kit.actions.replace(key, saved)
    const { carrier } = reviewCard(RECORDED_CUSTOM)
    render(<QuestionComposer matched={carrier} {...kit} />)

    // The page the live card was on is restored; its half-typed answers are not.
    expect(screen.getByText('3 / 3')).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Системный дизайн' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('checkbox', { name: 'Качество кода' }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('Коммуникация')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()

    fireEvent.click(screen.getByLabelText('Предыдущий вопрос'))
    fireEvent.click(screen.getByLabelText('Предыдущий вопрос'))

    expect(screen.getByRole('radio', { name: 'Исследовательский потенциал' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByText('Неотправленный черновик')).toBeNull()
    act(() => { carrier.close() })
    expect(draftInstance.getSnapshot().progressByRequest[key]).toEqual(saved)
  })

  it('closing a read-only panel withdraws it and sends nothing', () => {
    const { carrier, hide } = reviewCard()
    render(<QuestionComposer matched={carrier} {...kit} />)

    // The card is keyed by its tool call, so closing names the reopen path.
    expect(screen.queryByLabelText(ru['nav.cancel'])).toBeNull()
    fireEvent.click(screen.getByLabelText(ru['nav.close']))

    expect(hide).toHaveBeenCalledOnce()
    expect(carrier.snapshot()).toEqual({
      state: 'open', waitState: 'counting', countdown: undefined,
      channel: 'none', closed: false,
    })
  })

  it('renders the read-only copy through the English dictionary', () => {
    const { carrier } = reviewCard()
    render(<QuestionComposer matched={carrier} {...kit} t={seatOver(en, commonEn)} />)

    expect(screen.getByText(en['review.status'])).toBeTruthy()
    fireEvent.click(screen.getByLabelText(en['nav.next']))
    fireEvent.click(screen.getByLabelText(en['nav.next']))
    expect(screen.getByText(en['review.skipped'])).toBeTruthy()
  })
})

it('retains custom-answer focus across Enter navigation between option questions', () => {
  const { carrier } = wait([
    { id: 'one', question: 'First?', options: [{ label: 'One', description: 'First description' }] },
    { id: 'two', question: 'Second?', options: [{ label: 'Two' }] },
  ])
  render(<QuestionComposer matched={carrier} {...kit} />)
  const choice = screen.getByRole('radio', { name: 'One' })
  expect(choice.getAttribute('aria-describedby')).toBeTruthy()
  expect(document.getElementById(choice.getAttribute('aria-describedby') as string)?.textContent).toBe('First description')
  const first = screen.getByRole('textbox')
  act(() => { first.focus() })
  fireEvent.change(first, { target: { value: 'first answer' } })
  fireEvent.keyDown(first, { key: 'Enter' })
  expect(screen.getByRole('heading', { name: 'Second?' })).toBeTruthy()
  const second = screen.getByRole('textbox')
  expect(second).toBe(first)
  expect(document.activeElement).toBe(second)
  fireEvent.change(second, { target: { value: 'second answer' } })
  expect((second as HTMLTextAreaElement).value).toBe('second answer')
  expect(screen.getByRole('radio', { name: 'Two' }).getAttribute('aria-describedby')).toBeNull()
})
