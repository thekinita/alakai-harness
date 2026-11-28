// @vitest-environment jsdom
/**
 * FeedbackDialog rendering: the modal shows the seven category chips, the
 * detail box, and the hint while a target is open; a chip toggles the
 * category through the injected verb; Submit routes to the controller and
 * stays enabled with an empty draft; a failure code renders an inline notice;
 * and the acknowledgement toast mounts from the toast sequence and retires
 * through dismissToast once its fade completes.
 */
import { useSyncExternalStore } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { makeTranslate } from '@alakai-harness/alakai-client-test-runtime'
import { ru as commonRu } from '@alakai-harness/alakai-client-locale/src/locales/ru.ts'
import { FEEDBACK_CATEGORIES } from '@alakai-harness/alakai-command-feedback'
import { FeedbackDialog } from '../src/client/FeedbackDialog.tsx'
import { FeedbackDialogController, type FeedbackDialogState } from '../src/client/dialog.ts'
import { en, ru } from '../src/client/locales.ts'

afterEach(cleanup)

const t = makeTranslate(ru, commonRu)

/** Render the entry over a fixed state and recording verbs. */
function mount(overrides: Partial<FeedbackDialogState> = {}) {
  const state: FeedbackDialogState = {
    target: { kind: 'session' }, category: null, text: '', submitting: false, failure: null, toast: 0,
    ...overrides,
  }
  const verbs = {
    edit: vi.fn(),
    submit: vi.fn(() => Promise.resolve()),
    dismiss: vi.fn(),
    dismissFailure: vi.fn(),
    dismissToast: vi.fn(),
  }
  const useDialog = (<T,>(select: (v: FeedbackDialogState) => T): T =>
    useSyncExternalStore(() => () => {}, () => select(state))) as never
  const props = { useDialog, ...verbs, t } as Parameters<typeof FeedbackDialog>[0]
  return { ...render(<FeedbackDialog {...props} />), ...verbs }
}

describe('FeedbackDialog', () => {
  it('owns the conversation-log disclosure and stability category in both supported locales', () => {
    expect(ru['dialog.hint']).toBe('Добавьте детали, чтобы помочь нам стать лучше. Ваше сообщение будет включать текущий журнал разговоров.')
    expect(en['dialog.hint']).toBe('Add details to help us improve. Your submission will include the current conversation log.')
    expect(ru['category.service-stability']).toBe('Стабильность и скорость')
    expect(en['category.service-stability']).toBe('Stability and speed')
  })

  it('renders nothing but the probe while closed with no toast', () => {
    const ui = mount({ target: null })

    expect(ui.queryByRole('dialog')).toBeNull()
    expect(ui.queryByRole('alert')).toBeNull()
  })

  it('shows every category, the detail box with the hint, and an enabled Submit for an empty draft', () => {
    const ui = mount()

    const dialog = ui.getByRole('dialog', { name: ru['dialog.title'] })
    expect(dialog).toBeTruthy()
    const chips = ui.getByRole('group', { name: ru['dialog.categories'] }).querySelectorAll('button')
    expect([...chips].map(chip => chip.textContent)).toEqual(
      FEEDBACK_CATEGORIES.map(category => ru[`category.${category}`]),
    )
    expect(ui.getByLabelText(ru['dialog.detail']).getAttribute('placeholder')).toBe(ru['dialog.hint'])
    expect(ui.getByRole('button', { name: commonRu.submit }).getAttribute('aria-disabled')).toBe('false')
  })

  it('selects a chip, and clears it when the selected chip is clicked again', () => {
    const ui = mount({ category: 'task-result' })

    const chips = ui.getByRole('group', { name: ru['dialog.categories'] }).querySelectorAll('button')
    expect(chips[0]?.getAttribute('aria-pressed')).toBe('true')
    expect(chips[1]?.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(chips[1]!)
    expect(ui.edit).toHaveBeenLastCalledWith({ category: 'instruction-following' })
    fireEvent.click(chips[0]!)
    expect(ui.edit).toHaveBeenLastCalledWith({ category: null })
  })

  it('forwards typing, submits, and closes through the injected verbs', () => {
    const ui = mount({ text: 'draft' })

    fireEvent.change(ui.getByLabelText(ru['dialog.detail']), { target: { value: 'draft more' } })
    expect(ui.edit).toHaveBeenCalledWith({ text: 'draft more' })

    fireEvent.click(ui.getByRole('button', { name: commonRu.submit }))
    expect(ui.submit).toHaveBeenCalledTimes(1)

    fireEvent.click(ui.getByRole('button', { name: commonRu.close }))
    expect(ui.dismiss).toHaveBeenCalledTimes(1)
  })

  it('disables Submit and the chips while a submission is in flight', () => {
    const ui = mount({ submitting: true })

    const submit = ui.getByRole('button', { name: commonRu.submitting })
    expect(submit.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(submit)
    expect(ui.submit).not.toHaveBeenCalled()
    const chips = ui.getByRole('group', { name: ru['dialog.categories'] }).querySelectorAll('button')
    expect([...chips].every(chip => chip.hasAttribute('disabled'))).toBe(true)
    expect(ui.getByRole('textbox').hasAttribute('readonly')).toBe(true)
  })

  it('renders submission failures beside the draft and offers retry when no edit is required', () => {
    const conflict = mount({ failure: 'version-conflict' })
    const notice = conflict.getByRole('alert')
    expect(notice.textContent).toBe(ru['error.conflict'])
    expect(conflict.getByRole('dialog').contains(notice)).toBe(true)
    fireEvent.click(conflict.getByRole('button', { name: commonRu.retry }))
    expect(conflict.submit).toHaveBeenCalledOnce()
    cleanup()

    const oversized = mount({ failure: 'note-too-large', text: 'too long' })
    const textarea = oversized.getByRole('textbox', { name: ru['dialog.detail'] })
    const validation = oversized.getByRole('alert')
    expect(validation.textContent).toBe(ru['error.noteTooLarge'])
    expect(oversized.getByDisplayValue('too long')).toBe(textarea)
    expect(textarea.getAttribute('aria-invalid')).toBe('true')
    expect(textarea.getAttribute('aria-describedby')).toBe(validation.id)
    fireEvent.click(oversized.getByRole('button', { name: commonRu.submit }))
    expect(oversized.submit).not.toHaveBeenCalled()
    cleanup()

    const other = mount({ failure: 'session-not-found' })
    expect(other.getByRole('alert').textContent).toBe(ru['error.generic'])
  })

  it('keeps the submission failure visible when the draft awaits correction or retry', () => {
    vi.useFakeTimers()
    try {
      const ui = mount({ failure: 'version-conflict' })

      act(() => { vi.advanceTimersByTime(7000) })

      expect(ui.getByRole('alert').textContent).toBe(ru['error.conflict'])
      expect(ui.dismissFailure).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns keyboard focus to the trigger after Escape closes the dialog', () => {
    const controller = new FeedbackDialogController(() => Promise.resolve({ ok: true }))
    const useDialog = (<T,>(select: (state: FeedbackDialogState) => T): T => useSyncExternalStore(
      controller.state.subscribe, () => select(controller.state.getSnapshot()),
    )) as never
    const ui = render(<>
      <button type="button" onClick={() => { controller.open({ kind: 'session' }) }}>Open</button>
      <FeedbackDialog
        useDialog={useDialog}
        edit={() => {}}
        submit={() => Promise.resolve()}
        dismiss={() => { controller.dismiss() }}
        dismissFailure={() => {}}
        dismissToast={() => {}}
        t={t}
      />
    </>)
    const trigger = ui.getByRole('button', { name: 'Open' })
    trigger.focus()
    fireEvent.click(trigger)

    expect(document.activeElement).toBe(ui.getByRole('button', { name: commonRu.close }))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })

    expect(ui.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('retires the toast when the entry unmounts, so a Session switch does not replay it', () => {
    const ui = mount({ target: null, toast: 3 })

    ui.unmount()

    expect(ui.dismissToast).toHaveBeenCalledWith(3)
  })

  it('shows the acknowledgement toast and retires it after the fade', () => {
    vi.useFakeTimers()
    try {
      const ui = mount({ target: null, toast: 3 })

      expect(ui.getByRole('alert').textContent).toBe(ru['toast.recorded'])
      act(() => { vi.advanceTimersByTime(4000) })
      expect(ui.dismissToast).toHaveBeenCalledWith(3)
    } finally {
      vi.useRealTimers()
    }
  })
})
