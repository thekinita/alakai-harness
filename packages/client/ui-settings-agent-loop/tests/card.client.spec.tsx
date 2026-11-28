// @vitest-environment jsdom
/** The agent-loop page as the Plugins page renders it: its one-liner and its one field. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@alakai-harness/alakai-client-test-runtime'
import { createSnapshotStore } from '@alakai-harness/alakai-client-store'
import type { SettingsFieldState, SettingsFormShell } from '@alakai-harness/alakai-client-ui-primitives'
import { AgentLoopCard, type AgentLoopCardProps } from '../src/client/AgentLoopCard.tsx'
import type { AgentLoopCardState } from '../src/client/agent-loop-card-controller.ts'
import { en, ru } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en) => en[key]

const settled: SettingsFormShell = { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false }

function field(text: string, rest: Partial<SettingsFieldState> = {}): SettingsFieldState {
  return { text, overridden: false, invalid: false, ...rest }
}

function renderCard(state: Partial<AgentLoopCardState> = {}, view: 'summary' | 'page' = 'page', translate = t) {
  const store = createSnapshotStore<AgentLoopCardState>({ ...settled, maxParallelToolCalls: field('10'), ...state })
  const actions = { edit: vi.fn(), resetField: vi.fn(), save: vi.fn(), discard: vi.fn() }
  const props = { ...actions, view, t: translate, useAgentLoopCard: bindSnapshotSelector(store) } as AgentLoopCardProps
  render(<AgentLoopCard {...props} />)
  return actions
}

describe('AgentLoopCard', () => {
  it('renders its one-liner alone in the summary view', () => {
    renderCard({}, 'summary')

    expect(document.body.textContent).toBe(en.description)
    expect(screen.queryByLabelText(en.maxParallel)).toBeNull()
  })

  it('stages and saves the only field it owns', () => {
    const actions = renderCard({ dirty: true })

    fireEvent.change(screen.getByLabelText(en.maxParallel), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: en.save }))

    expect(actions.edit).toHaveBeenCalledWith('maxParallelToolCalls', '2')
    expect(actions.save).toHaveBeenCalledOnce()
  })

  it('stages a reset for the field it owns', () => {
    const actions = renderCard({ maxParallelToolCalls: field('2', { overridden: true }) })

    fireEvent.click(screen.getByRole('button', { name: en.reset }))

    expect(actions.resetField).toHaveBeenCalledWith('maxParallelToolCalls')
  })

  it('associates the Russian field label and help with the input and replaces help with validation feedback', () => {
    const translate = (key: keyof typeof ru) => ru[key]
    renderCard({}, 'page', translate)
    const readyField = screen.getByRole('textbox', { name: ru.maxParallel, description: ru.maxParallelHint })
    expect(readyField).toHaveProperty('value', '10')
    cleanup()

    const actions = renderCard({
      dirty: true,
      invalid: true,
      maxParallelToolCalls: field('abc', { invalid: true }),
    }, 'page', translate)
    const invalidField = screen.getByRole('textbox', { name: ru.maxParallel, description: ru.invalidNumber })
    expect(invalidField.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('status').textContent).toBe(ru.invalidNumber)
    const save = screen.getByRole('button', { name: ru.save })
    expect(save).toHaveProperty('disabled', true)
    fireEvent.click(save)
    expect(actions.save).not.toHaveBeenCalled()
  })

  it('keeps the staged value visible and offers retry after a refused save', () => {
    const actions = renderCard({ dirty: true, failed: true, maxParallelToolCalls: field('4', { overridden: true }) })
    expect(screen.getByRole('textbox', { name: en.maxParallel })).toHaveProperty('value', '4')
    expect(screen.getByRole('status').textContent).toBe(en.saveFailed)
    fireEvent.click(screen.getByRole('button', { name: en.retrySave }))
    expect(actions.save).toHaveBeenCalledOnce()
  })

  it('says the plugin is not loaded while its namespace is unavailable, and disables the field while the document is read-only', () => {
    renderCard({ available: false })
    expect(screen.getByRole('status').textContent).toBe(en.unavailable)
    cleanup()

    renderCard({ writable: false, maxParallelToolCalls: field('4', { overridden: true }) })
    expect(screen.getByRole('status').textContent).toBe(en.readOnly)
    expect(screen.getByLabelText(en.maxParallel)).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: en.reset })).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: en.save })).toHaveProperty('disabled', true)
  })
})
