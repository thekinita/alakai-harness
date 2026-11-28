// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ToolCallId } from '@alakai-harness/alakai-llm/brand'
import { SessionId } from '@alakai-harness/alakai-session/types'
import { createSnapshotStore } from '@alakai-harness/alakai-client-store'
import { makeTranslate } from '@alakai-harness/alakai-client-test-runtime'
import type { LocalizedText } from '@alakai-harness/alakai-package-manifest'
import { FoldedText } from '@alakai-harness/alakai-client-ui-action-cards/src/client/Card.tsx'
import type { ActionCardFields, ActionCardResult } from '@alakai-harness/alakai-action-cards/types'
import type { RecommendationDetails } from '@alakai-harness/alakai-plugin-recommendations/types'
import { PluginCardBody, type CatalogDetails, type PluginCardProps } from '../src/client/Card.tsx'
import { en, ru } from '../src/client/locales.ts'
import css from '../src/client/Card.module.css'

afterEach(cleanup)
const callId = ToolCallId('call-plugin-1')
const ACTION = 'enable_official_plugin'
type Act = (verb: string, payload?: ActionCardFields) => Promise<ActionCardResult | undefined>
type Describe = PluginCardProps['describe']
const available: RecommendationDetails = {
  status: 'available', title: { en: 'Session search', ru: 'Поиск по разговорам' },
  description: { en: 'Search past conversations', ru: 'Ищет по прошлым разговорам' }, enabled: false,
}
const proposal = { callId, turn: 1, action: ACTION, title: 'Поиск старых разговоров', brief: 'Найдёт прошлые разговоры.',
  details: { name: 'official-search' } }
const emptyDetails: readonly ActionCardFields[] = [{}, { name: '' }, { name: '  ' }]

function catalog() {
  return createSnapshotStore<Readonly<Record<string, CatalogDetails>>>({})
}

function props(decision?: { phase: string; data?: ActionCardFields }, details: RecommendationDetails = available, store = catalog()) {
  return {
    proposal, decision: decision === undefined ? undefined : { callId, action: ACTION, ...decision },
    sessionId: SessionId('session-1'), summary: <strong>{proposal.title}</strong>, Folded: FoldedText,
    act: vi.fn<Act>(async () => ({ status: 'settled', decision: { callId, action: ACTION, phase: 'enabled' } })),
    catalog: store, describe: vi.fn<Describe>(async () => details), openDetails: vi.fn<(name: string) => void>(),
    resolveText: (text: LocalizedText) => typeof text === 'string' ? text : text.ru ?? text.en,
    t: makeTranslate(ru),
  } satisfies PluginCardProps
}

async function shown(value: PluginCardProps) {
  const view = render(<PluginCardBody {...value} />)
  await waitFor(() => { expect(value.describe).toHaveBeenCalledWith('session-1', callId) })
  await act(async () => {})
  return view
}

/** Text a screen reader announces as the element's description. */
function description(element: HTMLElement) {
  return element.getAttribute('aria-describedby')?.split(' ').map(id => document.getElementById(id)?.textContent)
}

it('keeps every dictionary aligned', () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(ru).sort())
})

it('shows catalog text with a separately named details button and enables only on explicit confirmation', async () => {
  const value = props()
  await shown(value)
  expect(screen.getByText('Рекомендуемый плагин')).toBeTruthy()
  expect(screen.getByText('Официальный')).toBeTruthy()
  const details = screen.getByRole('button', { name: 'Подробнее: Поиск по разговорам' })
  expect(details.textContent).toBe('Подробнее')
  expect(screen.getByText('Поиск по разговорам')).toBeTruthy()
  expect(screen.getByText('Ищет по прошлым разговорам')).toBeTruthy()
  expect(description(details)).toEqual(['Ищет по прошлым разговорам'])
  expect(screen.queryByText(proposal.brief)).toBeNull()
  expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual([details.textContent, 'Не сейчас', 'Включить'])
  expect(screen.getByText('После включения доступен во всех разговорах')).toBeTruthy()
  expect(value.act).not.toHaveBeenCalled()
  fireEvent.click(details)
  expect(value.openDetails).toHaveBeenCalledWith('official-search')
  expect(value.act).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Включить' }))
  await waitFor(() => { expect(value.act).toHaveBeenCalledExactlyOnceWith('enable') })
})

it.each([
  ['dismiss', 'Не сейчас', 'Включить'],
  ['enable', 'Включить', 'Не сейчас'],
] as const)('marks only the clicked %s action as working and disables both until the request settles', async (verb, clicked, other) => {
  const value = props()
  const pending = Promise.withResolvers<ActionCardResult | undefined>()
  value.act = vi.fn<Act>(() => pending.promise)
  await shown(value)
  const button = screen.getByRole('button', { name: clicked })
  button.focus()
  fireEvent.click(button)
  expect(screen.getByRole('button', { name: 'Обработка…' }).getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(button)
  const otherButton = screen.getByRole('button', { name: other })
  expect(otherButton.getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(button)
  fireEvent.click(otherButton)
  expect(value.act).toHaveBeenCalledExactlyOnceWith(verb)
  await act(async () => { pending.resolve({ status: 'settled', decision: { callId, action: ACTION, phase: 'dismissed' } }) })
  expect(screen.getByRole('button', { name: clicked }).hasAttribute('aria-disabled')).toBe(false)
})

it.each([
  [{ phase: 'enabled' }, ru.enabled],
  [{ phase: 'enabled', data: { application: 'restart-required' } }, ru['restart-required']],
  [{ phase: 'already-enabled' }, ru['already-enabled']],
  [{ phase: 'dismissed' }, ru.dismissed],
  [{ phase: 'replaced' }, ru.replaced],
] as const)('shows the settled %j state without actions', async (decision, copy) => {
  await shown(props(decision))
  expect(screen.getByRole('status').textContent).toBe(copy)
  expect(screen.queryByRole('button', { name: 'Включить' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Повторить включение' })).toBeNull()
})

it('names no status for a phase it does not know, and offers no action', async () => {
  await shown(props({ phase: 'future-phase', data: { application: 42 } }))
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Включить' })).toBeNull()
})

it.each([
  [{ phase: 'failed' }, ru.failed],
  [{ phase: 'failed', data: { errorCode: 'incompatible-version' } }, ru['version-error']],
  [{ phase: 'failed', data: { errorCode: 'operation-error' } }, ru['management-error']],
  [{ phase: 'unconfirmed' }, ru.unconfirmed],
] as const)('reports %j with one actionable alert and offers a retry', async (decision, alert) => {
  const value = props(decision)
  await shown(value)
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.getByRole('alert').textContent).toBe(alert)
  fireEvent.click(screen.getByRole('button', { name: 'Повторить включение' }))
  await waitFor(() => { expect(value.act).toHaveBeenCalledWith('enable') })
})

it.each([undefined, { phase: 'failed' }])('shows the current Plugins selection for an open card with decision %j', async (decision) => {
  await shown(props(decision, { ...available, enabled: true }))
  expect(screen.getByRole('status').textContent).toBe(ru['already-enabled'])
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Включить' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Не сейчас' })).toBeNull()
})

it.each([
  [{ status: 'refused', reason: 'unavailable' }, ru.unavailable],
  [{ status: 'refused', reason: 'closing' }, ru.closing],
  [undefined, ru['lookup-failed']],
  ['offline', ru['lookup-failed']],
] as const)('offers Not now and a retry of the lookup, but not Enable, after the lookup answers %j', async (answer, message) => {
  const value = props()
  value.describe = vi.fn<Describe>(async () => available).mockImplementationOnce(async () => {
    if (answer === 'offline') throw new Error('offline')
    return answer
  })
  await shown(value)
  expect(screen.getByRole('alert').textContent).toBe(message)
  const details = screen.getByRole('button', { name: 'Подробнее: Поиск старых разговоров' })
  expect(description(details)).toBeUndefined()
  expect(screen.queryByRole('button', { name: 'Включить' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Не сейчас' }))
  await waitFor(() => { expect(value.act).toHaveBeenCalledExactlyOnceWith('dismiss') })
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
  await waitFor(() => { expect(screen.getByRole('button', { name: 'Включить' }).hasAttribute('disabled')).toBe(false) })
  expect(value.describe).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Повторить' })).toBeNull()
})

it('keeps the recorded outcome of an enabled card whose plugin has left the catalog', async () => {
  await shown(props({ phase: 'enabled' }, { status: 'refused', reason: 'unavailable' }))
  expect(screen.getByRole('status').textContent).toBe(ru.enabled)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('button', { name: 'Подробнее: Поиск старых разговоров' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Повторить' })).toBeNull()
})

it('holds the description and action lines while the first catalog lookup is pending', async () => {
  const loading = props()
  const lookup = Promise.withResolvers<RecommendationDetails | undefined>()
  loading.describe = vi.fn<Describe>(() => lookup.promise)
  const { container } = render(<PluginCardBody {...loading} />)
  const body = container.querySelector<HTMLElement>('[aria-busy="true"]')
  expect(body).not.toBeNull()
  const details = screen.getByRole('button', { name: 'Подробнее: Поиск старых разговоров' })
  expect(within(body!).getByText('Поиск старых разговоров')).toBeTruthy()
  expect(description(details)).toBeUndefined()
  expect(container.getElementsByClassName(css.placeholder!)).toHaveLength(1)
  expect(screen.getByText('После включения доступен во всех разговорах')).toBeTruthy()
  for (const name of ['Не сейчас', 'Включить']) expect(screen.getByRole('button', { name }).hasAttribute('disabled')).toBe(true)
  await act(async () => { lookup.resolve(available) })
  expect(body!.hasAttribute('aria-busy')).toBe(false)
  expect(screen.getByText('Ищет по прошлым разговорам')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Включить' }).hasAttribute('disabled')).toBe(false)
  expect(loading.catalog.getSnapshot()).toEqual({ 'official-search': { title: available.title, description: available.description } })
  cleanup()
  const left = props()
  const late = Promise.withResolvers<RecommendationDetails | undefined>()
  left.describe = vi.fn<Describe>(() => late.promise)
  render(<PluginCardBody {...left} />).unmount()
  await act(async () => { late.resolve(available) })
  expect(left.catalog.getSnapshot()).toEqual({})
  const failing = props()
  const rejected = Promise.withResolvers<RecommendationDetails | undefined>()
  failing.describe = vi.fn<Describe>(() => rejected.promise)
  render(<PluginCardBody {...failing} />).unmount()
  await act(async () => { rejected.reject(new Error('late')) })
})

it('renders a remembered plugin at once on a later card while refusals and lost replies still decide its actions', async () => {
  const shared = catalog()
  await shown(props(undefined, available, shared))
  cleanup()
  const revisit = props(undefined, available, shared)
  const lookup = Promise.withResolvers<RecommendationDetails | undefined>()
  revisit.describe = vi.fn<Describe>(() => lookup.promise)
  const { container } = render(<PluginCardBody {...revisit} />)
  expect(container.querySelector('[aria-busy="true"]')).not.toBeNull()
  expect(screen.getByText('Ищет по прошлым разговорам')).toBeTruthy()
  const enable = screen.getByRole('button', { name: 'Включить' })
  expect(enable.hasAttribute('disabled')).toBe(true)
  fireEvent.click(enable)
  expect(revisit.act).not.toHaveBeenCalled()
  await act(async () => { lookup.resolve({ ...available, enabled: true }) })
  expect(screen.getByRole('status').textContent).toBe(ru['already-enabled'])
  cleanup()
  await shown(props(undefined, { status: 'refused', reason: 'unavailable' }, shared))
  expect(screen.getByRole('alert').textContent).toBe(ru.unavailable)
  expect(screen.queryByRole('button', { name: 'Включить' })).toBeNull()
})

it.each(emptyDetails)('renders only the frame summary when the card names no plugin (%j)', (details) => {
  const value = { ...props(), proposal: { ...proposal, details } }
  render(<PluginCardBody {...value} />)
  expect(screen.getByText('Поиск старых разговоров')).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
  expect(value.describe).not.toHaveBeenCalled()
})

it('omits an empty description and its accessible reference', async () => {
  const { container } = await shown(props(undefined, { ...available, title: ' ', description: '' }))
  expect(screen.getByText(proposal.title)).toBeTruthy()
  expect(container.getElementsByClassName(css.description!)).toHaveLength(0)
  expect(description(screen.getByRole('button', { name: 'Подробнее: Поиск старых разговоров' }))).toBeUndefined()
})

it('moves focus to details when a focused action is removed by a recorded decision', async () => {
  const value = props()
  const view = await shown(value)
  const dismiss = screen.getByRole('button', { name: 'Не сейчас' })
  dismiss.focus()
  view.rerender(<PluginCardBody {...value} decision={{ callId, action: ACTION, phase: 'dismissed' }} />)
  expect(screen.getByRole('status').textContent).toBe(ru.dismissed)
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Подробнее: Поиск по разговорам' }))
  await act(async () => {})
})

it('keeps focus on a lookup retry while it runs and restores it when the button disappears', async () => {
  const value = props(undefined, { status: 'refused', reason: 'closing' })
  const retry = Promise.withResolvers<RecommendationDetails>()
  value.describe.mockImplementationOnce(async () => ({ status: 'refused', reason: 'closing' }))
    .mockImplementationOnce(() => retry.promise)
  await shown(value)
  const button = screen.getByRole('button', { name: 'Повторить' })
  button.focus()
  fireEvent.click(button)
  expect(document.activeElement).toBe(button)
  expect(button.textContent).toBe(ru.working)
  expect(button.getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(button)
  expect(value.describe).toHaveBeenCalledTimes(2)
  await act(async () => { retry.resolve(available) })
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Подробнее: Поиск по разговорам' }))
})

it.each([
  [undefined, ru.transport],
  [{ status: 'refused', reason: 'access-denied' }, ru['access-denied']],
  [{ status: 'refused', reason: 'read-only' }, ru.unavailable],
  [{ status: 'unconfirmed', reason: 'closing' }, ru.unconfirmed],
] as const)('explains an unsuccessful click: %j', async (result, message) => {
  const value = props()
  value.act = vi.fn<Act>(async () => result)
  await shown(value)
  fireEvent.click(screen.getByRole('button', { name: 'Включить' }))
  expect((await screen.findByRole('alert')).textContent).toBe(message)
})

it('treats a lost reply as unconfirmed rather than failed', async () => {
  const value = props()
  value.act = vi.fn<Act>(async () => { throw new Error('connection reset') })
  await shown(value)
  fireEvent.click(screen.getByRole('button', { name: 'Включить' }))
  expect((await screen.findByRole('alert')).textContent).toBe(ru.transport)
})
