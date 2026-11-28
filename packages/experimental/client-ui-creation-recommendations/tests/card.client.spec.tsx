// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ToolCallId } from '@alakai-harness/alakai-llm/brand'
import { SessionId } from '@alakai-harness/alakai-session/types'
import { createSnapshotStore } from '@alakai-harness/alakai-client-store'
import { FoldedText } from '@alakai-harness/alakai-client-ui-action-cards/src/client/Card.tsx'
import type { ActionCardFields, ActionCardResult } from '@alakai-harness/alakai-action-cards/types'
import { PageCardBody, type PageCardProps } from '../src/client/Card.tsx'
import { makeTranslate } from '@alakai-harness/alakai-client-test-runtime'
import { en, ru } from '../src/client/locales.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const callId = ToolCallId('creation-1')
const ACTION = 'create_personalized_page'
type Act = (verb: string, payload?: ActionCardFields) => Promise<ActionCardResult | undefined>

function props(decision?: { phase: string; data?: ActionCardFields }, russian = true, details: ActionCardFields = { slot: 'sidebar-right' }): PageCardProps & { act: ReturnType<typeof vi.fn<Act>> } {
  const proposal = { callId, turn: 1, action: ACTION, title: 'Counter', brief: 'Keep my task count visible.', details }
  return { proposal, decision: decision === undefined ? undefined : { callId, action: ACTION, ...decision },
    sessionId: SessionId('session-1'), summary: <><strong>{proposal.title}</strong><p>{proposal.brief}</p></>, Folded: FoldedText,
    act: vi.fn<Act>(async () => ({ status: 'accepted' })), infoDismissed: createSnapshotStore(true),
    t: makeTranslate(russian ? ru : en) }
}

it('starts with the recommended location, lets the user change it, and starts only on Create', async () => {
  const value = props()
  render(<PageCardBody {...value} />)
  expect(screen.getByText('Counter')).toBeTruthy()
  const location = screen.getByRole('button', { name: 'Добавить в: Правая боковая панель' })
  expect(screen.queryByRole('menu')).toBeNull()
  fireEvent.click(location)
  expect(screen.getAllByRole('menuitem')).toHaveLength(4)
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  expect(screen.queryByRole('menu')).toBeNull()
  fireEvent.click(location)
  fireEvent.click(screen.getByRole('menuitem', { name: /Вкладка сеанса/ }))
  expect(screen.queryByRole('menu')).toBeNull()
  expect(value.act).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Создать' }))
  await waitFor(() => { expect(value.act).toHaveBeenCalledExactlyOnceWith('create', { slot: 'page' }) })
})

it('requires a written location, preserves its draft, and passes only the chosen location on Create', async () => {
  const value = props()
  const { rerender } = render(<PageCardBody {...value} />)
  fireEvent.click(screen.getByRole('button', { name: 'Добавить в: Правая боковая панель' }))
  fireEvent.click(screen.getByRole('menuitem', { name: /Описать другое место/ }))
  const input = screen.getByRole('textbox', { name: ru.customLabel })
  expect(screen.getByRole('button', { name: 'Создать' }).hasAttribute('disabled')).toBe(true)
  fireEvent.change(input, { target: { value: '  左侧入口打开全屏日历  ' } })
  expect(value.act).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Создать' }))
  await waitFor(() => { expect(value.act).toHaveBeenCalledWith('create', { slot: 'sidebar-right', customLocation: '左侧入口打开全屏日历' }) })
  rerender(<PageCardBody {...value} />)
  fireEvent.click(screen.getByRole('button', { name: 'Добавить в: Описать другое место' }))
  fireEvent.click(screen.getByRole('menuitem', { name: /Глобальная страница/ }))
  expect(screen.queryByRole('textbox')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Создать' }))
  await waitFor(() => { expect(value.act).toHaveBeenLastCalledWith('create', { slot: 'sidebar-left' }) })
  fireEvent.click(screen.getByRole('button', { name: 'Добавить в: Глобальная страница' }))
  fireEvent.click(screen.getByRole('menuitem', { name: /Описать другое место/ }))
  expect(screen.getByRole<HTMLTextAreaElement>('textbox').value).toBe('  左侧入口打开全屏日历  ')
})

it('selects a long location label by keyboard and returns focus without starting creation', async () => {
  const label = 'Session tab with a long description of the recommended destination'
  const value = { ...props(undefined, false), t: makeTranslate({ ...en, page: label }) }
  render(<PageCardBody {...value} />)
  const trigger = screen.getByRole('button', { name: 'Add to: Right sidebar' })
  trigger.focus()
  fireEvent.click(trigger)
  const first = screen.getAllByRole('menuitem')[0]!
  first.focus()
  fireEvent.keyDown(first, { key: 'ArrowDown' })
  const selected = screen.getByRole('menuitem', { name: new RegExp(label) })
  expect(document.activeElement).toBe(selected)
  fireEvent.keyDown(selected, { key: 'Tab' })
  expect(screen.queryByRole('menu')).toBeNull()
  await waitFor(() => { expect(screen.getByRole('button', { name: `Add to: ${label}` })).toBe(document.activeElement) })
  expect(value.act).not.toHaveBeenCalled()
})

it.each(['access-denied', 'not-live-root'] as const)('retains the proposal and placement draft after %s', async (reason) => {
  const value = props(undefined, false)
  value.act.mockResolvedValue({ status: 'refused', reason })
  render(<PageCardBody {...value} />)
  fireEvent.click(screen.getByRole('button', { name: 'Add to: Right sidebar' }))
  fireEvent.click(screen.getByRole('menuitem', { name: /Write your own/ }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Beside my calendar' } })
  expect(value.act).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: en.create }))
  await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe(en[reason]) })
  expect(screen.getByRole<HTMLTextAreaElement>('textbox').value).toBe('Beside my calendar')
  expect(screen.getByRole('button', { name: en.create }).hasAttribute('disabled')).toBe(false)
  expect(value.act).toHaveBeenCalledExactlyOnceWith('create', { slot: 'sidebar-right', customLocation: 'Beside my calendar' })
})

it('shows the recorded placement once settled, not the location picked before the decision', () => {
  const value = props(undefined, false)
  const { rerender } = render(<PageCardBody {...value} />)
  fireEvent.click(screen.getByRole('button', { name: 'Add to: Right sidebar' }))
  fireEvent.click(screen.getByRole('menuitem', { name: /Write your own/ }))
  fireEvent.change(screen.getByRole('textbox', { name: en.customLabel }), { target: { value: 'Next to the composer' } })
  rerender(<PageCardBody {...props({ phase: 'dismissed', data: { slot: 'sidebar-right' } }, false)} />)
  expect(screen.getByText('Add to · Right sidebar')).toBeTruthy()
  expect(screen.queryByText(/Next to the composer/)).toBeNull()
})

it('restores a written location after cancellation and preserves it on retry', async () => {
  const value = props({ phase: 'cancelled', data: { slot: 'page', customLocation: '右侧查看当前会话的 Context' } })
  const { rerender } = render(<PageCardBody {...value} />)
  expect(screen.getByRole<HTMLTextAreaElement>('textbox').value).toBe('右侧查看当前会话的 Context')
  fireEvent.click(screen.getByRole('button', { name: 'Создать снова' }))
  await waitFor(() => { expect(value.act).toHaveBeenCalledWith('create', { slot: 'page', customLocation: '右侧查看当前会话的 Context' }) })
  rerender(<PageCardBody {...props({ phase: 'installed', data: { slot: 'page', customLocation: '右侧查看当前会话的 Context' } })} />)
  expect(screen.getByText('Добавить в · 右侧查看当前会话的 Context')).toBeTruthy()
})

it('opens the cost notice until dismissed, remembers dismissal, and allows reopening', () => {
  const value = props()
  value.infoDismissed.set(false)
  const first = render(<PageCardBody {...value} />)
  expect(screen.getByRole('note').textContent).toContain(ru.creationCost)
  fireEvent.click(screen.getByRole('button', { name: ru.creationInfo }))
  expect(value.infoDismissed.getSnapshot()).toBe(true)
  expect(screen.queryByRole('note')).toBeNull()
  first.unmount()
  render(<PageCardBody {...value} />)
  expect(screen.queryByRole('note')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: ru.creationInfo }))
  expect(screen.getByRole('note').textContent).toContain(ru.creationBackground)
  expect(value.act).not.toHaveBeenCalled()
})

it('disables pending decisions, labels only a pending Create as starting, and supports dismissal without starting a child', async () => {
  const value = props()
  value.infoDismissed.set(false)
  const dismissal = Promise.withResolvers<ActionCardResult | undefined>()
  const creation = Promise.withResolvers<ActionCardResult | undefined>()
  value.act.mockReturnValueOnce(dismissal.promise).mockReturnValueOnce(creation.promise)
  render(<PageCardBody {...value} />)
  fireEvent.click(screen.getByRole('button', { name: 'Не сейчас' }))
  expect(value.infoDismissed.getSnapshot()).toBe(true)
  expect(screen.getByRole('button', { name: 'Добавить в: Правая боковая панель' }).hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('button', { name: 'Не сейчас' }).getAttribute('aria-disabled')).toBe('true')
  expect(screen.getByRole('button', { name: 'Создать' }).getAttribute('aria-disabled')).toBe('true')
  expect(screen.queryByRole('button', { name: 'Запуск…' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: ru.creationInfo }))
  expect(screen.getByRole('note').textContent).toContain(ru.creationCost)
  expect(value.act).toHaveBeenCalledWith('dismiss', { slot: 'sidebar-right' })
  await act(async () => { dismissal.resolve({ status: 'settled', decision: { callId, action: ACTION, phase: 'dismissed' } }) })
  fireEvent.click(screen.getByRole('button', { name: 'Создать' }))
  expect(screen.getByRole('button', { name: 'Запуск…' }).getAttribute('aria-disabled')).toBe('true')
  expect(screen.getByRole('button', { name: 'Запуск…' }).getAttribute('aria-busy')).toBe('true')
  expect(screen.getByRole('button', { name: 'Не сейчас' }).getAttribute('aria-disabled')).toBe('true')
  await act(async () => { creation.resolve({ status: 'accepted' }) })
  expect(screen.getByRole('button', { name: 'Создать' }).hasAttribute('disabled')).toBe(false)
})

it.each(['installing', 'dismissed', 'replaced'] as const)('restores %s without repeat actions', (phase) => {
  render(<PageCardBody {...props(phase === 'replaced' ? { phase } : { phase, data: { slot: 'sidebar-left' } }, false, { slot: 'sidebar-left' })} />)
  expect(screen.getByRole('status').textContent).toBe(en[phase])
  expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: en.creationInfo })])
  expect(screen.getByText('Add to · Global page')).toBeTruthy()
})

it.each([true, false])('explains cost and background creation without starting work (Russian: %s)', (russian) => {
  const value = props(undefined, russian)
  const copy = russian ? ru : en
  render(<PageCardBody {...value} />)
  const button = screen.getByRole('button', { name: copy.creationInfo })
  expect(screen.queryByRole('note')).toBeNull()
  expect(button.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(button)
  const note = screen.getByRole('note')
  expect(note.id).toBe(button.getAttribute('aria-controls'))
  expect(button.getAttribute('aria-expanded')).toBe('true')
  expect(note.textContent).toContain(copy.creationMethod)
  expect(note.textContent).toContain(copy.creationCost)
  expect(note.textContent).toContain(copy.creationBackground)
  expect(screen.getByRole('button', { name: copy.create }).hasAttribute('disabled')).toBe(false)
  fireEvent.click(button)
  expect(screen.queryByRole('note')).toBeNull()
  expect(value.act).not.toHaveBeenCalled()
})

it('offers cancellation beside the location during generation, then waits for cleanup before retrying', async () => {
  const value = props({ phase: 'creating', data: { slot: 'page', bundleName: '@alakai-local/view-fixture' } })
  const pending = Promise.withResolvers<ActionCardResult | undefined>()
  value.act.mockImplementation(() => pending.promise)
  const { rerender } = render(<PageCardBody {...value} />)
  expect(screen.queryByText(ru.sourceRetained)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: ru.creationInfo }))
  expect(screen.getByText(ru.sourceRetained)).toBeTruthy()
  const cancel = screen.getByRole('button', { name: 'Отменить создание' })
  expect(cancel.parentElement).toBe(screen.getByText(`${ru.location} · ${ru.page}`).parentElement)
  fireEvent.click(cancel)
  expect(value.act).toHaveBeenCalledWith('cancel', undefined)
  expect(screen.getByRole('button', { name: 'Отмена…' }).getAttribute('aria-disabled')).toBe('true')
  expect(screen.queryByRole('button', { name: 'Создать снова' })).toBeNull()
  await act(async () => { pending.resolve({ status: 'accepted' }) })
  rerender(<PageCardBody {...props({ phase: 'cancelled', data: { slot: 'page' } })} />)
  expect(screen.getByRole('button', { name: 'Создать снова' })).toBeTruthy()
  rerender(<PageCardBody {...props({ phase: 'installing', data: { slot: 'page' } })} />)
  expect(screen.getByRole('status').textContent).toBe(ru.installing)
  expect(screen.queryByRole('button', { name: 'Отменить создание' })).toBeNull()
})

it.each(['failed', 'interrupted', 'cancelled', 'unconfirmed'] as const)('offers an explicit retry after %s', async (phase) => {
  const value = props({ phase, data: { slot: 'page' } })
  render(<PageCardBody {...value} />)
  fireEvent.click(screen.getByRole('button', { name: 'Создать снова' }))
  await waitFor(() => { expect(value.act).toHaveBeenCalledWith('create', { slot: 'page' }) })
})

it('offers only Undo, beside the location, on installed and earlier kept plugins, with the actual application outcome', async () => {
  const value = props({ phase: 'installed', data: { slot: 'page', application: 'applied' } })
  const { rerender } = render(<PageCardBody {...value} />)
  expect(screen.getAllByRole('status')).toHaveLength(1)
  const undo = screen.getByRole('button', { name: ru.undo })
  expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: ru.creationInfo }), undo])
  expect(undo.parentElement).toBe(screen.getByText(`${ru.location} · ${ru.page}`).parentElement)
  fireEvent.click(undo)
  await waitFor(() => { expect(value.act).toHaveBeenCalledWith('undo', undefined) })
  const kept = props({ phase: 'kept', data: { slot: 'page', application: 'restart-required' } })
  rerender(<PageCardBody {...kept} />)
  expect(screen.getByText(ru['restart-required'])).toBeTruthy()
  expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: ru.creationInfo }), screen.getByRole('button', { name: ru.undo })])
  fireEvent.click(screen.getByRole('button', { name: ru.undo }))
  await waitFor(() => { expect(kept.act).toHaveBeenCalledWith('undo', undefined) })
})

it('offers only Restore on a removed card, labels it while pending and explains missing page files', async () => {
  const value = props({ phase: 'removed', data: { slot: 'page', bundleName: '@alakai-local/view-fixture', application: 'applied' } })
  const pending = Promise.withResolvers<ActionCardResult | undefined>()
  value.act.mockImplementation(() => pending.promise)
  render(<PageCardBody {...value} />)
  expect(screen.getByRole('status').textContent).toBe(ru.removed)
  const restore = screen.getByRole('button', { name: ru.restore })
  expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: ru.creationInfo }), restore])
  expect(restore.parentElement).toBe(screen.getByText(`${ru.location} · ${ru.page}`).parentElement)
  fireEvent.click(restore)
  expect(value.act).toHaveBeenCalledExactlyOnceWith('restore', undefined)
  expect(screen.getByRole('button', { name: ru.restoring }).getAttribute('aria-disabled')).toBe('true')
  await act(async () => { pending.resolve({ status: 'refused', reason: 'source-missing' }) })
  expect(screen.getByRole('alert').textContent).toBe(ru['source-missing'])
  expect(screen.getByRole('button', { name: ru.restore }).hasAttribute('disabled')).toBe(false)
})

it.each([
  ['installed', 'failed', ru.applicationFailed],
  ['kept', 'cancelled', ru.applicationCancelled],
  ['removed', 'overridden', ru.overridden],
] as const)('describes a %s receipt whose change ended %s with application copy, not phase copy', (phase, application, text) => {
  render(<PageCardBody {...props({ phase, data: { slot: 'page', application } })} />)
  expect(screen.getAllByRole('status').map(status => status.textContent)).toEqual([ru[phase], text])
})

it('leaves a failed creation to its phase line when the change also failed to apply', () => {
  render(<PageCardBody {...props({ phase: 'failed', data: { slot: 'page', application: 'failed' } })} />)
  expect(screen.getAllByRole('status').map(status => status.textContent)).toEqual([ru.failed])
})

it('keeps uncertain actions recoverable on refusal and connection loss', async () => {
  const value = props()
  value.act.mockResolvedValueOnce({ status: 'refused', reason: 'unavailable' })
    .mockResolvedValueOnce({ status: 'refused', reason: 'read-only' })
    .mockResolvedValueOnce({ status: 'unconfirmed', reason: 'later-reason' })
    .mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('disconnected'))
  render(<PageCardBody {...value} />)
  for (const text of [ru.unavailable, ru['read-only'], ru.unconfirmed, ru.transport, ru.transport]) {
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }))
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe(text) })
  }
})

it('shows supplied initial content as folded data below the plan and omits it otherwise', () => {
  const view = render(<PageCardBody {...props()} />)
  expect(screen.queryByText('Начальное содержимое')).toBeNull()
  const items = '1. 导出成功\n2. 断网提示清楚'
  view.rerender(<PageCardBody {...props(undefined, true, { slot: 'sidebar-right', initialContent: items })} />)
  expect(screen.getByText('Начальное содержимое')).toBeTruthy()
  expect(screen.getByText(/导出成功/).textContent).toBe(items)
  expect(screen.queryByRole('button', { name: 'Показать все содержимое' })).toBeNull()
  view.rerender(<PageCardBody {...props(undefined, true, { slot: 'sidebar-right', initialContent: '条'.repeat(131) })} />)
  fireEvent.click(screen.getByRole('button', { name: 'Показать все содержимое' }))
  expect(screen.getByRole('button', { name: 'Свернуть содержимое' }).getAttribute('aria-expanded')).toBe('true')
})

it('falls back to the summary for invalid fields and ignores unknown phases and invalid data', () => {
  const invalid = render(<PageCardBody {...props(undefined, true, { slot: 'elsewhere' })} />)
  expect(screen.getByText('Counter')).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
  invalid.unmount()
  render(<PageCardBody {...props({ phase: 'archived', data: { slot: 'elsewhere' } }, false)} />)
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.getByText('Add to · Right sidebar')).toBeTruthy()
})
