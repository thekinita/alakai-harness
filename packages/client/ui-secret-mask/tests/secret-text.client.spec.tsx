// @vitest-environment jsdom
/** Per-value reveal, focus, and masking in non-interactive text. */
import { cleanup, fireEvent, render } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { makeTranslate } from '@alakai-harness/alakai-client-test-runtime'
import { SecretText } from '../src/client/SecretText.tsx'
import { en, ru } from '../src/client/locales.ts'

afterEach(cleanup)

type Props = ComponentProps<typeof SecretText>

// Assembled at run time so the repository holds no literal in a credential format.
const KEY = ['sk', '-', '0123456789abcdef0123456789abcdef'].join('')
const OTHER = ['sk', '-', 'fedcba9876543210fedcba9876543210'].join('')
const masked = (value: string): string => value.slice(0, 8) + '*'.repeat(value.length - 8)

function props(raw: string, interactive: boolean, dictionary: Record<string, string> = ru): Props {
  // The component reads only these owner and locale seats.
  return {
    node: { id: 'secret', start: 0, end: raw.length, data: { masked: masked(raw) } },
    raw, interactive, t: makeTranslate(dictionary),
  } as Props
}

describe('SecretText', () => {
  it('draws only the masked form without a control in non-interactive text', () => {
    const view = render(<SecretText {...props(KEY, false)} />)
    const run = view.container.querySelector('[data-secret]')!
    expect(run.textContent).toBe(masked(KEY))
    expect(view.container.querySelector('button')).toBeNull()
  })

  it('keeps focus on the same button while showing and hiding its value', () => {
    const view = render(<SecretText {...props(KEY, true)} />)
    const run = view.container.querySelector('[data-secret]')!
    const reveal = view.getByRole('button', { name: 'Показать секрет', expanded: false })
    reveal.focus()
    expect(run.textContent).toBe(masked(KEY))
    expect(reveal.querySelector('svg')).not.toBeNull()

    fireEvent.click(reveal)
    expect(run.textContent).toBe(KEY)
    const hide = view.getByRole('button', { name: 'Скрыть секрет', expanded: true })
    expect(hide).toBe(reveal)
    expect(document.activeElement).toBe(hide)

    fireEvent.click(hide)
    expect(run.textContent).toBe(masked(KEY))
    expect(document.activeElement).toBe(reveal)
  })

  it('controls each value independently, including long values', () => {
    const long = OTHER.repeat(16)
    const view = render(<>
      <SecretText {...props(KEY, true, en)} />
      <SecretText {...props(long, true, en)} />
    </>)
    const buttons = view.getAllByRole('button', { name: 'Show secret', expanded: false })
    const first = document.getElementById(buttons[0]!.getAttribute('aria-controls')!)
    const second = document.getElementById(buttons[1]!.getAttribute('aria-controls')!)
    expect(first?.textContent).toBe(masked(KEY))
    expect(second?.textContent).toBe(masked(long))

    fireEvent.click(buttons[1]!)
    expect(first?.textContent).toBe(masked(KEY))
    expect(second?.textContent).toBe(long)
  })

  it('starts masked again when the credential changes and when a previous credential comes back', () => {
    const view = render(<SecretText {...props(KEY, true, en)} />)
    fireEvent.click(view.getByRole('button', { name: 'Show secret' }))
    view.rerender(<SecretText {...props(OTHER, true, en)} />)
    expect(view.container.querySelector('[data-secret]')!.textContent).toBe(masked(OTHER))
    view.rerender(<SecretText {...props(KEY, true, en)} />)
    expect(view.container.querySelector('[data-secret]')!.textContent).toBe(masked(KEY))
    expect(view.getByRole('button', { name: 'Show secret', expanded: false })).toBeDefined()
  })

  it('clears a reveal when the message switches to non-interactive text', () => {
    const view = render(<SecretText {...props(KEY, true, en)} />)
    fireEvent.click(view.getByRole('button', { name: 'Show secret' }))
    view.rerender(<SecretText {...props(KEY, false, en)} />)
    expect(view.container.textContent).toBe(masked(KEY))
    expect(view.queryByRole('button')).toBeNull()

    view.rerender(<SecretText {...props(KEY, true, en)} />)
    expect(view.container.textContent).toBe(masked(KEY))
    expect(view.getByRole('button', { name: 'Show secret', expanded: false })).toBeDefined()
  })
})
