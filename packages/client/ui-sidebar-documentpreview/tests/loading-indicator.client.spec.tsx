// @vitest-environment jsdom
/** Accessible document loading and compact additional-page feedback. */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { LoadingIndicator } from '../src/client/LoadingIndicator.tsx'

afterEach(cleanup)

describe('LoadingIndicator', () => {
  it('exposes the localized status on a bare centered spinner', () => {
    const { getByRole } = render(<LoadingIndicator label="Подготовка документа…" />)
    const status = getByRole('status', { name: 'Подготовка документа…' })
    expect(status.textContent).toBe('')
    expect(status.querySelector('svg')?.getAttribute('width')).toBe('28')
  })

  it('keeps additional-page loading compact and accessible', () => {
    const { getByRole } = render(<LoadingIndicator inline label="Reading…" />)
    const status = getByRole('status')
    expect(status.textContent).toBe('')
    expect(status.getAttribute('aria-label')).toBe('Reading…')
    expect(status.querySelector('[data-state="ongoing"]')).not.toBeNull()
  })
})
