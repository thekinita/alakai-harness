// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Header } from '../src/client/Header.tsx'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'

afterEach(cleanup)

function Contribution({ placement }: { placement: string }) {
  const [count, setCount] = useState(0)
  return <button onClick={() => { setCount(value => value + 1) }}>{placement}: {count}</button>
}

const renderSlot: AppFrameProps['renderSlot'] = (key, owner) => {
  if (key === 'shell.header.search') return <input aria-label="Search" />
  if (key === 'shell.header.account') return <span>A</span>
  if (key === 'shell.header.accountActions' && 'dismiss' in owner && typeof owner.dismiss === 'function') {
    const dismiss = owner.dismiss
    return <button role="menuitem" onClick={() => { dismiss() }}>Account details</button>
  }
  if (key === 'shell.header.contributions' && 'placement' in owner && typeof owner.placement === 'string') {
    return <Contribution placement={owner.placement} />
  }
  return null
}

function view(narrow: boolean) {
  return <Header renderSlot={renderSlot} narrow={narrow} label="Header actions" inert={false} menuAvailable />
}

describe('header placements', () => {
  it.each([false, true])('returns focus to the avatar after an account action (narrow=%s)', (narrow) => {
    render(view(narrow))
    const trigger = screen.getByRole('button', { name: 'Header actions' })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Account details' }))
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })

  it('retains the search and contribution state while changing placement', () => {
    const { rerender } = render(view(false))
    const search = screen.getByRole('textbox', { name: 'Search' })
    fireEvent.change(search, { target: { value: 'query' } })
    fireEvent.click(screen.getByRole('button', { name: 'desktop: 0' }))
    rerender(view(true))
    expect(screen.getByRole('textbox', { name: 'Search' })).toBe(search)
    expect((search as HTMLInputElement).value).toBe('query')
    fireEvent.click(screen.getByRole('button', { name: 'Header actions' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'menu: 1' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Header actions' }))
    fireEvent.click(screen.getByRole('button', { name: 'Header actions' }))
    rerender(view(false))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'desktop: 1' }))
    expect(screen.queryByRole('menu')).toBeNull()
  })
})
