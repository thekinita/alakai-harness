// @vitest-environment jsdom
/**
 * Clock and date picker panels for values the task form never stages, and
 * keys that neither move nor pick.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@alakai-harness/alakai-client-test-runtime'
import { ClockPicker } from '../src/client/ClockPicker.tsx'
import { DatePicker } from '../src/client/DatePicker.tsx'
import { en } from '../src/client/task-manager-locales.ts'

const t = makeTranslate(en)
let anchor: HTMLButtonElement

beforeEach(() => {
  // jsdom has no `scrollIntoView`, which the open clock panel calls.
  Element.prototype.scrollIntoView = vi.fn()
  anchor = document.createElement('button')
  anchor.style.anchorName = '--test-timing-anchor'
  document.body.append(anchor)
})
afterEach(() => { cleanup(); vi.useRealTimers(); anchor.remove() })

/**
 * Props of one open panel under the shared trigger.
 * @param value - staged clock or date text.
 * @returns the props both pickers take, with spied pick and close callbacks.
 */
function panel(value: string) {
  return { open: true, anchorRef: { current: anchor }, anchorName: '--test-timing-anchor', value, onPick: vi.fn(), onClose: vi.fn(), t }
}

describe('ClockPicker', () => {
  it('uses the row CSS anchor and dismisses only outside the trigger and panel', () => {
    const props = panel('09:30:00')
    render(<ClockPicker {...props} />)
    const clock = screen.getByRole('dialog', { name: en['timing.time'] })
    expect(clock.parentElement).toBe(document.body)
    expect(clock.style.positionAnchor).toBe(anchor.style.anchorName)
    expect(clock.style.left).toBe('')
    expect(clock.style.top).toBe('')
    fireEvent.pointerDown(anchor)
    fireEvent.pointerDown(clock)
    expect(props.onClose).not.toHaveBeenCalled()
    fireEvent.pointerDown(document.body)
    expect(props.onClose).toHaveBeenCalledOnce()
  })

  it.each(['Escape', 'Tab'])('returns to the trigger without staging a choice on %s', (key) => {
    const props = panel('09:30:00')
    render(<ClockPicker {...props} />)
    const option = key === 'Tab'
      ? within(screen.getByRole('listbox', { name: en['timing.second'] })).getByRole('option', { name: '00' })
      : within(screen.getByRole('listbox', { name: en['timing.hour'] })).getByRole('option', { name: '09' })
    option.focus()
    fireEvent.keyDown(option, { key })
    expect(props.onClose).toHaveBeenCalledOnce()
    expect(props.onPick).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(anchor)
  })

  it('starts a value without a clock at midnight', () => {
    const props = panel('')
    render(<ClockPicker {...props} />)
    const clock = screen.getByRole('dialog', { name: en['timing.time'] })
    for (const name of [en['timing.hour'], en['timing.minute'], en['timing.second']]) {
      const selected = within(within(clock).getByRole('listbox', { name })).getAllByRole('option', { selected: true })
      expect(selected.map(option => option.textContent)).toEqual(['00'])
    }
    fireEvent.click(within(within(clock).getByRole('listbox', { name: en['timing.hour'] })).getByRole('option', { name: '07' }))
    expect(props.onPick).toHaveBeenCalledExactlyOnceWith('07:00:00')
  })

  it('adds zero seconds to a minute clock without a seconds column', () => {
    const props = panel('09:30')
    render(<ClockPicker {...props} seconds={false} />)
    expect(screen.queryByRole('listbox', { name: en['timing.second'] })).toBeNull()
    fireEvent.click(within(screen.getByRole('listbox', { name: en['timing.minute'] })).getByRole('option', { name: '05' }))
    expect(props.onPick).toHaveBeenCalledExactlyOnceWith('09:05:00')
  })

  it('keeps the focused option on a key that neither moves nor picks', () => {
    const props = panel('09:30:00')
    render(<ClockPicker {...props} />)
    const hour = within(screen.getByRole('listbox', { name: en['timing.hour'] })).getByRole('option', { name: '09' })
    expect(document.activeElement).toBe(hour)
    fireEvent.keyDown(hour, { key: 'a' })
    expect(document.activeElement).toBe(hour)
    expect(props.onPick).not.toHaveBeenCalled()
  })

  it('keeps Tab available between clock columns without staging a value', () => {
    const props = panel('09:30:00')
    render(<ClockPicker {...props} />)
    const hour = within(screen.getByRole('listbox', { name: en['timing.hour'] })).getByRole('option', { name: '09' })
    expect(fireEvent.keyDown(hour, { key: 'Tab' })).toBe(true)
    expect(props.onClose).not.toHaveBeenCalled()
    expect(props.onPick).not.toHaveBeenCalled()
  })
})

describe('DatePicker', () => {
  it('opens a value without a date on today', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 15, 12))
    const props = panel('')
    render(<DatePicker {...props} />)
    const grid = screen.getByRole('grid', { name: 'October 2026' })
    const today = within(grid).getByRole('gridcell', { name: '15' })
    expect(today.getAttribute('aria-current')).toBe('date')
    expect(document.activeElement).toBe(today)
    fireEvent.click(within(grid).getByRole('gridcell', { name: '20' }))
    expect(props.onPick).toHaveBeenCalledExactlyOnceWith('2026-10-20')
  })

  it('stages a directly typed date and ignores a cleared native field', () => {
    const props = panel('2026-10-15')
    render(<DatePicker {...props} />)
    const input = screen.getByLabelText<HTMLInputElement>(en['timing.date'], { selector: 'input' })
    fireEvent.change(input, { target: { value: '' } })
    expect(props.onPick).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: en['timing.applyDate'] }).hasAttribute('disabled')).toBe(true)
    fireEvent.change(input, { target: { value: '2026-12-31' } })
    expect(props.onPick).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: en['timing.applyDate'] }))
    expect(props.onPick).toHaveBeenCalledExactlyOnceWith('2026-12-31')
  })

  it('navigates across month and year edges without staging a date', () => {
    const props = panel('2026-12-31')
    render(<DatePicker {...props} />)
    const cell = (name: string) => screen.getByRole('gridcell', { name })
    fireEvent.keyDown(cell('31'), { key: 'ArrowRight' })
    expect(screen.getByRole('grid', { name: 'January 2027' })).toBeDefined()
    expect(document.activeElement).toBe(cell('1'))
    fireEvent.keyDown(cell('1'), { key: 'Home' })
    expect(screen.getByRole('grid', { name: 'December 2026' })).toBeDefined()
    expect(document.activeElement).toBe(cell('28'))
    fireEvent.keyDown(cell('28'), { key: 'End' })
    expect(document.activeElement).toBe(cell('3'))
    fireEvent.keyDown(cell('3'), { key: 'PageUp' })
    expect(screen.getByRole('grid', { name: 'December 2026' })).toBeDefined()
    fireEvent.keyDown(cell('3'), { key: 'PageDown', shiftKey: true })
    expect(screen.getByRole('grid', { name: 'December 2027' })).toBeDefined()
    expect(props.onPick).not.toHaveBeenCalled()
  })

  it('applies a typed date with Enter without submitting the task', () => {
    const props = panel('2026-10-15')
    render(<DatePicker {...props} />)
    const input = screen.getByLabelText<HTMLInputElement>(en['timing.date'], { selector: 'input' })
    fireEvent.change(input, { target: { value: '2027-01-02' } })
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false)
    expect(props.onPick).toHaveBeenCalledExactlyOnceWith('2027-01-02')
  })

  it('keeps the focused day on a key that neither moves nor picks', () => {
    const props = panel('2026-10-15')
    render(<DatePicker {...props} />)
    const day = within(screen.getByRole('grid', { name: 'October 2026' })).getByRole('gridcell', { name: '15' })
    expect(document.activeElement).toBe(day)
    fireEvent.keyDown(day, { key: 'a' })
    expect(document.activeElement).toBe(day)
    expect(props.onPick).not.toHaveBeenCalled()
  })
})
