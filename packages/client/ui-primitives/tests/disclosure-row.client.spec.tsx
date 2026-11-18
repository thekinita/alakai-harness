// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DisclosureRow } from '../src/DisclosureRow.tsx'

afterEach(cleanup)

it('keeps a leading-only trigger separate from its title and accessory', () => {
  const onToggle = vi.fn()
  const inspect = vi.fn()
  const props = {
    title: 'Результат',
    icon: null,
    expandable: true,
    onToggle,
    headerAccessory: <button type="button" onClick={inspect}>Inspect</button>,
    children: <p>Output</p>,
  }
  const view = render(<DisclosureRow {...props} open={false} />)
  const trigger = screen.getByRole('button', { name: 'Результат', expanded: false })
  fireEvent.click(screen.getByText('Результат'))
  fireEvent.click(screen.getByRole('button', { name: 'Inspect' }))
  expect(inspect).toHaveBeenCalledOnce()
  expect(onToggle).not.toHaveBeenCalled()
  fireEvent.click(trigger)
  expect(onToggle).toHaveBeenCalledOnce()
  expect(screen.queryByText('Output')).toBeNull()
  view.rerender(<DisclosureRow {...props} open />)
  expect(screen.getByRole('button', { name: 'Результат', expanded: true })).toBe(trigger)
  expect(screen.getByText('Output')).toBeTruthy()
})

it('activates a focused whole-row disclosure once and leaves nested actions their keys', () => {
  const onToggle = vi.fn()
  render(
    <DisclosureRow title="Open result" icon={null} open={false} expandable expandOnRowClick
      collapsedContent={<a href="#output">View file</a>} onToggle={onToggle}>
      Output
    </DisclosureRow>,
  )
  const trigger = screen.getByRole('button', { expanded: false })
  trigger.focus()
  fireEvent.keyDown(trigger, { key: 'Enter' })
  fireEvent.keyDown(trigger, { key: 'Enter', repeat: true })
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  expect(onToggle).toHaveBeenCalledOnce()
  fireEvent.keyDown(trigger, { key: ' ' })
  expect(onToggle).toHaveBeenCalledTimes(2)
  const link = screen.getByRole('link', { name: 'View file' })
  link.focus()
  fireEvent.keyDown(link, { key: 'Enter' })
  expect(onToggle).toHaveBeenCalledTimes(2)
})
