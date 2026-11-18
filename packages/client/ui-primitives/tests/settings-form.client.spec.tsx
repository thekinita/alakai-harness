// @vitest-environment jsdom
/** The settings form frame: what it says in each state, and that leaving it discards. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SettingsForm } from '../src/settings-form/SettingsForm.tsx'
import type { SettingsFormShell } from '../src/settings-form/form-model.ts'

afterEach(cleanup)

const labels = {
  unavailable: 'Not loaded.',
  readOnly: 'Read-only.',
  saveFailed: 'Not accepted.',
  save: 'Save',
  saving: 'Saving…',
  retry: 'Retry save',
  saved: 'Changes saved.',
  conflict: 'Reopen this page to review the latest settings.',
}

const settled: SettingsFormShell = { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false }

function renderForm(state: Partial<SettingsFormShell> = {}) {
  const onSave = vi.fn()
  const onDiscard = vi.fn()
  render(
    <SettingsForm labels={labels} state={{ ...settled, ...state }} onSave={onSave} onDiscard={onDiscard}>
      <input aria-label="Field" />
    </SettingsForm>,
  )
  return { onSave, onDiscard }
}

it('says the namespace is not served in place of the controls', () => {
  renderForm({ available: false })

  expect(screen.getByRole('status').textContent).toBe(labels.unavailable)
  expect(screen.queryByLabelText('Field')).toBeNull()
})

it('keeps the save inert until something is staged, then saves on click', () => {
  const { onSave } = renderForm()
  expect(screen.getByRole('button', { name: labels.save })).toHaveProperty('disabled', true)
  cleanup()

  const dirty = renderForm({ dirty: true })
  fireEvent.click(screen.getByRole('button', { name: labels.save }))
  expect(dirty.onSave).toHaveBeenCalledOnce()
  expect(onSave).not.toHaveBeenCalled()
})

it('blocks the save while a draft is invalid or one is in flight, and reports a refused save', () => {
  renderForm({ dirty: true, invalid: true })
  expect(screen.getByRole('button', { name: labels.save })).toHaveProperty('disabled', true)
  cleanup()

  renderForm({ dirty: true, saving: true })
  expect(screen.getByRole('button', { name: labels.saving })).toHaveProperty('disabled', true)
  cleanup()

  renderForm({ dirty: true, failed: true })
  expect(screen.getByRole('status').textContent).toBe(labels.saveFailed)
})

it('says the document is read-only and refuses to save staged edits', () => {
  const { onSave } = renderForm({ dirty: true, writable: false })

  expect(screen.getByRole('status').textContent).toBe(labels.readOnly)
  expect(screen.getByLabelText('Field')).toBeTruthy()
  const save = screen.getByRole('button', { name: labels.save })
  expect(save).toHaveProperty('disabled', true)
  fireEvent.click(save)
  expect(onSave).not.toHaveBeenCalled()
})

it('offers retry after refusal and confirms a successful save', () => {
  const onSave = vi.fn()
  const onDiscard = vi.fn()
  const form = (state: Partial<SettingsFormShell>) => (
    <SettingsForm labels={labels} state={{ ...settled, ...state }} onSave={onSave} onDiscard={onDiscard}>
      <input aria-label="Field" defaultValue="9000" />
    </SettingsForm>
  )
  const { rerender } = render(form({ dirty: true }))
  const input = screen.getByRole('textbox', { name: 'Field' })
  input.focus()

  rerender(form({ failed: true, dirty: true }))

  expect(screen.getByRole('status').textContent).toBe(labels.saveFailed)
  expect(document.activeElement).toBe(input)
  expect(input).toHaveProperty('value', '9000')
  fireEvent.click(screen.getByRole('button', { name: labels.retry }))
  expect(onSave).toHaveBeenCalledOnce()

  rerender(form({ saved: true }))
  expect(screen.getByRole('status').textContent).toBe(labels.saved)
  expect(screen.queryByRole('button', { name: labels.retry })).toBeNull()
  expect(screen.getByRole('button', { name: labels.save })).toHaveProperty('disabled', true)
})

it('shows recovery instructions for a concurrent override and blocks its save', () => {
  renderForm({ dirty: true, failed: true, conflicted: true })

  expect(screen.getByRole('status').textContent).toBe(labels.conflict)
  expect(screen.queryByRole('button', { name: labels.retry })).toBeNull()
  expect(screen.getByRole('button', { name: labels.save })).toHaveProperty('disabled', true)
})

it('discards when it leaves the page, calling the latest discard it was given', () => {
  const first = vi.fn()
  const second = vi.fn()
  const { rerender, unmount } = render(
    <SettingsForm labels={labels} state={settled} onSave={vi.fn()} onDiscard={first}><span /></SettingsForm>,
  )
  rerender(<SettingsForm labels={labels} state={settled} onSave={vi.fn()} onDiscard={second}><span /></SettingsForm>)

  unmount()

  expect(first).not.toHaveBeenCalled()
  expect(second).toHaveBeenCalledOnce()
})
