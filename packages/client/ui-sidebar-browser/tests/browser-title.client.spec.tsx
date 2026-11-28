// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import type { TabId } from '@alakai-harness/alakai-client-ui-dockkit'
import { BrowserNavigation } from '../src/client/browser/BrowserNavigation.ts'
import type { BrowserTitleProps } from '../src/client/view/BrowserTitle.tsx'
import { BrowserTitle } from '../src/client/view/BrowserTitle.tsx'

const TAB = 'tab' as TabId

function props(title?: string): BrowserTitleProps {
  const state = title !== undefined
    ? {
      ...BrowserNavigation.empty(),
      entries: [{ kind: 'https' as const, url: 'https://example.test/', title }],
      index: 0,
    }
    : BrowserNavigation.empty()
  return {
    useTabInfo: () => ({ tab: { id: TAB, title: 'Browser' } }),
    useStore: selector => selector({ byTab: { [TAB]: state } }),
  } as BrowserTitleProps
}

describe('BrowserTitle', () => {
  it('uses the current page title and falls back to the tab title', () => {
    const title = 'A long page title in the Browser tab'
    const view = render(<BrowserTitle {...props(title)} />)
    const label = view.getByText(title)
    expect(label.getAttribute('title')).toBe(title)
    expect(view.container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    view.rerender(<BrowserTitle {...props()} />)
    expect(view.getByText('Browser')).toBe(label)
    expect(label.getAttribute('title')).toBe('Browser')
  })
})
