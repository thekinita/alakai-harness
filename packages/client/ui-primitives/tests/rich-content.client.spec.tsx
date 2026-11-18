// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CodeBlock } from '../src/markdown/CodeBlock.tsx'
import { markdownLabels } from './labels.client.ts'

afterEach(cleanup)

it('copies original line endings and tabs from a highlighted, numbered code block', async () => {
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  const writeText = vi.fn().mockResolvedValue(undefined)
  const source = 'const text = `a\r\n\tb`\r\n'
  vi.useFakeTimers()
  try {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const { container } = render(
      <CodeBlock code={source} lang="ts" lineNumbers {...markdownLabels.code} />,
    )
    expect(container.querySelectorAll('pre.shiki code > .line')).toHaveLength(2)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: markdownLabels.code.copyLabel })) })
    expect(writeText).toHaveBeenCalledExactlyOnceWith('const text = `a\r\n\tb`')
    await act(async () => { await vi.runOnlyPendingTimersAsync() })
  } finally {
    cleanup()
    vi.useRealTimers()
    if (clipboard === undefined) Reflect.deleteProperty(navigator, 'clipboard')
    else Object.defineProperty(navigator, 'clipboard', clipboard)
  }
})
