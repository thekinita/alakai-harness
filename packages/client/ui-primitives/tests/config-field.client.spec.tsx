// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ConfigField, type ConfigFieldProps } from '../src/ConfigField.tsx'

afterEach(cleanup)

it('shares controlled inputs and reset actions between generated and custom forms', () => {
  const props: ConfigFieldProps = {
    label: 'Timeout', value: '500', secret: false, choices: [], disabled: false,
    overridden: true, invalid: false,
    hint: 'Enter a timeout in milliseconds.',
    labels: { reset: 'Reset', inherited: 'Inherited', invalid: 'Invalid value', overridden: 'Overridden' },
    onChange: vi.fn(), onReset: vi.fn(),
  }
  const view = render(<ConfigField {...props} />)
  const field = screen.getByRole('textbox', { name: 'Timeout', description: 'Enter a timeout in milliseconds.' })
  expect(screen.getByText('Overridden')).toBeTruthy()
  fireEvent.change(field, { target: { value: '600' } })
  expect(props.onChange).toHaveBeenCalledWith('600')
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
  expect(props.onReset).toHaveBeenCalledOnce()
  view.rerender(<ConfigField {...props} choices={['500', '600']} invalid />)
  expect(screen.getByRole('status').textContent).toBe('Invalid value')
  const choice = screen.getByRole('combobox', { name: 'Timeout', description: 'Invalid value' })
  expect(choice.getAttribute('aria-invalid')).toBe('true')
  fireEvent.change(choice, { target: { value: '' } })
  fireEvent.change(choice, { target: { value: '600' } })
  expect(props.onReset).toHaveBeenCalledTimes(2)
  expect(props.onChange).toHaveBeenCalledTimes(2)
  view.rerender(<ConfigField {...props} value="" choices={['500', '600']} secret overridden={false} />)
  const password = screen.getByLabelText('Timeout')
  expect(password).toHaveProperty('type', 'password')
  expect(password).toHaveProperty('value', '')
  expect(password).toHaveProperty('autocomplete', 'new-password')
  fireEvent.change(password, { target: { value: 'hidden' } })
  expect(props.onChange).toHaveBeenLastCalledWith('hidden')
  expect(screen.queryByRole('button')).toBeNull()
  view.rerender(<ConfigField {...props} value="" secret disabled overridden={false} />)
  expect(screen.getByLabelText('Timeout').hasAttribute('disabled')).toBe(true)
})
