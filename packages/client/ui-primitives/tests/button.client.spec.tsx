// @vitest-environment jsdom
import { createRef, type FormEvent } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Button, type ButtonVariant } from '../src/Button.tsx'

afterEach(cleanup)

const variants: readonly ButtonVariant[] = ['primary', 'ghost', 'outline', 'toolbar']

it.each(variants)('keeps the native anchor and controlled states in the %s variant', (variant) => {
  const ref = createRef<HTMLButtonElement>()
  const onClick = vi.fn()
  const view = render(<Button ref={ref} variant={variant} size="sm" aria-label="Обновить"
    aria-pressed={false} aria-haspopup="dialog" onClick={onClick} />)
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Обновить', pressed: false })
  expect(ref.current).toBe(button)
  expect(button.getAttribute('aria-haspopup')).toBe('dialog')
  button.focus()
  expect(document.activeElement).toBe(button)
  fireEvent.click(button)
  expect(onClick).toHaveBeenCalledOnce()

  view.rerender(<Button ref={ref} variant={variant} size="sm" aria-label="Обновить"
    aria-pressed aria-busy disabled onClick={onClick} />)
  expect(screen.getByRole('button', { name: 'Обновить', pressed: true, busy: true })).toBe(button)
  expect(button.disabled).toBe(true)
  fireEvent.click(button)
  expect(onClick).toHaveBeenCalledOnce()
})

it('submits a form only for an explicitly requested submit type', () => {
  const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => { event.preventDefault() })
  render(
    <form onSubmit={onSubmit}>
      <Button>Cancel</Button>
      <Button variant="primary" type="submit">Save</Button>
    </form>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onSubmit).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(onSubmit).toHaveBeenCalledOnce()
})
