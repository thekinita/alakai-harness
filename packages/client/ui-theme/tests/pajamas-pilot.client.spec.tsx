// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { allowAllAccess, contextMenuHook } from '@alakai-harness/alakai-client-test-runtime'
import { afterEach, expect, it } from 'vitest'
import { en } from '../src/client/locales.ts'
import { PajamasPilot } from '../src/pajamas-pilot/Pilot.tsx'

afterEach(cleanup)

it('requires a name, submits it, and resets the field and feedback', () => {
  const unusedHook = (() => { throw new Error('unused by PajamasPilot') }) as never
  const props: React.ComponentProps<typeof PajamasPilot> = {
    useSessions: unusedHook,
    useSessionStatus: unusedHook,
    usePanelInfo: unusedHook,
    useSessionRetainInfo: unusedHook,
    useResource: unusedHook,
    useWorkspaces: unusedHook,
    ...allowAllAccess,
    useContextMenu: contextMenuHook(),
    t: key => (en as Record<string, string>)[key] ?? key,
  }
  render(<PajamasPilot {...props} />)

  const field = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Name' })
  const status = screen.getByRole('status')
  const submit = screen.getByRole('button', { name: 'Submit' })
  expect(field.validity.valueMissing).toBe(true)
  fireEvent.click(submit)
  expect(status.textContent).toBe('')

  fireEvent.change(field, { target: { value: 'Alakaʻi' } })
  expect(field.checkValidity()).toBe(true)
  fireEvent.click(submit)
  expect(status.textContent).toBe('Submitted')

  fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
  expect(field.value).toBe('')
  expect(field.validity.valueMissing).toBe(true)
  expect(status.textContent).toBe('')
})
