// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Search, type SearchProps } from '../src/client/Search.tsx'
import { SearchRegistry } from '../src/client/registry.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('search surface', () => {
  it('preserves input across the breakpoint without issuing another search', () => {
    let mobile = false
    const listeners = new Set<() => void>()
    vi.stubGlobal('matchMedia', () => ({ get matches() { return mobile }, addEventListener: (_: string, fn: () => void) => { listeners.add(fn) }, removeEventListener: (_: string, fn: () => void) => { listeners.delete(fn) } }))
    const registry = new SearchRegistry({ debounceMs: 200, limit: 20 })
    const useSearch: SearchProps['useSearch'] = selector => selector(useSyncExternalStore(registry.subscribe, registry.getSnapshot))
    const props: SearchProps = { useSearch, show: registry.show, close: registry.close, setQuery: registry.setQuery,
      submit: registry.submit, select: registry.select, openSelected: registry.openSelected,
      t: key => Object.hasOwn(en, key) ? en[key as keyof typeof en] : key }
    const view = render(<Search {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    const input = screen.getByRole('combobox', { name: 'Search' }) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'needle' } })
    act(() => { mobile = true; for (const listener of listeners) listener() })
    expect(screen.getByRole('combobox', { name: 'Search' })).toBe(input)
    expect(input.value).toBe('needle')
    expect(document.querySelector('[data-search-surface="mobile"]')).not.toBeNull()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Search' })).toBe(document.activeElement)
    view.unmount(); registry.dispose()
  })
})
